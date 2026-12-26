import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { mustUser, requireRole } from '../auth.js';
import { MANAGER_NOTIFICATION_KINDS, managerKindVisible, notificationScope, notificationVisible } from '../modules.js';
import { uuid } from '../util.js';

/**
 * Benachrichtigungen im Portal (Glocke). Erzeugt werden sie per Datenbank-Trigger aus der
 * Ticket-Zeitleiste (Migration 006/018) sowie aus Abteilungsleitung und Vertretung (ohne Ticket, mit link).
 * Jede Person sieht ausschließlich ihre eigenen Meldungen.
 */
const ListQuery = z.object({ limit: z.coerce.number().int().min(1).max(100).default(30) }).strict();
const ReadBody = z
  .object({
    ids: z.array(z.coerce.number().int().positive()).min(1).max(200).optional(),
    ticketId: uuid.optional(),
    all: z.literal(true).optional(),
  })
  .strict()
  .refine((b) => [b.ids, b.ticketId, b.all].filter((x) => x !== undefined).length === 1, 'Genau eine Auswahl angeben');

const DeleteBody = z
  .object({
    ids: z.array(z.coerce.number().int().positive()).min(1).max(200).optional(),
    all: z.literal(true).optional(),
  })
  .strict()
  .refine((b) => (b.ids === undefined) !== (b.all === undefined), 'Genau eine Auswahl angeben');

export async function notificationRoutes(app: FastifyInstance, { pool }: { pool: pg.Pool }) {
  const anyRole = requireRole(pool, 'user', 'first-level', 'admin');

  const kinds = [...MANAGER_NOTIFICATION_KINDS];
  // Glocken-Sichtbarkeit: ausgeblendete Bereiche UND Verwalter-Meldungen nur für aktuell Verwaltende.
  const gate = (hidden: number, k: number, managed: number, staff: number) =>
    `${notificationVisible(hidden)} AND ${managerKindVisible(k, managed, staff)}`;

  app.get('/api/notifications', { preHandler: anyRole }, async (req) => {
    const user = mustUser(req);
    const q = ListQuery.parse(req.query);
    const { hidden, managed, apptStaff } = await notificationScope(pool, user);
    const items = await pool.query(
      `SELECT n.id::text AS id, n.ticket_id, n.kind, n.message, n.created_at, n.read_at, n.link,
              t.number, t.title, p.display_name AS actor_name
         FROM notifications n
         LEFT JOIN tickets t ON t.id = n.ticket_id
         LEFT JOIN user_profiles p ON p.sub = n.actor_sub
        WHERE n.recipient_sub = $1 AND ${gate(3, 4, 5, 6)}
        ORDER BY n.created_at DESC, n.id DESC
        LIMIT $2`,
      [user.sub, q.limit, hidden, kinds, managed, apptStaff],
    );
    const unread = await pool.query<{ n: number; tickets: string[] | null }>(
      `SELECT count(*)::int AS n, array_agg(DISTINCT ticket_id::text) AS tickets
         FROM notifications n WHERE recipient_sub = $1 AND read_at IS NULL AND ${gate(2, 3, 4, 5)}`,
      [user.sub, hidden, kinds, managed, apptStaff],
    );
    return {
      items: items.rows,
      unread: unread.rows[0]?.n ?? 0,
      unreadTicketIds: (unread.rows[0]?.tickets ?? []).filter(Boolean),
    };
  });

  app.post('/api/notifications/read', {
    preHandler: anyRole,
    config: { rateLimit: { max: 120, timeWindow: '1 minute' } },
  }, async (req) => {
    const user = mustUser(req);
    const body = ReadBody.parse(req.body);
    let res: pg.QueryResult;
    if (body.all) {
      const { hidden, managed, apptStaff } = await notificationScope(pool, user);
      res = await pool.query(`UPDATE notifications n SET read_at = now() WHERE recipient_sub = $1 AND read_at IS NULL AND ${gate(2, 3, 4, 5)}`, [user.sub, hidden, kinds, managed, apptStaff]);
    } else if (body.ticketId) {
      res = await pool.query(
        'UPDATE notifications SET read_at = now() WHERE recipient_sub = $1 AND ticket_id = $2 AND read_at IS NULL',
        [user.sub, body.ticketId],
      );
    } else {
      res = await pool.query(
        'UPDATE notifications SET read_at = now() WHERE recipient_sub = $1 AND id = ANY($2::bigint[]) AND read_at IS NULL',
        [user.sub, body.ids],
      );
    }
    return { updated: res.rowCount ?? 0 };
  });

  // Meldungen aus der eigenen Glocke entfernen (einzeln oder alle). Nur eigene Datensätze.
  app.post('/api/notifications/delete', {
    preHandler: anyRole,
    config: { rateLimit: { max: 120, timeWindow: '1 minute' } },
  }, async (req) => {
    const user = mustUser(req);
    const body = DeleteBody.parse(req.body);
    let res: pg.QueryResult;
    if (body.all) {
      const { hidden, managed, apptStaff } = await notificationScope(pool, user);
      res = await pool.query(`DELETE FROM notifications n WHERE recipient_sub = $1 AND ${gate(2, 3, 4, 5)}`, [user.sub, hidden, kinds, managed, apptStaff]);
    } else {
      res = await pool.query('DELETE FROM notifications WHERE recipient_sub = $1 AND id = ANY($2::bigint[])', [user.sub, body.ids]);
    }
    return { deleted: res.rowCount ?? 0 };
  });
}

/** Aufräumen: gelesene Meldungen nach 30 Tagen, alle nach 180 Tagen löschen. */
export async function pruneNotifications(pool: pg.Pool): Promise<number> {
  const res = await pool.query(
    `DELETE FROM notifications
      WHERE (read_at IS NOT NULL AND read_at < now() - interval '30 days')
         OR created_at < now() - interval '180 days'`,
  );
  return res.rowCount ?? 0;
}
