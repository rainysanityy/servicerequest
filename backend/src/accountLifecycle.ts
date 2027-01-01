import type pg from 'pg';
import { getAccessLock } from './accessLock.js';
import type { KcUser, KeycloakAdmin } from './keycloakAdmin.js';
import { cleanupDeletedAccount } from './accountCleanup.js';

/**
 * Inaktive Konten: täglich
 *  1. sperren, wenn seit ACCOUNT_LOCK_AFTER_DAYS keine Anmeldung erfolgt ist,
 *  2. löschen, wenn seit ACCOUNT_DELETE_AFTER_DAYS keine Anmeldung erfolgt ist – nur Konten, die
 *     dieser Job selbst gesperrt hat (manuell gesperrte Konten bleiben).
 * Aktivität = jüngster Wert aus letzter Nutzung des Portals (user_profiles.last_seen), letzter Anmeldung
 * laut Keycloak an irgendeiner Anwendung des Realms (Werkbank, Bastion …), Kontoerstellung, Beginn der Beobachtung (Schonfrist ab Einführung) und Entsperren durch die Administration.
 * Ausgenommen: Admins von Portal und Werkbank (Schutz vor Aussperren) und technische Konten.
 * Im Zweifel passiert nichts: Zeichnet Keycloak keine Anmeldungen auf oder lässt er sich nicht abfragen,
 * wird weder gesperrt noch gelöscht.
 * Tickets und Audit-Log bleiben beim Löschen erhalten.
 */
export interface LifecycleOptions { lockDays: number; deleteDays: number; maxPerRun?: number }
export interface LifecycleResult { checked: number; locked: string[]; deleted: string[]; skipped: number; capped: boolean; paused?: boolean; noEvents?: boolean }

const DAY = 86_400_000;
/** Erst ab so vielen Tagen ohne bekannte Nutzung fragt der Job Keycloak nach der letzten Anmeldung. */
const CHECK_AFTER_DAYS = 7;

export async function runAccountLifecycle(pool: pg.Pool, kc: KeycloakAdmin, opts: LifecycleOptions, now = new Date()): Promise<LifecycleResult> {
  const res: LifecycleResult = { checked: 0, locked: [], deleted: [], skipped: 0, capped: false };
  if (opts.lockDays <= 0) return res;
  // Zugangssperre für Mitarbeitende: niemand kann sich anmelden – keine Inaktivitätssperren
  if ((await getAccessLock(pool, true)).enabled) return { ...res, paused: true };
  // Ohne Anmeldeereignisse ist nicht erkennbar, wer nur andere Anwendungen nutzt
  if (!(await kc.recordsLogins())) return { ...res, noEvents: true };
  const maxPerRun = opts.maxPerRun ?? 200;

  // Alle Konten seitenweise laden
  const users: KcUser[] = [];
  for (let first = 0; ; first += 200) {
    const { users: page } = await kc.searchUsers('', first, 200);
    users.push(...page);
    if (page.length < 200) break;
  }
  const admins = await kc.lifecycleExemptIds();
  const subs = users.map((u) => u.id);

  const seen = new Map<string, number>();
  for (const r of (await pool.query<{ sub: string; last_seen: Date }>(
    'SELECT sub, last_seen FROM user_profiles WHERE sub = ANY($1)', [subs])).rows) seen.set(r.sub, r.last_seen.getTime());

  // Beobachtung beginnen (Schonfrist): neue Konten mit tracked_since = jetzt eintragen
  await pool.query(
    `INSERT INTO account_lifecycle (sub, username)
     SELECT * FROM unnest($1::text[], $2::text[]) ON CONFLICT (sub) DO NOTHING`,
    [subs, users.map((u) => u.username)],
  );
  const state = new Map<string, { tracked: number; locked: number | null; unlocked: number | null; login: number | null }>();
  for (const r of (await pool.query<{ sub: string; tracked_since: Date; locked_at: Date | null; unlocked_at: Date | null; last_login: Date | null }>(
    'SELECT sub, tracked_since, locked_at, unlocked_at, last_login FROM account_lifecycle WHERE sub = ANY($1)', [subs])).rows) {
    state.set(r.sub, { tracked: r.tracked_since.getTime(), locked: r.locked_at?.getTime() ?? null, unlocked: r.unlocked_at?.getTime() ?? null, login: r.last_login?.getTime() ?? null });
  }

  const audit = (action: string, u: KcUser, details: Record<string, unknown>) => pool.query(
    `INSERT INTO audit_log (actor_name, action, entity_type, entity_id, details) VALUES ('system', $1, 'user', $2, $3)`,
    [action, u.username, JSON.stringify(details)],
  );

  for (const u of users) {
    if (u.username.startsWith('service-account-') || admins.has(u.id)) { res.skipped++; continue; }
    res.checked++;
    const st = state.get(u.id);
    if (!st) continue;

    // Von der Administration wieder entsperrt -> Frist beginnt neu
    if (u.enabled && st.locked !== null) {
      await pool.query('UPDATE account_lifecycle SET locked_at = NULL, unlocked_at = $2 WHERE sub = $1', [u.id, now]);
      continue;
    }

    let lastActivity = Math.max(seen.get(u.id) ?? 0, u.createdTimestamp ?? 0, st.tracked, st.unlocked ?? 0, st.login ?? 0);
    const idle = () => Math.floor((now.getTime() - lastActivity) / DAY);
    // Anmeldung an einer anderen Anwendung? Täglich nachsehen und merken, bevor Keycloak das Ereignis löscht
    if (u.enabled && idle() >= Math.min(CHECK_AFTER_DAYS, opts.lockDays)) {
      const login = await kc.lastLogin(u.id);
      if (login !== null && login > lastActivity) {
        await pool.query('UPDATE account_lifecycle SET last_login = $2 WHERE sub = $1', [u.id, new Date(login)]);
        lastActivity = login;
      }
    }
    const idleDays = idle();

    if (u.enabled && idleDays >= opts.lockDays) {
      if (res.locked.length + res.deleted.length >= maxPerRun) { res.capped = true; continue; }
      await kc.setEnabled(u.id, false);
      await kc.logout(u.id).catch(() => undefined);
      await pool.query('UPDATE account_lifecycle SET locked_at = $2 WHERE sub = $1', [u.id, now]);
      await audit('system.account.lock_inactive', u, { idleDays, lockAfterDays: opts.lockDays });
      res.locked.push(u.username);
    } else if (!u.enabled && st.locked !== null && opts.deleteDays > 0 && idleDays >= opts.deleteDays) {
      if (res.locked.length + res.deleted.length >= maxPerRun) { res.capped = true; continue; }
      await kc.deleteUser(u.id);
      await pool.query('DELETE FROM account_lifecycle WHERE sub = $1', [u.id]);
      const cleanup = await cleanupDeletedAccount(pool, u.id, u.username);
      await audit('system.account.delete_inactive', u, { idleDays, deleteAfterDays: opts.deleteDays, email: u.email ?? null, cleanup });
      res.deleted.push(u.username);
    }
  }
  // Einträge gelöschter Konten aufräumen
  await pool.query('DELETE FROM account_lifecycle WHERE NOT (sub = ANY($1))', [subs]);
  return res;
}

