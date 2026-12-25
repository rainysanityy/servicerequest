import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { mustUser, requireRole, type AuthUser } from '../auth.js';
import { writeAudit } from '../audit.js';
import { withTx } from '../db.js';
import { search, similarity, ticketNumber, tokens, urgency, type SearchDoc } from '../search.js';
import { contentSites, scopeOf, seesSite, siteIds, siteSql } from '../siteAccess.js';
import { addEvent, primaryRole } from '../ticketService.js';
import { conflict, HttpError, line, notFound, uuid } from '../util.js';
import { statusTimestampsSql } from '../workflow.js';
import { etaFor } from './forecast.js';

/**
 * Assistent ohne KI-Modell und Duplikaterkennung (siehe search.ts).
 * Datenschutz: Eingaben im Assistenten werden weder gespeichert noch protokolliert.
 */
interface Article { id: string; title: string; body: string; category_id: string | null; category_name: string | null; keywords: string; site_id: string | null }
interface Item { id: string; name: string; description: string; category_id: string; category_name: string; keywords: string; labels: string }

let cache: { at: number; articles: Article[]; items: Item[]; generalId: string | null } | null = null;
async function load(pool: pg.Pool) {
  if (cache && Date.now() - cache.at < 60_000) return cache;
  const articles = (await pool.query<Article>(
    `SELECT s.id, s.title, s.body, s.category_id, c.name AS category_name, s.keywords, s.site_id
       FROM standard_solutions s LEFT JOIN categories c ON c.id = s.category_id
      WHERE s.active AND s.self_service AND (s.category_id IS NULL OR c.active) ORDER BY s.title`)).rows;
  const items = (await pool.query<Item>(
    `SELECT ci.id, ci.name, coalesce(ci.description, '') AS description, ci.category_id, c.name AS category_name, ci.keywords,
            coalesce((SELECT string_agg(f->>'label', ' ') FROM jsonb_array_elements(ci.form_schema->'fields') f), '') AS labels
       FROM catalog_items ci JOIN categories c ON c.id = ci.category_id
      WHERE ci.active AND c.active ORDER BY c.sort_order, ci.sort_order`)).rows;
  const generalId = items.find((i) => /^allgemeine anfrage/i.test(i.name))?.id ?? items.find((i) => i.category_id === 'general')?.id ?? null;
  cache = { at: Date.now(), articles, items, generalId };
  return cache;
}
/** Anleitungen für die Person: gemeinsame und die ihrer Dienststelle. */
async function articlesFor(pool: pg.Pool, user: AuthUser, articles: Article[]): Promise<Article[]> {
  const sites = await contentSites(pool, user);
  return articles.filter((a) => !a.site_id || sites.includes(a.site_id));
}
export function invalidateAssistant(): void { cache = null; }

const articleDocs = (a: Article[]): SearchDoc<Article>[] => a.map((x) => ({
  ref: x, fields: [{ text: x.title, weight: 3 }, { text: x.keywords, weight: 2.5 }, { text: x.body, weight: 1 }, { text: x.category_name ?? '', weight: 0.5 }],
}));
const itemDocs = (i: Item[]): SearchDoc<Item>[] => i.map((x) => ({
  ref: x, fields: [{ text: x.name, weight: 3 }, { text: x.keywords, weight: 2.5 }, { text: x.description, weight: 1.5 }, { text: x.category_name, weight: 1 }, { text: x.labels, weight: 0.5 }],
}));

/** Eigene offene Tickets, die dem Text ähneln (gleicher Katalogeintrag zählt mit). */
async function ownSimilar(pool: pg.Pool, sub: string, text: string, itemId: string | null, limit = 3) {
  const { rows } = await pool.query<{ id: string; number: string; title: string; description: string; catalog_item_id: string | null; status_label: string; created_at: Date; item_name: string | null }>(
    `SELECT t.id, t.number, t.title, coalesce(t.description, '') AS description, t.catalog_item_id, s.label AS status_label, t.created_at, ci.name AS item_name
       FROM tickets t JOIN ticket_statuses s ON s.code = t.status LEFT JOIN catalog_items ci ON ci.id = t.catalog_item_id
      WHERE t.requester_sub = $1 AND NOT s.is_final AND NOT t.anonymized ORDER BY t.created_at DESC LIMIT 200`, [sub]);
  return rows.map((r) => {
    const sim = text.trim() ? similarity(text, `${r.title} ${r.description.slice(0, 500)}`) : 0;
    const sameItem = !!itemId && r.catalog_item_id === itemId;
    return { id: r.id, number: r.number, title: r.title, status_label: r.status_label, item_name: r.item_name, created_at: r.created_at, score: sim, sameItem };
  }).filter((r) => r.sameItem || r.score >= 0.45).sort((a, b) => Number(b.sameItem) - Number(a.sameItem) || b.score - a.score).slice(0, limit);
}

