import type { FastifyInstance, FastifyRequest } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { effectiveRoles, mustUser, requireRole, type Role } from '../auth.js';
import { writeAudit } from '../audit.js';
import { KeycloakAdmin, PORTAL_GROUPS, roleFromGroups, temporaryPassword, type KcUser, type PortalRole } from '../keycloakAdmin.js';
import { withTx } from '../db.js';
import { personSql, requireRight, scopeOf, siteIds } from '../siteAccess.js';
import { sitesOn } from '../siteSwitch.js';
import { assertSites, MAX_SITES, setStaffAccess, unassignHidden, UserViews } from '../sites.js';
import { HttpError, text, uuid } from '../util.js';
import { lifecycleInfo } from '../accountLifecycle.js';
import { collectPersonalData, personalDataHtml } from '../dataExport.js';
import { cleanupDeletedAccount } from '../accountCleanup.js';

const ListQuery = z.object({
  q: z.string().max(100).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
  // Filter der Konten-Übersicht
  role: z.enum(['all', 'user', 'first-level', 'admin']).default('all'),
  status: z.enum(['all', 'active', 'locked', 'inactive']).default('all'),
  // UHD und Administration nach Zuordnung, Mitarbeitende nach gewählter Dienststelle; none = ohne
  site: z.union([z.literal('all'), z.literal('none'), uuid]).default('all'),
}).strict();
type ListQ = z.infer<typeof ListQuery>;

/**
 * Konten suchen und filtern. Ohne Filter blättert Keycloak selbst; mit Filter werden die
 * Treffer der Suche (max. 5000) geladen, gefiltert und hier seitenweise ausgegeben.
 */
async function listUsers(k: KeycloakAdmin, pool: pg.Pool, q: ListQ, admins: Set<string>, uhd: Set<string>, visible: Set<string> | null = null) {
  const search = (q.q ?? '').trim();
  if (q.role === 'all' && q.status === 'all' && q.site === 'all' && !visible) return k.searchUsers(search, (q.page - 1) * q.pageSize, q.pageSize);
  const all: KcUser[] = [];
  for (let first = 0; first < 5000; first += 200) {
    const { users } = await k.searchUsers(search, first, 200);
    all.push(...users);
    if (users.length < 200) break;
  }
  let inactive = new Set<string>();
  if (q.status === 'inactive') {
    inactive = new Set((await pool.query<{ sub: string }>('SELECT sub FROM account_lifecycle WHERE locked_at IS NOT NULL')).rows.map((r) => r.sub));
  }
  const sitesOf = new Map<string, string[]>();
  if (q.site !== 'all') {
    for (const r of (await pool.query<{ sub: string; staff: string[]; home: string | null }>(
      `SELECT x.sub, ARRAY(SELECT us.site_id FROM user_sites us WHERE us.sub = x.sub) AS staff, p.home_site_id AS home
         FROM unnest($1::text[]) AS x(sub) LEFT JOIN user_profiles p ON p.sub = x.sub`, [all.map((u) => u.id)])).rows) {
      sitesOf.set(r.sub, roleFromGroups(r.sub, admins, uhd) === 'user' ? (r.home ? [r.home] : []) : r.staff);
    }
  }
  const at = (id: string) => sitesOf.get(id) ?? [];
  const hit = all.filter((u) => (!visible || visible.has(u.id))
    && (q.site === 'all' || (q.site === 'none' ? !at(u.id).length : at(u.id).includes(q.site)))
    && (q.role === 'all' || roleFromGroups(u.id, admins, uhd) === q.role)
    && (q.status === 'all' || (q.status === 'active' && u.enabled) || (q.status === 'locked' && !u.enabled)
        || (q.status === 'inactive' && !u.enabled && inactive.has(u.id))));
  return { users: hit.slice((q.page - 1) * q.pageSize, q.page * q.pageSize), total: hit.length };
}
const RoleBody = z.object({
  role: z.enum(['user', 'first-level', 'admin']), reason: text(0, 300).default(''),
  // UHD und Administration: Dienststellen, zu denen das Konto gehört
  siteIds: z.array(uuid).max(MAX_SITES).optional(),
  // und welche anderen es sieht
  views: UserViews.optional(),
}).strict();
const EnabledBody = z.object({ enabled: z.boolean(), reason: text(0, 300).default('') }).strict();
const IdParam = z.object({ id: uuid }).strict();
// Begründung Pflicht: Identitätsprüfung (z. B. Rückruf) bzw. Ticketnummer für das Audit-Log
const ResetBody = z.object({ reason: text(3, 300) }).strict();
// DSGVO-Auskunft: Vorgang/Aktenzeichen Pflicht (Nachweis der Identitätsprüfung im Audit-Log)
const ExportBody = z.object({ reason: text(3, 300), format: z.enum(['json', 'html']).default('html'), includeInternal: z.boolean().default(false) }).strict();
const SubParam = z.object({ id: z.string().regex(/^[A-Za-z0-9-]{1,64}$/) }).strict();
const DeleteBody = z.object({ reason: text(3, 300), confirmUsername: z.string().max(255) }).strict();

