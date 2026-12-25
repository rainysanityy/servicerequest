import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createRemoteJWKSet, errors as joseErrors, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from 'jose';
import type pg from 'pg';
import { cleanLine, forbidden, HttpError } from './util.js';
import { DEFAULT_LOCK_MESSAGE, getAccessLock, isPilotUser } from './accessLock.js';
import { writeAudit } from './audit.js';
import type { DbClient } from './db.js';
import { sitesOn } from './siteSwitch.js';

export const ROLES = ['user', 'first-level', 'admin'] as const;
/**
 * Zusätzlich zu den Keycloak-Rollen vergibt das Portal 'site-admin': Administration einer Dienststelle, die andere nicht
 * einsehen darf. Solche Konten verlieren hier 'admin', portalweite Routen lehnen sie damit von selbst ab.
 */
export type Role = (typeof ROLES)[number] | 'site-admin';

export interface AuthUser {
  sub: string;
  username: string;
  name: string;
  email: string | null;
  emailVerified?: boolean;
  roles: Role[];
}

declare module 'fastify' {
  interface FastifyRequest {
    user: AuthUser | null;
  }
}

export interface AuthOptions {
  issuer: string;
  audience: string;
  allowedAzp: string;
  jwks: JWTVerifyGetKey;
  /** Erlaubte E-Mail-Domains für Konten, die nur die Rolle "user" haben (Selbstregistrierung). */
  allowedEmailDomains?: string[];
}

export function remoteJwks(url: string): JWTVerifyGetKey {
  // Fest konfigurierte JWKS-URL (kein Nutzer-Input -> kein SSRF)
  const keys = createRemoteJWKSet(new URL(url), {
    timeoutDuration: 5_000,
    cooldownDuration: 30_000,
    cacheMaxAge: 10 * 60_000,
  });
  return async (header, token) => {
    try {
      return await keys(header, token);
    } catch (err) {
      // Keycloak nicht erreichbar ist kein ungültiges Token: 503 statt 401, sonst meldet die Oberfläche alle ab
      const answered = err instanceof joseErrors.JOSEError && !(err instanceof joseErrors.JWKSTimeout) && err.code !== 'ERR_JOSE_GENERIC';
      if (answered) throw err;
      throw new HttpError(503, 'Der Anmeldedienst ist gerade nicht erreichbar', 'auth_unavailable');
    }
  };
}

/** Extrahiert ausschließlich bekannte Realm-Rollen (Allowlist). */
export function extractRoles(payload: JWTPayload): Role[] {
  const realmAccess = payload['realm_access'] as { roles?: unknown } | undefined;
  const raw = Array.isArray(realmAccess?.roles) ? realmAccess.roles : [];
  const roles = raw.filter((r): r is (typeof ROLES)[number] => typeof r === 'string' && (ROLES as readonly string[]).includes(r));
  // Rollen-Hierarchie: admin ⊃ first-level ⊃ user (Portal-Sicht)
  const set = new Set<Role>(roles);
  if (set.has('admin')) set.add('first-level');
  if (set.has('first-level')) set.add('user');
  return [...set];
}

export async function verifyAccessToken(token: string, opts: AuthOptions): Promise<AuthUser> {
  const { payload } = await jwtVerify(token, opts.jwks, {
    issuer: opts.issuer,
    audience: opts.audience,
    algorithms: ['RS256', 'PS256', 'ES256'],
    clockTolerance: 30,
    requiredClaims: ['sub', 'exp', 'iat'],
  });
  if (payload['typ'] !== undefined && payload['typ'] !== 'Bearer') {
    throw new HttpError(401, 'Ungültiger Token-Typ', 'invalid_token');
  }
  if (payload['azp'] !== opts.allowedAzp) {
    throw new HttpError(401, 'Token wurde für einen anderen Client ausgestellt', 'invalid_token');
  }
  const sub = String(payload.sub);
  const username = cleanLine(String(payload['preferred_username'] ?? sub)).slice(0, 120);
  const name = cleanLine(String(payload['name'] ?? username)).slice(0, 160) || username;
  const emailRaw = payload['email'];
  const email = typeof emailRaw === 'string' ? cleanLine(emailRaw).slice(0, 254) : null;
  return { sub, username, name, email, emailVerified: payload['email_verified'] === true, roles: extractRoles(payload) };
}

