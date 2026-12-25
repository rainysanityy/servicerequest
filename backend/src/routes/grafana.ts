import type { FastifyInstance } from 'fastify';
import { jwtVerify } from 'jose';
import type pg from 'pg';
import { effectiveRoles, extractRoles, type AuthOptions, type AuthUser } from '../auth.js';
import { allows, levelOf, scopeOf, siteIds } from '../siteAccess.js';
import { HttpError } from '../util.js';

/**
 * Benutzerinfo für die Anmeldung an Grafana (docker-compose.yml, GF_AUTH_GENERIC_OAUTH_API_URL).
 *
 * Grafana kann Daten nicht je Person auf Dienststellen begrenzen, und Keycloak kennt die Zuordnung nicht. Deshalb
 * entscheidet das Portal bei jeder Anmeldung: Nur wer alle Dienststellen sehen darf, bekommt eine Grafana-Rolle.
 * Ohne grafana_role weist Grafana die Anmeldung ab (ROLE_ATTRIBUTE_STRICT).
 * Die Rollen stehen im Claim portal_roles (scripts/keycloak-setup.mjs). Eigene Tokenprüfung (ausgenommen in auth.ts): das Token stammt vom Client „grafana“ statt vom Portal.
 */
export async function grafanaRoutes(app: FastifyInstance, { pool, auth }: { pool: pg.Pool; auth: AuthOptions }) {
  app.get('/api/grafana/userinfo', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1];
    if (!token) throw new HttpError(401, 'Anmeldung erforderlich', 'unauthenticated');
    const { payload } = await jwtVerify(token, auth.jwks, {
      issuer: auth.issuer, algorithms: ['RS256', 'PS256', 'ES256'], clockTolerance: 30, requiredClaims: ['sub', 'exp', 'iat'],
    }).catch((err: unknown) => {
      if (err instanceof HttpError) throw err;
      throw new HttpError(401, 'Ungültiges oder abgelaufenes Token', 'invalid_token');
    });
    if (payload['azp'] !== 'grafana' || (payload['typ'] !== undefined && payload['typ'] !== 'Bearer')) {
      throw new HttpError(401, 'Token wurde für einen anderen Client ausgestellt', 'invalid_token');
    }
    const text = (k: string) => (typeof payload[k] === 'string' ? payload[k] : undefined);
    // wirksame Rollen: Die Administration einer abgeschotteten Dienststelle trägt im Token trotzdem „admin“
    const roles = await effectiveRoles(pool, payload.sub!, extractRoles({ realm_access: { roles: payload['portal_roles'] } }));
    const user: AuthUser = { sub: payload.sub!, username: text('preferred_username') ?? payload.sub!, name: text('name') ?? '', email: text('email') ?? null, roles };
    const scope = await scopeOf(pool, user);
    const all = scope.support && allows(levelOf(scope, 'stats'), 'read') && siteIds(scope, 'stats') === null;
    return {
      sub: user.sub, preferred_username: user.username, name: user.name, email: user.email,
      ...(all ? { grafana_role: user.roles.includes('admin') ? 'Editor' : 'Viewer' } : {}),
    };
  });
}
