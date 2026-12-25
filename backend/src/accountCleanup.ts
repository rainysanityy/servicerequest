import type { Db } from './db.js';
import { cleanupModules } from './modules.js';

/**
 * Nach dem Löschen eines Kontos in Keycloak: alles entfernen, womit die Person im Portal noch handeln
 * oder vorgeschlagen würde – Freischaltung als Abteilungsleitung, Vertretungen (eigene und für andere),
 * Eintrag in der Pilotgruppe, Verwaltung und offene Buchungen von Fahrzeugen und Räumen, Benachrichtigungen – und die Rollen im Profil leeren (keine Zuweisung mehr).
 * Tickets, Verlauf und Audit-Log bleiben als Nachweis; Name und E-Mail im Profil entfernt der Löschlauf
 * mit den Ticketfristen (apply_retention).
 */
export interface CleanupResult { approver: boolean; delegations: number; pilot: boolean; notifications: number }

export async function cleanupDeletedAccount(db: Db, sub: string, username?: string | null): Promise<CleanupResult> {
  const p = (await db.query<{ email: string | null; username: string }>(
    'SELECT lower(email) AS email, username FROM user_profiles WHERE sub = $1', [sub])).rows[0];
  const approver = ((await db.query('DELETE FROM approver_verifications WHERE sub = $1', [sub])).rowCount ?? 0) > 0;
  const delegations = p?.email
    ? (await db.query('DELETE FROM approval_delegations WHERE approver_email = $1 OR delegate_email = $1', [p.email])).rowCount ?? 0
    : 0;
  const name = (username ?? p?.username ?? '').toLowerCase();
  const pilot = name ? ((await db.query('DELETE FROM pilot_users WHERE username = $1', [name])).rowCount ?? 0) > 0 : false;
  // Zurückgestellte Zuordnungen zu Dienststellen (Migration 029)
  for (const table of ['user_sites', 'user_view_limits', 'admins_on_hold']) await db.query(`DELETE FROM ${table} WHERE sub = $1`, [sub]);
  await cleanupModules(db, sub);
  // zuletzt: das Ende einer Vertretung erzeugt noch eine Meldung an die gelöschte Person
  const notifications = (await db.query('DELETE FROM notifications WHERE recipient_sub = $1', [sub])).rowCount ?? 0;
  await db.query(`UPDATE user_profiles SET roles = '{}', home_site_id = NULL WHERE sub = $1`, [sub]);
  return { approver, delegations, pilot, notifications };
}