const lastProfileSync = new Map<string, number>();
const PROFILE_SYNC_MS = 5 * 60_000;

async function syncProfile(pool: pg.Pool, user: AuthUser): Promise<void> {
  const now = Date.now();
  const key = `${user.sub}|${user.roles.join()}`;   // geänderte Rollen sofort übernehmen
  const last = lastProfileSync.get(key);
  if (last && now - last < PROFILE_SYNC_MS) return;
  await pool.query(
    `INSERT INTO user_profiles (sub, username, display_name, email, roles)
     VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (sub) DO UPDATE
       SET username = EXCLUDED.username, display_name = EXCLUDED.display_name,
           email = EXCLUDED.email, roles = EXCLUDED.roles, last_seen = now()`,
    [user.sub, user.username, user.name, user.email, user.roles],
  );
  lastProfileSync.set(key, now);
  if (lastProfileSync.size > 50_000) lastProfileSync.clear();
}

/**
 * Wirksame Rollen eines Admin-Kontos nach seinen Dienststellen (user_sites):
 *  - eine davon sieht alle ein und das Konto ist nicht beschränkt (staff_sites.sees_all): Administration des ganzen Portals
 *  - sonst: Administration der eigenen Dienststellen
 *  - keine: UHD-Konto ohne Dienststelle, bis jemand es zuordnet. Ausnahme: Solange noch niemand das ganze Portal
 *    verwaltet (Neuinstallation, Werksreset), bleibt es bei der vollen Administration, sonst käme niemand hinein.
 */
export async function effectiveRoles(db: DbClient, sub: string, roles: Role[]): Promise<Role[]> {
  // Ohne Dienststellen genügt die Rolle: Konten, die noch nirgends zugeordnet sind, kommen zum Hauptstandort
  if (!sitesOn() && roles.some((r) => r === 'first-level' || r === 'admin')) {
    await db.query(`INSERT INTO user_sites (sub, site_id) SELECT $1, id FROM sites
                     WHERE sees_all AND NOT EXISTS (SELECT 1 FROM user_sites WHERE sub = $1) ON CONFLICT DO NOTHING`, [sub]);
  }
  if (!roles.includes('admin')) return roles;
  const { rows } = await db.query<{ sees_all: boolean }>(
    'SELECT sees_all FROM staff_sites WHERE sub = $1', [sub]);
  if (rows.some((r) => r.sees_all)) return roles;
  if (rows.length) return ['site-admin', 'first-level', 'user'];
  const other = await db.query(
    `SELECT 1 FROM user_profiles p JOIN staff_sites s ON s.sub = p.sub AND s.sees_all
      WHERE 'admin' = ANY(p.roles) LIMIT 1`);
  return other.rowCount ? ['first-level', 'user'] : roles;
}

/**
 * Registriert die Authentifizierung für alle /api-Routen außer /api/health*.
 * Jede Anfrage MUSS ein gültiges Bearer-Token tragen (Zero Trust).
 */