const RANK: Record<PortalRole, number> = { user: 0, 'first-level': 1, admin: 2 };

/**
 * Zwei-Faktor-Status aller UHD-/Admin-Konten (max. 200): OTP je Konto und Liste der Konten ohne OTP.
 */
async function otpStatus(k: KeycloakAdmin, admins: Set<string>, uhd: Set<string>) {
  const privileged = [...new Set([...admins, ...uhd])].slice(0, 200);
  const otpById = new Map<string, boolean>();
  await Promise.all(privileged.map(async (pid) => {
    try {
      otpById.set(pid, (await k.credentials(pid)).some((c) => c.type === 'otp'));
    } catch { /* Konto evtl. gerade gelöscht – ignorieren */ }
  }));
  const missingOtp = (await Promise.all(
    privileged.filter((pid) => otpById.get(pid) === false).map(async (pid) => {
      try {
        const u = await k.getUser(pid);
        return {
          id: u.id,
          username: u.username,
          name: [u.firstName, u.lastName].filter(Boolean).join(' ') || u.username,
          role: roleFromGroups(u.id, admins, uhd),
          enabled: u.enabled,
          setupPending: (u.requiredActions ?? []).includes('CONFIGURE_TOTP'),
        };
      } catch {
        return null;
      }
    }),
  )).filter(<T>(x: T | null): x is T => x !== null);
  return { otpById, missingOtp };
}

/**
 * Benutzer- und Rollenverwaltung für Administratoren.
 * Rollen werden ausschließlich über die drei Portal-Gruppen in Keycloak abgebildet.
 */