/** Status für die Benutzerliste: Sperre (wann, warum, durch wen) und geplante Sperre/Löschung. */
export interface LifecycleView {
  lockedAt: string | null;
  lockedBy: 'inactivity' | 'admin' | null;
  lockedByName: string | null;
  lockReason: string | null;
  /** geplante automatische Sperre (aktive Konten) */
  lockDueAt: string | null;
  /** geplante automatische Löschung (nur wegen Inaktivität gesperrte Konten) */
  deleteDueAt: string | null;
  /** keine automatische Sperre/Löschung (Admin, Funktion aus) */
  exempt: boolean;
}

export async function lifecycleInfo(
  pool: pg.Pool,
  users: Pick<KcUser, 'id' | 'username' | 'enabled' | 'createdTimestamp'>[],
  opts: { lockDays: number; deleteDays: number; adminIds: Set<string> },
): Promise<Map<string, LifecycleView>> {
  const m = new Map<string, LifecycleView>();
  if (!users.length) return m;
  const subs = users.map((u) => u.id);
  const life = new Map((await pool.query<{ sub: string; tracked_since: Date; locked_at: Date | null; unlocked_at: Date | null; last_login: Date | null }>(
    'SELECT sub, tracked_since, locked_at, unlocked_at, last_login FROM account_lifecycle WHERE sub = ANY($1)', [subs])).rows.map((r) => [r.sub, r]));
  const seen = new Map((await pool.query<{ sub: string; last_seen: Date }>(
    'SELECT sub, last_seen FROM user_profiles WHERE sub = ANY($1)', [subs])).rows.map((r) => [r.sub, r.last_seen.getTime()]));
  // Letzte manuelle Sperre je Konto aus dem Audit-Log (wer, wann, Begründung)
  const disabledNames = users.filter((u) => !u.enabled).map((u) => u.username);
  const manual = new Map<string, { ts: Date; actor: string | null; reason: string | null }>();
  if (disabledNames.length) {
    for (const r of (await pool.query<{ entity_id: string; ts: Date; actor_name: string | null; reason: string | null }>(
      `SELECT DISTINCT ON (entity_id) entity_id, ts, actor_name, details->>'reason' AS reason
         FROM audit_log WHERE entity_type = 'user' AND action = 'admin.user.disable' AND entity_id = ANY($1)
        ORDER BY entity_id, ts DESC`, [disabledNames])).rows) {
      manual.set(r.entity_id, { ts: r.ts, actor: r.actor_name, reason: r.reason });
    }
  }
  const iso = (t: number) => new Date(t).toISOString();
  for (const u of users) {
    const l = life.get(u.id);
    const exempt = opts.lockDays <= 0 || opts.adminIds.has(u.id) || u.username.startsWith('service-account-');
    const last = Math.max(seen.get(u.id) ?? 0, u.createdTimestamp ?? 0, l?.tracked_since.getTime() ?? Date.now(), l?.unlocked_at?.getTime() ?? 0, l?.last_login?.getTime() ?? 0);
    const v: LifecycleView = { lockedAt: null, lockedBy: null, lockedByName: null, lockReason: null, lockDueAt: null, deleteDueAt: null, exempt };
    if (!u.enabled) {
      if (l?.locked_at) {
        Object.assign(v, { lockedAt: l.locked_at.toISOString(), lockedBy: 'inactivity', lockedByName: 'automatisch',
          lockReason: `Keine Anmeldung seit ${opts.lockDays} Tagen` });
        if (!exempt && opts.deleteDays > 0) v.deleteDueAt = iso(last + opts.deleteDays * DAY);
      } else {
        const mm = manual.get(u.username);
        Object.assign(v, { lockedAt: mm?.ts.toISOString() ?? null, lockedBy: 'admin', lockedByName: mm?.actor ?? null, lockReason: mm?.reason || null });
      }
    } else if (!exempt) {
      v.lockDueAt = iso(last + opts.lockDays * DAY);
    }
    m.set(u.id, v);
  }
  return m;
}
