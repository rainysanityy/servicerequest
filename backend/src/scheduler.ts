import type pg from 'pg';
import { getAccessLock, saveAccessLock } from './accessLock.js';
import { withTx } from './db.js';
import { ACTIVE_DELEGATION, TODAY_SQL } from './delegation.js';

/**
 * Hintergrundaufgaben alle 5 Minuten (server.ts):
 *  - Freigaben: Erinnerung an Freigabeperson (+ Vertretung), danach Hinweis an den UHD
 *  - Wiedervorlagen: fällige zurückgestellte Tickets wieder einreihen, Bearbeiter/in benachrichtigen
 *  - Wartungsfenster: Beginn → Zugang für Mitarbeitende sperren, Ende → wieder freigeben
 *  - abgelaufene Vertretungen entfernen
 *  - gelöste Tickets nach autoCloseDays automatisch abschließen (Anfragende bestätigen nicht mehr selbst)
 * Jede Aufgabe ist idempotent (Zeitstempel/Status), damit parallele Läufe nichts doppelt tun.
 */
export interface JobOptions { remindHours: number; escalateHours: number; autoCloseDays?: number }
export interface JobResult { reminded: number; escalated: number; woken: number; maintenanceStarted: number; maintenanceEnded: number; delegationsExpired: number; autoClosed: number }

const SYSTEM = 'system';
const audit = (c: pg.PoolClient | pg.Pool, action: string, entityType: string, entityId: string, details: Record<string, unknown>) => c.query(
  `INSERT INTO audit_log (actor_name, action, entity_type, entity_id, details) VALUES ($1, $2, $3, $4, $5)`,
  [SYSTEM, action, entityType, entityId, JSON.stringify(details)]);

