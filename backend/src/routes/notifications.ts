import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { mustUser, requireRole } from '../auth.js';
import { scopeOf, siteIds, siteSql } from '../siteAccess.js';
import { uuid } from '../util.js';

/**
 * Benachrichtigungen im Portal (Glocke). Erzeugt werden sie per Datenbank-Trigger aus der
 * Ticket-Zeitleiste (Migration 006/018) sowie aus Abteilungsleitung und Vertretung (ohne Ticket, mit link).
 * Jede Person sieht ausschließlich ihre eigenen Meldungen.
 */

/**
 * UHD-Konten sehen zu fremden Tickets nur, was sie persönlich betrifft (Freigabe, Gruppenantrag). Meldungen aus ihrer
 * Support-Arbeit verschwinden, sobald das Ticket an eine andere Dienststelle geht oder sie die Dienststelle verlassen.
 * $1 = Person, $2 = Dienststellen (null = keine Einschränkung)
 */
const VISIBLE = `(n.ticket_id IS NULL OR t.requester_sub = $1 OR n.kind IN ('approval_requested', 'approval_reminder') OR n.kind LIKE 'beneficiary_%' OR ${siteSql(2)})`;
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

  app.get('/api/notifications', { preHandler: anyRole }, async (req) => {
    const user = mustUser(req);
    const q = ListQuery.parse(req.query);
    const scope = await scopeOf(pool, user);
    const sites = scope.support ? siteIds(scope) : null;
    const items = await pool.query(
      `SELECT n.id::text AS id, n.ticket_id, n.kind, n.message, n.created_at, n.read_at, n.link,
              t.number, t.title, p.display_name AS actor_name
         FROM notifications n
         LEFT JOIN tickets t ON t.id = n.ticket_id
         LEFT JOIN user_profiles p ON p.sub = n.actor_sub
        WHERE n.recipient_sub = $1 AND ${VISIBLE}
        ORDER BY n.created_at DESC, n.id DESC
        LIMIT $3`,
      [user.sub, sites, q.limit],
    );
    const unread = await pool.query<{ n: number; tickets: string[] | null }>(
      `SELECT count(*)::int AS n, array_agg(DISTINCT n.ticket_id::text) AS tickets
         FROM notifications n LEFT JOIN tickets t ON t.id = n.ticket_id
        WHERE n.recipient_sub = $1 AND n.read_at IS NULL AND ${VISIBLE}`,
      [user.sub, sites],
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
      res = await pool.query('UPDATE notifications SET read_at = now() WHERE recipient_sub = $1 AND read_at IS NULL', [user.sub]);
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
    const res = body.all
      ? await pool.query('DELETE FROM notifications WHERE recipient_sub = $1', [user.sub])
      : await pool.query('DELETE FROM notifications WHERE recipient_sub = $1 AND id = ANY($2::bigint[])', [user.sub, body.ids]);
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