const STATUS_INTENT = /\b(status|stand|meine (anfrage|anfragen|tickets?)|offene (anfragen|tickets)|wann (ist|wird|kommt)|wie weit|was ist mit|bearbeitungsstand)\b/i;

export interface TicketStatus {
  id: string; number: string; title: string; status: string; status_label: string; is_final: boolean;
  assignee_name: string | null; created_at: string; updated_at: string; due_at: string | null; overdue: boolean;
  approver: string | null;
  lastMessage: { body: string; author: string | null; at: string } | null;
  eta: { at: string; p80At: string; n: number } | null;
}

/** Stand eines Tickets für den Assistenten: Status, Bearbeitung, letzte Nachricht des Service Desks, Zieltermin. */
async function ticketStatus(pool: pg.Pool, where: string, params: unknown[], limit: number): Promise<TicketStatus[]> {
  const { rows } = await pool.query<{
    id: string; number: string; title: string; status: string; status_label: string; is_final: boolean; assignee_name: string | null;
    created_at: Date; updated_at: Date; due_at: Date | null; catalog_item_id: string | null; category_id: string;
    approver: string | null; msg_body: string | null; msg_author: string | null; msg_at: Date | null;
  }>(
    `SELECT t.id, t.number, t.title, t.status, s.label AS status_label, s.is_final, ap.display_name AS assignee_name,
            t.created_at, t.updated_at, t.due_at, t.catalog_item_id, t.category_id,
            (SELECT a.approver_email FROM ticket_approvals a WHERE a.ticket_id = t.id AND a.state = 'pending') AS approver,
            m.body AS msg_body, mp.display_name AS msg_author, m.created_at AS msg_at
       FROM tickets t JOIN ticket_statuses s ON s.code = t.status
       LEFT JOIN user_profiles ap ON ap.sub = t.assignee_sub
       LEFT JOIN LATERAL (
         SELECT c.body, c.author_sub, c.created_at FROM ticket_comments c
          WHERE c.ticket_id = t.id AND NOT c.internal AND c.author_sub <> t.requester_sub
          ORDER BY c.created_at DESC LIMIT 1) m ON TRUE
       LEFT JOIN user_profiles mp ON mp.sub = m.author_sub
      WHERE NOT t.anonymized AND ${where}
      ORDER BY t.updated_at DESC LIMIT ${limit}`, params);
  return Promise.all(rows.map(async (r) => {
    const open = !r.is_final && r.status !== 'resolved';
    return {
      id: r.id, number: r.number, title: r.title, status: r.status, status_label: r.status_label, is_final: r.is_final,
      assignee_name: r.assignee_name, created_at: r.created_at.toISOString(), updated_at: r.updated_at.toISOString(),
      due_at: open && r.due_at ? r.due_at.toISOString() : null,
      overdue: open && !!r.due_at && r.due_at.getTime() < Date.now(),
      approver: r.status === 'waiting_for_approval' ? r.approver : null,
      lastMessage: r.msg_body && r.msg_at ? { body: r.msg_body.length > 220 ? `${r.msg_body.slice(0, 217)}…` : r.msg_body, author: r.msg_author, at: r.msg_at.toISOString() } : null,
      eta: open ? await etaFor(pool, { itemId: r.catalog_item_id, categoryId: r.category_id, createdAt: r.created_at }).catch(() => null) : null,
    };
  }));
}

const Ask = z.object({ q: line(1, 500) }).strict();
const Similar = z.object({ itemId: uuid.optional(), text: z.string().max(4000).default('') }).strict();
const IdParam = z.object({ id: uuid }).strict();
const MergeBody = z.object({ targetId: uuid, version: z.number().int().min(1) }).strict();