export async function runFrequentJobs(pool: pg.Pool, opts: JobOptions, now = new Date()): Promise<JobResult> {
  const res: JobResult = { reminded: 0, escalated: 0, woken: 0, maintenanceStarted: 0, maintenanceEnded: 0, delegationsExpired: 0, autoClosed: 0 };

  // ------------------------------------------------ Freigabe: Erinnerung
  if (opts.remindHours > 0) {
    await withTx(pool, async (c) => {
      const { rows } = await c.query<{ ticket_id: string; number: string; approver_email: string; requester_name: string | null }>(
        `SELECT a.ticket_id, t.number, a.approver_email, rp.display_name AS requester_name
           FROM ticket_approvals a JOIN tickets t ON t.id = a.ticket_id LEFT JOIN user_profiles rp ON rp.sub = t.requester_sub
          WHERE a.state = 'pending' AND t.status = 'waiting_for_approval' AND a.reminded_at IS NULL
            AND a.created_at <= $1::timestamptz - make_interval(hours => $2)
          ORDER BY a.created_at LIMIT 200 FOR UPDATE OF a SKIP LOCKED`, [now, opts.remindHours]);
      for (const r of rows) {
        const msg = `Erinnerung: Freigabe für ${r.number} von ${r.requester_name ?? 'einer Person'} steht noch aus`;
        await c.query(
          `SELECT notify_user(u.sub, $1, 'approval_reminder', NULL, $2) FROM user_profiles u
            WHERE lower(u.email) = $3
               OR lower(u.email) IN (SELECT d.delegate_email FROM approval_delegations d WHERE d.approver_email = $3 AND ${ACTIVE_DELEGATION})`,
          [r.ticket_id, msg, r.approver_email]);
        await c.query('UPDATE ticket_approvals SET reminded_at = $2 WHERE ticket_id = $1', [r.ticket_id, now]);
        await audit(c, 'system.approval.reminder', 'ticket', r.number, { approver: r.approver_email, afterHours: opts.remindHours });
        res.reminded++;
      }
    });
  }

  // ------------------------------------------------ Freigabe: Hinweis an den UHD
  if (opts.escalateHours > 0) {
    await withTx(pool, async (c) => {
      const { rows } = await c.query<{ ticket_id: string; number: string; approver_email: string; assignee_sub: string | null; site_id: string | null }>(
        `SELECT a.ticket_id, t.number, a.approver_email, t.assignee_sub, t.site_id
           FROM ticket_approvals a JOIN tickets t ON t.id = a.ticket_id
          WHERE a.state = 'pending' AND t.status = 'waiting_for_approval' AND a.escalated_at IS NULL
            AND a.created_at <= $1::timestamptz - make_interval(hours => $2)
          ORDER BY a.created_at LIMIT 200 FOR UPDATE OF a SKIP LOCKED`, [now, opts.escalateHours]);
      for (const r of rows) {
        const msg = `Freigabe für ${r.number} seit über ${Math.round(opts.escalateHours / 24)} Tagen offen (${r.approver_email}) – bitte nachfassen`;
        // zugewiesene Person, sonst der UHD des Standorts und die Administration
        await c.query(
          `SELECT notify_user(x.sub, $1, 'approval_overdue', NULL, $2) FROM (
             SELECT $3::text AS sub WHERE $3::text IS NOT NULL
             UNION SELECT sub FROM user_profiles WHERE $3::text IS NULL AND support_sees_site(sub, roles, $4::uuid)
           ) x LIMIT 100`, [r.ticket_id, msg, r.assignee_sub, r.site_id]);
        await c.query('UPDATE ticket_approvals SET escalated_at = $2 WHERE ticket_id = $1', [r.ticket_id, now]);
        await audit(c, 'system.approval.escalate', 'ticket', r.number, { approver: r.approver_email, afterHours: opts.escalateHours });
        res.escalated++;
      }
    });
  }

  // ------------------------------------------------ Wiedervorlage fällig
  await withTx(pool, async (c) => {
    const { rows } = await c.query<{ id: string; number: string; assignee_sub: string | null; snooze_note: string | null }>(
      `UPDATE tickets SET snoozed_until = NULL, updated_at = now(), version = version + 1
        WHERE id IN (SELECT id FROM tickets WHERE snoozed_until IS NOT NULL AND snoozed_until <= $1 LIMIT 500 FOR UPDATE SKIP LOCKED)
        RETURNING id, number, assignee_sub, snooze_note`, [now]);
    for (const r of rows) {
      await c.query(`INSERT INTO ticket_events (ticket_id, actor_sub, event_type, from_value, to_value) VALUES ($1, NULL, 'snoozed', 'due', NULL)`, [r.id]);
      await c.query(`SELECT notify_user($1, $2, 'snooze_due', NULL, $3)`,
        [r.assignee_sub, r.id, `Wiedervorlage fällig: ${r.number}${r.snooze_note ? ` – ${r.snooze_note}` : ''}`]);
      res.woken++;
    }
  });

  // ------------------------------------------------ Wartungsfenster
  await withTx(pool, async (c) => {
    // Ende zuerst (falls ein Lauf ausgefallen ist und Beginn und Ende beide überschritten sind)
    const ended = await c.query<{ id: string; locked_by_window: boolean }>(
      `UPDATE maintenance_windows SET state = 'done' WHERE state = 'active' AND ends_at <= $1 RETURNING id, locked_by_window`, [now]);
    const skipped = await c.query<{ id: string }>(
      `UPDATE maintenance_windows SET state = 'done' WHERE state = 'planned' AND ends_at <= $1 RETURNING id`, [now]);
    for (const w of ended.rows) {
      if (w.locked_by_window) {
        const lock = await getAccessLock(c, true);
        if (lock.enabled && lock.byName === 'Wartungsfenster') {
          // vorher aktive Pilot-Sperre wiederherstellen, sonst freigeben
          await saveAccessLock(c, lock.resume ?? { enabled: false, message: '', since: null, byName: null });
          await c.query('UPDATE account_lifecycle SET tracked_since = now() WHERE locked_at IS NULL');
        }
      }
      await audit(c, 'system.maintenance.end', 'maintenance', w.id, { unlocked: w.locked_by_window });
      res.maintenanceEnded++;
    }
    for (const w of skipped.rows) await audit(c, 'system.maintenance.missed', 'maintenance', w.id, {});

    const started = await c.query<{ id: string; message: string; lock_access: boolean; ends_at: Date }>(
      `SELECT id, message, lock_access, ends_at FROM maintenance_windows
        WHERE state = 'planned' AND starts_at <= $1 AND ends_at > $1 ORDER BY starts_at FOR UPDATE`, [now]);
    for (const w of started.rows) {
      let locked = false;
      if (w.lock_access) {
        const lock = await getAccessLock(c, true);
        // eine volle manuelle Sperre wird nicht überschrieben (und am Ende nicht aufgehoben);
        // eine Pilot-Sperre wird für die Wartung zur vollen Sperre und danach wiederhergestellt
        if (!lock.enabled || lock.pilot) {
          const until = w.ends_at.toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Berlin' });
          await saveAccessLock(c, { enabled: true, message: `${w.message}\n\nVoraussichtlich wieder erreichbar: ${until} Uhr.`, since: now.toISOString(),
            byName: 'Wartungsfenster', pilot: false, resume: lock.enabled ? { ...lock, resume: null } : null });
          locked = true;
        }
      }
      await c.query(`UPDATE maintenance_windows SET state = 'active', locked_by_window = $2 WHERE id = $1`, [w.id, locked]);
      await audit(c, 'system.maintenance.start', 'maintenance', w.id, { locked });
      res.maintenanceStarted++;
    }
  });

  // ------------------------------------------------ gelöste Tickets abschließen
  if ((opts.autoCloseDays ?? 0) > 0) {
    await withTx(pool, async (c) => {
      const { rows } = await c.query<{ id: string; number: string }>(
        `UPDATE tickets SET status = 'closed', closed_at = $1, updated_at = $1, version = version + 1
          WHERE id IN (SELECT id FROM tickets WHERE status = 'resolved' AND resolved_at <= $1::timestamptz - make_interval(days => $2)
                        ORDER BY resolved_at LIMIT 500 FOR UPDATE SKIP LOCKED)
          RETURNING id, number`, [now, opts.autoCloseDays]);
      for (const r of rows) {
        await c.query(`INSERT INTO ticket_events (ticket_id, actor_sub, event_type, from_value, to_value) VALUES ($1, NULL, 'status', 'resolved', 'closed')`, [r.id]);
      }
      if (rows.length) await audit(c, 'system.ticket.autoclose', 'ticket', rows.length === 1 ? rows[0]!.number : `${rows.length} Tickets`, { afterDays: opts.autoCloseDays, numbers: rows.slice(0, 50).map((r) => r.number) });
      res.autoClosed = rows.length;
    });
  }

  // ------------------------------------------------ abgelaufene Vertretungen
  const exp = await pool.query(`DELETE FROM approval_delegations WHERE until_date < ${TODAY_SQL}`);
  res.delegationsExpired = exp.rowCount ?? 0;
  return res;
}