export function registerAuth(app: FastifyInstance, pool: pg.Pool, opts: AuthOptions): void {
  app.decorateRequest('user', null);

  app.addHook('onRequest', async (req: FastifyRequest) => {
    if (!req.url.startsWith('/api/') || req.url.startsWith('/api/health')) return;
    // Öffentlich, für Anmeldung und Registrierung: Datenschutzerklärung als Text und die Namen der wählbaren Dienststellen
    if (req.url === '/api/public/privacy.txt' || req.url === '/api/public/sites') return;
    // Zertifikats-Push der Werkbank: eigene Prüfung (Dienstkonto-Token, IP) in routes/werkbankPush.ts
    if (req.url.startsWith('/api/integration/werkbank/')) return;

    // Anmeldung an Grafana: Token des Clients „grafana“, eigene Prüfung in routes/grafana.ts
    if (req.routeOptions.url === '/api/grafana/userinfo') return;

    const header = req.headers.authorization;
    if (!header || !/^Bearer [A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+$/.test(header)) {
      throw new HttpError(401, 'Anmeldung erforderlich', 'unauthenticated');
    }
    try {
      req.user = await verifyAccessToken(header.slice(7), opts);
    } catch (err) {
      req.log.warn({ err: (err as Error).name }, 'token verification failed');
      if (err instanceof HttpError && err.statusCode === 503) throw err;
      throw new HttpError(401, 'Ungültiges oder abgelaufenes Token', 'invalid_token');
    }
    req.user.roles = await effectiveRoles(pool, req.user.sub, req.user.roles);
    if (req.user.roles.length === 0) {
      await writeAudit(pool, req, {
        action: 'auth.denied', entityType: 'route', entityId: req.routeOptions.url ?? req.url, outcome: 'denied',
        details: { reason: 'no_portal_role' },
      });
      throw forbidden();
    }
    if (!emailDomainAllowed(req.user, opts.allowedEmailDomains)) {
      await writeAudit(pool, req, {
        action: 'auth.denied', entityType: 'user', entityId: req.user.username, outcome: 'denied',
        details: { reason: 'email_domain' },
      });
      throw new HttpError(403, 'Zugriff nur mit geschäftlicher E-Mail-Adresse', 'email_domain');
    }
    // Zugangssperre für Mitarbeitende: UHD und Admin arbeiten weiter
    if (!req.user.roles.some((r) => r === 'first-level' || r === 'admin')) {
      const lock = await getAccessLock(pool);
      if (lock.enabled && !(lock.pilot && (await isPilotUser(pool, req.user.username)))) {
        throw new HttpError(423, lock.message || DEFAULT_LOCK_MESSAGE, 'portal_locked');
      }
    }
    await syncProfile(pool, req.user);
  });
}

/**
 * Selbst registrierte Konten (nur Rolle "user") benötigen eine E-Mail-Adresse aus einer
 * erlaubten Domain. Ohne Mailserver wird die Adresse NICHT bestätigt – die Prüfung ist eine
 * Plausibilitätsprüfung; neue Konten werden zusätzlich im Admin-Bereich gesichtet.
 * Support/Admin-Konten werden zentral vergeben und sind ausgenommen.
 */
export function emailDomainAllowed(user: AuthUser, domains: string[] | undefined): boolean {
  if (!domains || domains.length === 0) return true;
  if (user.roles.includes('first-level') || user.roles.includes('admin')) return true;
  if (!user.email) return false;
  const domain = user.email.toLowerCase().split('@')[1] ?? '';
  return domains.some((d) => domain === d || domain.endsWith(`.${d}`));
}

/** preHandler-Fabrik: verlangt mindestens eine der Rollen; protokolliert Ablehnungen. */
export function requireRole(pool: pg.Pool, ...allowed: Role[]) {
  return async (req: FastifyRequest, _reply: FastifyReply) => {
    const user = req.user;
    if (!user) throw new HttpError(401, 'Anmeldung erforderlich', 'unauthenticated');
    if (!user.roles.some((r) => allowed.includes(r))) {
      await writeAudit(pool, req, {
        action: 'authz.denied',
        entityType: 'route',
        entityId: `${req.method} ${req.routeOptions.url ?? ''}`,
        outcome: 'denied',
        details: { required: allowed },
      });
      throw forbidden();
    }
  };
}

export function hasRole(user: AuthUser | null, ...roles: Role[]): boolean {
  return !!user && user.roles.some((r) => roles.includes(r));
}

export function mustUser(req: FastifyRequest): AuthUser {
  if (!req.user) throw new HttpError(401, 'Anmeldung erforderlich', 'unauthenticated');
  return req.user;
}