export async function assistantRoutes(app: FastifyInstance, { pool }: { pool: pg.Pool }) {
  const anyRole = requireRole(pool, 'user', 'first-level', 'admin');
  const support = requireRole(pool, 'first-level', 'admin');

  app.get('/api/assistant/articles', { preHandler: anyRole }, async (req) => {
    const articles = await articlesFor(pool, mustUser(req), (await load(pool)).articles);
    return { items: articles.map(({ id, title, body, category_name }) => ({ id, title, body, category_name })) };
  });

  app.get('/api/assistant', { preHandler: anyRole, config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    const user = mustUser(req);
    const { q } = Ask.parse(req.query);
    const { articles, items, generalId } = await load(pool);

    // Ticketnummer → Status (nur eigene bzw. für den Support die seiner Dienststellen; sonst so tun, als gäbe es sie nicht)
    const num = ticketNumber(q);
    let ticket: TicketStatus | null = null;
    if (num) {
      const scope = await scopeOf(pool, user);
      const [r] = await ticketStatus(pool, `t.number = $1 AND (t.requester_sub = $2 OR ($3::boolean AND ${siteSql(4)}))`,
        [num, user.sub, scope.support, siteIds(scope)], 1);
      ticket = r ?? null;
    }
    const statusIntent = !num && STATUS_INTENT.test(q);
    const mine = statusIntent
      ? await ticketStatus(pool, 't.requester_sub = $1 AND NOT s.is_final', [user.sub], 5)
      : [];
    // Statusfragen („Status meiner Anfragen“) sind keine Problembeschreibung – keine Artikel/Anträge vorschlagen
    const sol = num || statusIntent ? [] : search(q, articleDocs(await articlesFor(pool, user, articles)), 3);
    const its = num || statusIntent ? [] : search(q, itemDocs(items), 3);
    return {
      understood: tokens(q),
      ticket, ticketNotFound: !!num && !ticket, mine, statusIntent,
      articles: sol.map((h) => ({ id: h.ref.id, title: h.ref.title, body: h.ref.body, category_name: h.ref.category_name, score: h.score })),
      items: its.map((h) => ({ id: h.ref.id, name: h.ref.name, description: h.ref.description, category_name: h.ref.category_name, score: h.score })),
      similar: num || statusIntent ? [] : await ownSimilar(pool, user.sub, q, null),
      generalItemId: generalId,
      ...urgency(q),
    };
  });

  /** Beim Antrag: eigene offene Anfragen zum gleichen Eintrag oder mit ähnlichem Text. */
  app.get('/api/tickets/similar', { preHandler: anyRole, config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req) => {
    const user = mustUser(req);
    const { itemId, text } = Similar.parse(req.query);
    return { items: await ownSimilar(pool, user.sub, text, itemId ?? null) };
  });

  /** Support: mögliche Duplikate eines Tickets (offen, letzte 60 Tage). */
  app.get('/api/support/tickets/:id/similar', { preHandler: support }, async (req) => {
    const { id } = IdParam.parse(req.params);
    const scope = await scopeOf(pool, mustUser(req));
    const self = (await pool.query<{ title: string; description: string; catalog_item_id: string | null; requester_sub: string; site_id: string | null }>(
      `SELECT title, coalesce(description, '') AS description, catalog_item_id, requester_sub, site_id FROM tickets WHERE id = $1`, [id])).rows[0];
    if (!self || !seesSite(scope, self.site_id)) throw notFound();
    const text = `${self.title} ${self.description.slice(0, 500)}`;
    const { rows } = await pool.query<{ id: string; number: string; title: string; description: string; catalog_item_id: string | null; requester_sub: string; requester_name: string | null; status_label: string; created_at: Date }>(
      `SELECT t.id, t.number, t.title, coalesce(t.description, '') AS description, t.catalog_item_id, t.requester_sub,
              rp.display_name AS requester_name, s.label AS status_label, t.created_at
         FROM tickets t JOIN ticket_statuses s ON s.code = t.status LEFT JOIN user_profiles rp ON rp.sub = t.requester_sub
        WHERE t.id <> $1 AND NOT s.is_final AND t.merged_into IS NULL AND NOT t.anonymized
          AND t.created_at >= now() - interval '60 days' AND ${siteSql(2)}
        ORDER BY t.created_at DESC LIMIT 500`, [id, siteIds(scope)]);
    const items = rows.map((r) => {
      const sameRequester = r.requester_sub === self.requester_sub;
      const sameItem = !!self.catalog_item_id && r.catalog_item_id === self.catalog_item_id;
      const score = Math.min(1, similarity(text, `${r.title} ${r.description.slice(0, 500)}`) + (sameItem ? 0.15 : 0) + (sameRequester ? 0.15 : 0));
      return { id: r.id, number: r.number, title: r.title, requester_name: r.requester_name, status_label: r.status_label, created_at: r.created_at,
        score: Math.round(score * 100) / 100, sameRequester, sameItem };
    }).filter((r) => r.score >= 0.5).sort((a, b) => b.score - a.score).slice(0, 5);
    return { items };
  });

  /** Support: Ticket als Duplikat in ein anderes überführen und schließen. */
  app.post('/api/support/tickets/:id/merge', { preHandler: support, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const user = mustUser(req);
    const { id } = IdParam.parse(req.params);
    const { targetId, version } = MergeBody.parse(req.body);
    if (id === targetId) throw new HttpError(422, 'Ein Ticket kann nicht mit sich selbst zusammengeführt werden', 'merge_self');
    return withTx(pool, async (c) => {
      // feste Sperrreihenfolge gegen Verklemmungen
      const { rows } = await c.query<{ id: string; number: string; title: string; description: string | null; requester_sub: string; version: number; first_response_at: Date | null; merged_into: string | null; is_final: boolean; status: string; requester_name: string | null; site_id: string | null }>(
        `SELECT t.id, t.number, t.title, t.description, t.requester_sub, t.version, t.first_response_at, t.merged_into, s.is_final, t.status, t.site_id,
                rp.display_name AS requester_name
           FROM tickets t JOIN ticket_statuses s ON s.code = t.status LEFT JOIN user_profiles rp ON rp.sub = t.requester_sub
          WHERE t.id = ANY($1) ORDER BY t.id FOR UPDATE OF t`, [[id, targetId]]);
      const src = rows.find((r) => r.id === id), dst = rows.find((r) => r.id === targetId);
      const scope = await scopeOf(c, user);
      if (!src || !dst || !seesSite(scope, src.site_id) || !seesSite(scope, dst.site_id)) throw notFound();
      if (src.version !== version) throw conflict();
      if (src.is_final) throw new HttpError(422, 'Das Ticket ist bereits abgeschlossen', 'ticket_final');
      if (dst.is_final || dst.merged_into) throw new HttpError(422, `${dst.number} ist abgeschlossen – bitte ein offenes Ticket wählen`, 'merge_target_final');

      const same = src.requester_sub === dst.requester_sub;
      const msg = same
        ? `Diese Anfrage behandelt dasselbe Anliegen wie Ihre Anfrage ${dst.number}. Wir bearbeiten beides gemeinsam unter ${dst.number}; dieses Ticket wird geschlossen.`
        : `Ihr Anliegen ist bereits unter ${dst.number} beim Service Desk bekannt und wird dort bearbeitet. Wir haben Ihre Meldung dort vermerkt; dieses Ticket wird geschlossen.`;
      await c.query('INSERT INTO ticket_comments (ticket_id, author_sub, author_role, body, internal) VALUES ($1,$2,$3,$4,false)',
        [src.id, user.sub, primaryRole(user), msg]);
      await addEvent(c, src.id, user.sub, 'comment', null, 'public');
      if (!src.first_response_at && src.requester_sub !== user.sub) {
        await c.query('UPDATE tickets SET first_response_at = now() WHERE id = $1 AND first_response_at IS NULL', [src.id]);
      }
      const r = await c.query<{ version: number }>(
        `UPDATE tickets SET status = $2, ${statusTimestampsSql('$2')}, merged_into = $3, version = version + 1, updated_at = now()
          WHERE id = $1 RETURNING version`, [src.id, 'closed', dst.id]);
      await addEvent(c, src.id, user.sub, 'merged', null, dst.number);
      await addEvent(c, src.id, user.sub, 'status', src.status, 'closed');

      const note = `Duplikat ${src.number} zusammengeführt (von ${src.requester_name ?? 'unbekannt'}${same ? ', gleiche Person' : ''}):\n${src.title}`
        + (src.description ? `\n\n${src.description.slice(0, 1500)}` : '');
      await c.query('INSERT INTO ticket_comments (ticket_id, author_sub, author_role, body, internal) VALUES ($1,$2,$3,$4,true)',
        [dst.id, user.sub, primaryRole(user), note]);
      await addEvent(c, dst.id, user.sub, 'merged', src.number, null);
      await addEvent(c, dst.id, user.sub, 'comment', null, 'internal');
      await c.query('UPDATE tickets SET updated_at = now(), version = version + 1 WHERE id = $1', [dst.id]);
      await writeAudit(c, req, { action: 'ticket.merge', entityType: 'ticket', entityId: src.number, details: { into: dst.number, sameRequester: same } });
      return { version: r.rows[0]!.version, into: dst.number };
    });
  });
}
