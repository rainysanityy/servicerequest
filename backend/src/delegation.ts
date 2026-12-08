import type pg from 'pg';

type Db = pg.Pool | pg.PoolClient;

/** „Heute“ in deutscher Zeit – die Datenbank läuft in UTC, Vertretungen gelten nach Kalendertag in Berlin. */
export const TODAY_SQL = `(now() AT TIME ZONE 'Europe/Berlin')::date`;
export const todayBerlin = (): string => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });

/** Vertretung gilt heute (Datumsgrenzen einschließlich). */
export const ACTIVE_DELEGATION = `d.from_date <= ${TODAY_SQL} AND (d.until_date IS NULL OR d.until_date >= ${TODAY_SQL})`;

/** Adressen, für die diese Person heute freigeben darf: eigene + alle, die sie gerade vertritt. */
export async function approverEmailsFor(db: Db, email: string | null | undefined): Promise<string[]> {
  const own = (email ?? '').toLowerCase();
  if (!own) return [];
  const { rows } = await db.query<{ approver_email: string }>(
    `SELECT d.approver_email FROM approval_delegations d WHERE d.delegate_email = $1 AND ${ACTIVE_DELEGATION}`, [own]);
  return [own, ...rows.map((r) => r.approver_email)];
}

/** Aktive Vertretung einer Freigabeperson (oder null). */
export async function activeDelegate(db: Db, approverEmail: string): Promise<string | null> {
  const { rows } = await db.query<{ delegate_email: string }>(
    `SELECT d.delegate_email FROM approval_delegations d WHERE d.approver_email = $1 AND ${ACTIVE_DELEGATION}`, [approverEmail]);
  return rows[0]?.delegate_email ?? null;
}

/** Benachrichtigt die Vertretung (falls sie ein Portal-Konto hat). */
export async function notifyDelegate(db: Db, ticketId: string, approverEmail: string, actorSub: string | null, message: string): Promise<void> {
  const delegate = await activeDelegate(db, approverEmail);
  if (!delegate) return;
  await db.query(
    `SELECT notify_user(u.sub, $1, 'approval_requested', $2, $3) FROM user_profiles u WHERE lower(u.email) = $4`,
    [ticketId, actorSub, message, delegate]);
}
