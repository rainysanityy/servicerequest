import type pg from 'pg';
import { PORTAL_GROUPS, type KcUser, type KeycloakAdmin } from './keycloakAdmin.js';

/**
 * Inaktive Konten: täglich
 *  1. sperren, wenn seit ACCOUNT_LOCK_AFTER_DAYS keine Anmeldung im Portal erfolgt ist,
 *  2. löschen, wenn seit ACCOUNT_DELETE_AFTER_DAYS keine Anmeldung erfolgt ist – nur Konten, die
 *     dieser Job selbst gesperrt hat (manuell gesperrte Konten bleiben).
 * Aktivität = jüngster Wert aus letzter Portal-Anmeldung (user_profiles.last_seen), Kontoerstellung,
 * Beginn der Beobachtung (Schonfrist ab Einführung) und Entsperren durch die Administration.
 * Ausgenommen: Administratorinnen/Administratoren (Schutz vor Aussperren) und technische Konten.
 * Tickets und Audit-Log bleiben beim Löschen erhalten.
 */
export interface LifecycleOptions { lockDays: number; deleteDays: number; maxPerRun?: number }
export interface LifecycleResult { checked: number; locked: string[]; deleted: string[]; skipped: number; capped: boolean }

const DAY = 86_400_000;

export async function runAccountLifecycle(pool: pg.Pool, kc: KeycloakAdmin, opts: LifecycleOptions, now = new Date()): Promise<LifecycleResult> {
  const res: LifecycleResult = { checked: 0, locked: [], deleted: [], skipped: 0, capped: false };
  if (opts.lockDays <= 0) return res;
  const maxPerRun = opts.maxPerRun ?? 200;

  // Alle Konten seitenweise laden
  const users: KcUser[] = [];
  for (let first = 0; ; first += 200) {
    const { users: page } = await kc.searchUsers('', first, 200);
    users.push(...page);
    if (page.length < 200) break;
  }
  const admins = await kc.groupMemberIds(PORTAL_GROUPS.admin);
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
  const state = new Map<string, { tracked: number; locked: number | null; unlocked: number | null }>();
  for (const r of (await pool.query<{ sub: string; tracked_since: Date; locked_at: Date | null; unlocked_at: Date | null }>(
    'SELECT sub, tracked_since, locked_at, unlocked_at FROM account_lifecycle WHERE sub = ANY($1)', [subs])).rows) {
    state.set(r.sub, { tracked: r.tracked_since.getTime(), locked: r.locked_at?.getTime() ?? null, unlocked: r.unlocked_at?.getTime() ?? null });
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

    const lastActivity = Math.max(seen.get(u.id) ?? 0, u.createdTimestamp ?? 0, st.tracked, st.unlocked ?? 0);
    const idleDays = Math.floor((now.getTime() - lastActivity) / DAY);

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
      await audit('system.account.delete_inactive', u, { idleDays, deleteAfterDays: opts.deleteDays, email: u.email ?? null });
      res.deleted.push(u.username);
    }
  }
  // Einträge gelöschter Konten aufräumen
  await pool.query('DELETE FROM account_lifecycle WHERE NOT (sub = ANY($1))', [subs]);
  return res;
}

/** Status für die Benutzerliste: wann wird gesperrt/gelöscht, wurde inaktiv gesperrt. */
export async function lifecycleInfo(pool: pg.Pool, subs: string[]): Promise<Map<string, { lockedInactiveAt: string | null }>> {
  const m = new Map<string, { lockedInactiveAt: string | null }>();
  if (!subs.length) return m;
  const { rows } = await pool.query<{ sub: string; locked_at: Date | null }>(
    'SELECT sub, locked_at FROM account_lifecycle WHERE sub = ANY($1)', [subs]);
  for (const r of rows) m.set(r.sub, { lockedInactiveAt: r.locked_at ? r.locked_at.toISOString() : null });
  return m;
}