export async function userRoutes(app: FastifyInstance, { pool, kc, sendSites, lifecycle = { lockDays: 0, deleteDays: 0 } }: { pool: pg.Pool; kc: KeycloakAdmin | null; sendSites: () => Promise<void>; lifecycle?: { lockDays: number; deleteDays: number } }) {
  const admin = requireRole(pool, 'admin');
  const need = () => {
    if (!kc) throw new HttpError(503, 'Benutzerverwaltung ist nicht konfiguriert (KEYCLOAK_ADMIN_CLIENT_SECRET fehlt)', 'not_configured');
    return kc;
  };

  /** Von der Person gewählte Dienststelle je Konto */
  const homeNames = async (users: { id: string }[]) => new Map(!sitesOn() ? [] : (await pool.query<{ sub: string; name: string }>(
    'SELECT p.sub, s.name FROM user_profiles p JOIN sites s ON s.id = p.home_site_id WHERE p.sub = ANY($1)', [users.map((u) => u.id)])).rows.map((r) => [r.sub, r.name]));

  app.get('/api/admin/users/status', { preHandler: admin }, async () => ({ enabled: kc !== null }));

  app.get('/api/admin/users', { preHandler: admin }, async (req) => {
    const k = need();
    const q = ListQuery.parse(req.query);
    const [admins, uhd] = await Promise.all([k.groupMemberIds(PORTAL_GROUPS.admin), k.groupMemberIds(PORTAL_GROUPS['first-level'])]);
    const { users, total } = await listUsers(k, pool, q, admins, uhd);
    const { otpById, missingOtp } = await otpStatus(k, admins, uhd);
    const life = await lifecycleInfo(pool, users, { ...lifecycle, adminIds: admins });
    // Zwei-Faktor je angezeigtem Konto (Seite mit max. 50 Einträgen): eingerichtet / angefordert
    const otpPage = new Map<string, { otp: boolean; pending: boolean }>();
    await Promise.all(users.map(async (u) => {
      try {
        const otp = otpById.has(u.id) ? otpById.get(u.id)! : (await k.credentials(u.id)).some((c) => c.type === 'otp');
        const pending = otp ? false : ((await k.getUser(u.id)).requiredActions ?? []).includes('CONFIGURE_TOTP');
        otpPage.set(u.id, { otp, pending });
      } catch { /* Konto evtl. gerade gelöscht */ }
    }));
    // Letzte Anmeldung = letzte Aktivität im Portal (user_profiles.last_seen, höchstens alle 5 min aktualisiert)
    const lastSeen = new Map((await pool.query<{ sub: string; last_seen: Date }>(
      'SELECT sub, last_seen FROM user_profiles WHERE sub = ANY($1)', [users.map((u) => u.id)])).rows.map((r) => [r.sub, r.last_seen.toISOString()]));
    const homes = await homeNames(users);
    return {
      missingOtp,
      inactivity: { lockAfterDays: lifecycle.lockDays, deleteAfterDays: lifecycle.deleteDays },
      items: users.map((u) => ({
        id: u.id,
        username: u.username,
        name: [u.firstName, u.lastName].filter(Boolean).join(' ') || u.username,
        email: u.email ?? null,
        emailVerified: !!u.emailVerified,
        enabled: u.enabled,
        createdAt: u.createdTimestamp ? new Date(u.createdTimestamp).toISOString() : null,
        role: roleFromGroups(u.id, admins, uhd),
        homeSite: homes.get(u.id) ?? null,
        otp: otpPage.get(u.id)?.otp ?? null,
        otpPending: otpPage.get(u.id)?.pending ?? false,
        lockedInactiveAt: life.get(u.id)?.lockedBy === 'inactivity' ? life.get(u.id)!.lockedAt : null,
        lifecycle: life.get(u.id) ?? null,
        lastLoginAt: lastSeen.get(u.id) ?? null,
      })),
      total,
      page: q.page,
      pageSize: q.pageSize,
      counts: { admin: admins.size, 'first-level': uhd.size },
    };
  });

  app.put('/api/admin/users/:id/role', { preHandler: admin, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const k = need();
    const me = mustUser(req);
    const { id } = IdParam.parse(req.params);
    const body = RoleBody.parse(req.body);
    const target = await k.getUser(id);
    const [admins, uhd] = await Promise.all([k.groupMemberIds(PORTAL_GROUPS.admin), k.groupMemberIds(PORTAL_GROUPS['first-level'])]);
    const current = roleFromGroups(id, admins, uhd);

    // Schutzregeln gegen Aussperren
    if (id === me.sub && RANK[body.role] < RANK.admin) {
      throw new HttpError(422, 'Sie können sich die eigene Administratorrolle nicht selbst entziehen', 'self_demotion');
    }
    if (current === 'admin' && body.role !== 'admin' && (await k.effectiveAdminIds()).size <= 1) {
      throw new HttpError(422, 'Der letzte Administrator kann nicht herabgestuft werden', 'last_admin');
    }
    if (current === body.role) return { role: current, changed: false };
    // UHD und Admins gehören immer zu einer Dienststelle. Vorher prüfen, damit die Rolle nicht ohne Zuordnung gesetzt wird
    if (body.role !== 'user' && sitesOn()) {
      if (!body.siteIds?.length) throw new HttpError(422, 'Bitte mindestens eine Dienststelle wählen', 'site_required');
      await assertSites(pool, [...body.siteIds, ...(body.views ?? [])]);
    }

    // Gruppen setzen: genau eine Portal-Rollengruppe (+ Mitarbeitende als Basis)
    await k.addToGroup(id, PORTAL_GROUPS.user);
    if (body.role === 'admin') {
      await k.addToGroup(id, PORTAL_GROUPS.admin);
      if (uhd.has(id)) await k.removeFromGroup(id, PORTAL_GROUPS['first-level']);
    } else if (body.role === 'first-level') {
      await k.addToGroup(id, PORTAL_GROUPS['first-level']);
      if (admins.has(id)) await k.removeFromGroup(id, PORTAL_GROUPS.admin);
    } else {
      if (admins.has(id)) await k.removeFromGroup(id, PORTAL_GROUPS.admin);
      if (uhd.has(id)) await k.removeFromGroup(id, PORTAL_GROUPS['first-level']);
    }
    // Hochstufung zu UHD/Admin: Zwei-Faktor beim nächsten Login verpflichtend einrichten, falls noch
    // kein OTP-Gerät hinterlegt ist. Laufende Sitzungen werden beendet, damit die erhöhten Rechte erst
    // nach erneuter Anmeldung mit zweitem Faktor wirken.
    const privileged = RANK[body.role] >= RANK['first-level'];
    const otpRequired = privileged ? await k.requireOtpSetup(id) : false;
    // Rechteentzug sofort wirksam machen (bestehende Tokens/Sitzungen beenden)
    const sessionsRevoked = RANK[body.role] < RANK[current] || otpRequired;
    if (sessionsRevoked) await k.logout(id);
    // Rollen im Profil sofort nachziehen (Zuweisungsliste im Support), nicht erst bei der nächsten Anmeldung
    // Ohne UHD- oder Admin-Rolle keine Dienststellen, damit eine spätere Hochstufung nicht alte Zugriffe zurückbringt
    // Ohne Dienststellen: vorhandene Zuordnung behalten, sonst Hauptstandort (effectiveRoles)
    const access = body.role === 'user' ? { siteIds: [], views: null } : sitesOn() ? { siteIds: body.siteIds, views: body.views } : {};
    const done = await withTx(pool, async (c) => {
      const { sites, views } = await setStaffAccess(c, req, id, access);
      const roles: Role[] = body.role === 'admin' ? ['admin', 'first-level', 'user'] : body.role === 'first-level' ? ['first-level', 'user'] : ['user'];
      await c.query('UPDATE user_profiles SET roles = $2 WHERE sub = $1', [id, await effectiveRoles(c, id, roles)]);
      await unassignHidden(c, req, { sub: id });
      return { ...(sites ? { sites } : {}), ...(views ? { views } : {}) };
    });
    if (access.views !== undefined) void sendSites();

    await writeAudit(pool, req, {
      action: 'admin.user.role', entityType: 'user', entityId: target.username,
      details: { from: current, to: body.role, reason: body.reason, sessionsRevoked, otpSetupRequired: otpRequired, ...done },
    });
    return { role: body.role, changed: true, otpSetupRequired: otpRequired };
  });

  // Kurzinfo für die Startseite der Administration: UHD-/Admin-Konten ohne Zwei-Faktor
  app.get('/api/admin/users/otp-missing', { preHandler: admin }, async () => {
    if (!kc) return { enabled: false, items: [] };
    const [admins, uhd] = await Promise.all([kc.groupMemberIds(PORTAL_GROUPS.admin), kc.groupMemberIds(PORTAL_GROUPS['first-level'])]);
    return { enabled: true, items: (await otpStatus(kc, admins, uhd)).missingOtp };
  });

  // Zwei-Faktor-Einrichtung beim nächsten Login erzwingen (z. B. für Konten, die schon vor der Pflicht UHD/Admin waren)
  app.post('/api/admin/users/:id/require-otp', { preHandler: admin, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const k = need();
    const { id } = IdParam.parse(req.params);
    const body = z.object({ reason: text(0, 300).default('') }).strict().parse(req.body ?? {});
    const target = await k.getUser(id);
    // Nur für UHD und Administration – Mitarbeitende richten 2FA freiwillig ein
    const [admins, uhd] = await Promise.all([k.groupMemberIds(PORTAL_GROUPS.admin), k.groupMemberIds(PORTAL_GROUPS['first-level'])]);
    if (!admins.has(id) && !uhd.has(id)) throw new HttpError(422, '2FA erzwingen gibt es nur für UHD- und Admin-Konten', 'otp_not_for_users');
    const hasOtp = (await k.credentials(id)).some((c) => c.type === 'otp');
    if (hasOtp) throw new HttpError(422, 'Für dieses Konto ist bereits ein zweiter Faktor eingerichtet', 'otp_present');
    const newlyRequired = await k.requireOtpSetup(id);
    await k.logout(id); // erneute Anmeldung → Einrichtung sofort fällig
    await writeAudit(pool, req, {
      action: 'admin.user.require_otp', entityType: 'user', entityId: target.username,
      details: { reason: body.reason, newlyRequired, sessionsRevoked: true },
    });
    return { required: true, newlyRequired };
  });

  app.put('/api/admin/users/:id/enabled', { preHandler: admin, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const k = need();
    const me = mustUser(req);
    const { id } = IdParam.parse(req.params);
    const body = EnabledBody.parse(req.body);
    if (id === me.sub && !body.enabled) throw new HttpError(422, 'Sie können Ihr eigenes Konto nicht sperren', 'self_disable');
    const target = await k.getUser(id);
    if (!body.enabled) {
      const admins = await k.effectiveAdminIds();
      if (admins.has(id) && admins.size <= 1) throw new HttpError(422, 'Der letzte Administrator kann nicht gesperrt werden', 'last_admin');
    }
    await k.setEnabled(id, body.enabled);
    if (!body.enabled) await k.logout(id);
    await writeAudit(pool, req, {
      action: body.enabled ? 'admin.user.enable' : 'admin.user.disable', entityType: 'user', entityId: target.username,
      details: { reason: body.reason },
    });
    return { enabled: body.enabled };
  });

  // Konto endgültig löschen (nur Administration). Tickets und Audit-Log bleiben als Nachweis erhalten;
  // das Profil wird über die reguläre Aufbewahrungsfrist pseudonymisiert.
  app.post('/api/admin/users/:id/delete', { preHandler: admin, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const k = need();
    const me = mustUser(req);
    const { id } = IdParam.parse(req.params);
    const body = DeleteBody.parse(req.body);
    if (id === me.sub) throw new HttpError(422, 'Sie können Ihr eigenes Konto nicht löschen', 'self_delete');
    const target = await k.getUser(id);
    if (body.confirmUsername.trim().toLowerCase() !== target.username.toLowerCase()) {
      throw new HttpError(422, 'Der eingegebene Benutzername stimmt nicht überein', 'confirm_mismatch');
    }
    const [admins, uhd] = await Promise.all([k.groupMemberIds(PORTAL_GROUPS.admin), k.groupMemberIds(PORTAL_GROUPS['first-level'])]);
    const role = roleFromGroups(id, admins, uhd);
    if (role === 'admin' && (await k.effectiveAdminIds()).size <= 1) throw new HttpError(422, 'Der letzte Administrator kann nicht gelöscht werden', 'last_admin');
    const open = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM tickets t JOIN ticket_statuses s ON s.code = t.status WHERE t.requester_sub = $1 AND NOT s.is_final`, [id]);
    await k.logout(id).catch(() => undefined);
    await k.deleteUser(id);
    // Freischaltung, Vertretungen, Pilot-Eintrag und Meldungen entfernen, Rollen im Profil leeren
    const cleanup = await cleanupDeletedAccount(pool, id, target.username);
    await writeAudit(pool, req, {
      action: 'admin.user.delete', entityType: 'user', entityId: target.username,
      details: { reason: body.reason, role, email: target.email ?? null, openTickets: Number(open.rows[0]?.n ?? 0), cleanup },
    });
    return { deleted: true, openTickets: Number(open.rows[0]?.n ?? 0) };
  });

  // Auskunft nach Art. 15 DSGVO: alle Daten zur Person als Datei (HTML zum Lesen, JSON maschinenlesbar).
  // Funktioniert auch ohne Benutzerverwaltung oder für bereits gelöschte Konten (dann nur die Portaldaten).
  app.post('/api/admin/users/:id/data-export', { preHandler: admin, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { id } = SubParam.parse(req.params);
    const body = ExportBody.parse(req.body);
    let kcUser: KcUser | null = null;
    let creds: { type: string; createdDate?: number }[] | null = null;
    let role: PortalRole | null = null;
    if (kc) {
      try {
        kcUser = await kc.getUser(id);
        const [c, admins, uhd] = await Promise.all([
          kc.credentials(id).catch(() => null),
          kc.groupMemberIds(PORTAL_GROUPS.admin), kc.groupMemberIds(PORTAL_GROUPS['first-level'])]);
        creds = c ? c.map((x) => ({ type: x.type, createdDate: x.createdDate })) : null;
        role = roleFromGroups(id, admins, uhd);
      } catch { kcUser = null; }
    }
    const known = await pool.query('SELECT 1 FROM user_profiles WHERE sub = $1', [id]);
    if (!kcUser && known.rowCount === 0) throw new HttpError(404, 'Zu diesem Konto sind keine Daten gespeichert', 'not_found');
    const data = await collectPersonalData(pool, { sub: id, reason: body.reason, includeInternal: body.includeInternal, kcUser, kcCredentials: creds, role });
    const username = String((data['profil'] as { benutzername?: string } | null)?.benutzername ?? kcUser?.username ?? id);
    await writeAudit(pool, req, {
      action: 'admin.user.data_export', entityType: 'user', entityId: username,
      details: { reason: body.reason, format: body.format, includeInternal: body.includeInternal, tickets: (data['tickets'] as unknown[]).length },
    });
    const stamp = new Date().toISOString().slice(0, 10);
    const file = `dsgvo-auskunft-${username.replace(/[^A-Za-z0-9._-]/g, '_')}-${stamp}.${body.format}`;
    reply.header('Content-Disposition', `attachment; filename="${file}"`).header('Cache-Control', 'no-store');
    if (body.format === 'json') {
      reply.header('Content-Type', 'application/json; charset=utf-8');
      return JSON.stringify(data, null, 2);
    }
    reply.header('Content-Type', 'text/html; charset=utf-8');
    return personalDataHtml(data, `Auskunft nach Art. 15 DSGVO – ${username}`);
  });

  // ------------------------------------------------ Zugangsdaten (Passwort, Zwei-Faktor)
  // Administration und UHD mit Recht „Konten“ (Rolle der Dienststelle). Das UHD darf nur Konten mit Rolle "Mitarbeitende" zurücksetzen – sonst
  // könnte es über das Passwort eines Admin-/UHD-Kontos Rechte erlangen (Rechteausweitung).
  const readAccounts = requireRight(pool, 'accounts', 'read');
  const writeAccounts = requireRight(pool, 'accounts', 'write');
  /** Konten, deren Person zu den betreuten Dienststellen gehört; null = alle. */
  const visiblePersons = async (req: FastifyRequest, level: 'read' | 'write'): Promise<Set<string> | null> => {
    const sites = siteIds(await scopeOf(pool, mustUser(req)), 'accounts', level);
    if (!sites) return null;
    return new Set((await pool.query<{ sub: string }>(`SELECT u.sub FROM user_profiles u WHERE ${personSql(1)}`, [sites])).rows.map((r) => r.sub));
  };
  const guardTarget = async (req: FastifyRequest, id: string, level: 'read' | 'write') => {
    const k = need();
    const me = mustUser(req);
    const target = await k.getUser(id);
    const [admins, uhd] = await Promise.all([k.groupMemberIds(PORTAL_GROUPS.admin), k.groupMemberIds(PORTAL_GROUPS['first-level'])]);
    const role = roleFromGroups(id, admins, uhd);
    if (!me.roles.includes('admin') && role !== 'user') {
      await writeAudit(pool, req, { action: 'authz.denied', entityType: 'user', entityId: target.username, outcome: 'denied', details: { reason: 'uhd_target_privileged', targetRole: role } });
      throw new HttpError(403, 'Konten von UHD und Administration setzt nur die Administration zurück', 'forbidden');
    }
    const visible = await visiblePersons(req, level);
    if (visible && !visible.has(id)) {
      await writeAudit(pool, req, { action: 'authz.denied', entityType: 'user', entityId: target.username, outcome: 'denied', details: { reason: 'uhd_target_other_site' } });
      throw new HttpError(403, 'Dieses Konto betreut der UHD einer anderen Dienststelle', 'other_site');
    }
    return { k, me, target, role };
  };

  app.get('/api/support/users', { preHandler: readAccounts }, async (req) => {
    const k = need();
    const q = ListQuery.parse(req.query);
    const [admins, uhd] = await Promise.all([k.groupMemberIds(PORTAL_GROUPS.admin), k.groupMemberIds(PORTAL_GROUPS['first-level'])]);
    const { users, total } = await listUsers(k, pool, q, admins, uhd, await visiblePersons(req, 'read'));
    const homes = await homeNames(users);
    return {
      items: users.map((u) => ({
        id: u.id,
        username: u.username,
        name: [u.firstName, u.lastName].filter(Boolean).join(' ') || u.username,
        email: u.email ?? null,
        enabled: u.enabled,
        role: roleFromGroups(u.id, admins, uhd),
        homeSite: homes.get(u.id) ?? null,
      })),
      total, page: q.page, pageSize: q.pageSize,
    };
  });

  app.get('/api/support/users/:id/credentials', { preHandler: readAccounts }, async (req) => {
    const { id } = IdParam.parse(req.params);
    const { k } = await guardTarget(req, id, 'read');
    const creds = await k.credentials(id);
    return { password: creds.some((c) => c.type === 'password'), otp: creds.some((c) => c.type === 'otp') };
  });

  app.post('/api/support/users/:id/password-reset', { preHandler: writeAccounts, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const { id } = IdParam.parse(req.params);
    const body = ResetBody.parse(req.body);
    if (id === mustUser(req).sub) throw new HttpError(422, 'Das eigene Passwort ändern Sie über Ihr Konto, nicht über die Verwaltung', 'self_reset');
    const { k, target } = await guardTarget(req, id, 'write');
    const password = temporaryPassword();
    await k.resetPassword(id, password);
    await k.logout(id);
    // Passwort erscheint nie im Audit- oder Applikationslog – nur einmalig in dieser Antwort (Cache-Control: no-store)
    await writeAudit(pool, req, {
      action: 'user.password_reset', entityType: 'user', entityId: target.username,
      details: { reason: body.reason, temporary: true, sessionsRevoked: true },
    });
    return { password, temporary: true };
  });

  app.post('/api/support/users/:id/otp-reset', { preHandler: writeAccounts, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const { id } = IdParam.parse(req.params);
    const body = ResetBody.parse(req.body);
    if (id === mustUser(req).sub) throw new HttpError(422, 'Die eigene Zwei-Faktor-App setzt eine andere berechtigte Person zurück', 'self_reset');
    const { k, target, role } = await guardTarget(req, id, 'write');
    const removed = await k.removeOtp(id);
    // UHD/Admin: Neueinrichtung beim nächsten Login erzwingen (unabhängig vom Login-Flow)
    if (role !== 'user') await k.requireOtpSetup(id);
    if (removed > 0) await k.logout(id);
    await writeAudit(pool, req, {
      action: 'user.otp_reset', entityType: 'user', entityId: target.username,
      details: { reason: body.reason, removed, sessionsRevoked: removed > 0 },
    });
    return { removed };
  });
}
