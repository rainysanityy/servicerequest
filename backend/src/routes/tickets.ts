import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { hasRole, mustUser, requireRole } from '../auth.js';
import { allows, levelOf, requireRight, scopeOf, seesSite, personSql, siteIds } from '../siteAccess.js';
import { siteForNewTicket } from '../sites.js';
import { writeAudit } from '../audit.js';
import { withTx } from '../db.js';
import { parseFormData, type FormSchema } from '../formSchema.js';
import { approverEmailsFor, notifyDelegate } from '../delegation.js';
import { BeneficiariesInput, checkBeneficiaries, insertBeneficiaries } from '../beneficiaries.js';
import {
  addEvent, assertNotFinal, changeStatus, getTicketDetail, lockTicketForUser, markFirstResponse, primaryRole,
  TICKET_LIST_COLUMNS, TICKET_LIST_JOINS,
} from '../ticketService.js';
import { HttpError, likeEscape, line, notFound, pagination, text, uuid, type Priority } from '../util.js';
import { slaFor } from '../workflow.js';

const CreateTicket = z
  .object({
    catalogItemId: uuid,
    // optional: ohne Angabe bildet der Server den Titel aus Antragsname und Angaben (autoTitle)
    title: line(3, 160).optional(),
    description: text(0, 5000).default(''),
    formData: z.record(z.string(), z.unknown()).default({}),
    // Nur bei Katalogeinträgen mit Freigabe: E-Mail der/des Vorgesetzten
    approverEmail: z.string().trim().toLowerCase().max(254).email().optional(),
    // Nur bei Katalogeinträgen mit Gruppenantrag: mehrere Personen oder eine ganze Abteilung
    beneficiaries: BeneficiariesInput.optional(),
    // Nur UHD/Administration: Ticket im Auftrag einer anderen Person anlegen (z. B. nach einem Anruf)
    onBehalfOf: z.string().min(1).max(255).optional(),
    // Dienststelle, deren UHD das Ticket bearbeitet; darf nur fehlen, wenn es keine Auswahl gibt
    siteId: uuid.optional(),
  })
  .strict();
const PeopleQuery = z.object({ q: z.string().trim().min(2).max(100) }).strict();

/**
 * Tickettitel ohne Kurzbeschreibung: Antragsname + erste aussagekräftige Angabe
 * (erste Zeile der Hinweise, sonst erstes Text-/Auswahlfeld ohne Profil-Vorbelegung).
 */
export function autoTitle(itemName: string, description: string, schema: FormSchema, data: Record<string, unknown>): string {
  const clean = (v: string) => v.replace(/\s+/g, ' ').trim();
  let detail = clean(description.split('\n').find((l) => l.trim()) ?? '');
  if (!detail) {
    for (const f of schema.fields) {
      if (f.prefill || f.type === 'email' || f.type === 'checkbox' || f.type === 'date' || f.type === 'number') continue;
      const v = data[f.name];
      if (typeof v !== 'string' || !v.trim()) continue;
      detail = clean(f.type === 'select' ? (f.options?.find((o) => o.value === v)?.label ?? v) : v.split('\n')[0] ?? '');
      if (detail) break;
    }
  }
  const t = detail ? `${itemName}: ${detail}` : itemName;
  return t.length > 160 ? `${t.slice(0, 159)}…` : t;
}

const ListQuery = pagination
  .extend({
    state: z.enum(['open', 'closed', 'all']).default('all'),
    // mine = selbst gestellt, for_me = von anderen für mich beantragt (Gruppenantrag)
    scope: z.enum(['mine', 'for_me']).default('mine'),
    status: z.string().regex(/^[a-z_]{2,32}$/).optional(),
    q: z.string().max(100).optional(),
  })
  .strict();

const CommentBody = z.object({ body: text(1, 5000), internal: z.boolean().default(false) }).strict();
const TransitionBody = z.object({
  to: z.string().regex(/^[a-z_]{2,32}$/),
  version: z.number().int().min(1),
  comment: text(1, 5000).optional(),
}).strict();
const IdParam = z.object({ id: uuid }).strict();

export async function ticketRoutes(app: FastifyInstance, { pool, allowedEmailDomains = [] }: { pool: pg.Pool; allowedEmailDomains?: string[] }) {
  const anyRole = requireRole(pool, 'user', 'first-level', 'admin');

  // ---- Ticket anlegen ------------------------------------------------------
  app.post('/api/tickets', {
    preHandler: anyRole,
    config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
  }, async (req, reply) => {
    const user = mustUser(req);
    const body = CreateTicket.parse(req.body);
    const onBehalf = body.onBehalfOf && body.onBehalfOf !== user.sub ? body.onBehalfOf : null;
    const scope = await scopeOf(pool, user);
    if (onBehalf && !allows(levelOf(scope, 'onbehalf'), 'write')) {
      throw new HttpError(403, 'Sie dürfen keine Tickets für andere Personen anlegen', 'forbidden');
    }

    const result = await withTx(pool, async (c) => {
      // anfragende Person: man selbst oder – im Auftrag – ein vorhandenes Portal-Konto
      let requester = { sub: user.sub, email: user.email, name: user.name || user.username, username: user.username };
      if (onBehalf) {
        const p = (await c.query<{ sub: string; email: string | null; display_name: string; username: string }>(
          `SELECT sub, email, display_name, username FROM user_profiles WHERE sub = $1 AND ${personSql(2, 'user_profiles')}`,
          [onBehalf, siteIds(scope, 'onbehalf', 'write')])).rows[0];
        if (!p) throw new HttpError(422, 'Diese Person hat noch kein Portal-Konto (noch nie angemeldet)', 'person_unknown');
        requester = { sub: p.sub, email: p.email ?? '', name: p.display_name, username: p.username };
      }
      const item = await c.query<{ id: string; name: string; category_id: string; form_schema: unknown; default_priority: Priority; requires_approval: boolean; allow_group: boolean }>(
        `SELECT ci.id, ci.name, ci.category_id, ci.form_schema, ci.default_priority, ci.requires_approval, ci.allow_group
           FROM catalog_items ci JOIN categories cat ON cat.id = ci.category_id
          WHERE ci.id = $1 AND ci.active AND cat.active`,
        [body.catalogItemId],
      );
      const it = item.rows[0];
      if (!it) throw new HttpError(422, 'Katalogeintrag nicht verfügbar', 'invalid_item');

      // Serverseitige Validierung gegen die Formulardefinition (nie dem Client vertrauen)
      const formData = parseFormData(it.form_schema, body.formData);
      let prio: Priority = it.default_priority;
      if (formData['blocking'] === true || formData['impact'] === 'many') prio = 'high';

      // Freigabe: Adresse der/des Vorgesetzten prüfen (Pflicht, nicht die eigene, zulässige Domain)
      let approver: string | null = null;
      if (it.requires_approval) {
        approver = body.approverEmail ?? null;
        if (!approver) throw new HttpError(422, 'Bitte die E-Mail-Adresse der/des Vorgesetzten für die Freigabe angeben', 'approver_required');
        if (requester.email && approver === requester.email.toLowerCase()) {
          throw new HttpError(422, 'Sie können Ihre eigene Anfrage nicht freigeben – bitte die Adresse der/des Vorgesetzten angeben', 'approver_self');
        }
        const domain = approver.split('@')[1] ?? '';
        if (allowedEmailDomains.length && !allowedEmailDomains.some((d) => domain === d || domain.endsWith(`.${d}`))) {
          throw new HttpError(422, `Freigabe nur über eine dienstliche Adresse (${allowedEmailDomains.map((d) => `@${d}`).join(', ')})`, 'approver_domain');
        }
      }
      const status = approver ? 'waiting_for_approval' : 'new';

      // Gruppenantrag: nur wo der Katalogeintrag es erlaubt
      const group = body.beneficiaries ?? null;
      if (group) {
        if (!it.allow_group) throw new HttpError(422, 'Für diesen Katalogeintrag sind keine Gruppenanträge möglich', 'group_not_allowed');
        checkBeneficiaries(group, allowedEmailDomains);
      }

      const siteId = await siteForNewTicket(c, body.siteId);
      const now = new Date();
      const sla = await slaFor(c, prio, now, siteId);
      const ins = await c.query<{ id: string; number: string }>(
        `INSERT INTO tickets (requester_sub, category_id, catalog_item_id, title, description, form_data,
                              priority, status, response_due_at, due_at, beneficiary_mode, created_by_sub, first_response_at, site_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$10,$8,$9,$11,$12, CASE WHEN $12::text IS NULL THEN NULL ELSE now() END, $13) RETURNING id, number`,
        [requester.sub, it.category_id, it.id, body.title ?? autoTitle(it.name, body.description, it.form_schema as FormSchema, formData), body.description, JSON.stringify(formData), prio, sla.responseDueAt, sla.dueAt, status,
          group?.mode ?? 'self', onBehalf ? user.sub : null, siteId],
      );
      const t = ins.rows[0]!;
      await addEvent(c, t.id, user.sub, 'created', null, status);
      if (onBehalf) {
        // Kontakt mit dem Service Desk hat stattgefunden (z. B. Anruf) → zählt als erste Reaktion
        await c.query(`SELECT notify_user($1, $2, 'created_for_you', $3, $4)`,
          [requester.sub, t.id, user.sub, `${user.name || user.username} hat für Sie ein Ticket angelegt`]);
      }
      const beneficiaryCount = group ? await insertBeneficiaries(c, t.id, group) : 0;
      if (approver) {
        await c.query('INSERT INTO ticket_approvals (ticket_id, approver_email) VALUES ($1, $2)', [t.id, approver]);
        await addEvent(c, t.id, user.sub, 'approval', null, 'requested');
        await notifyDelegate(c, t.id, approver, requester.sub, `Freigabe angefragt von ${requester.name} (Vertretung für ${approver})`);
      }
      await writeAudit(c, req, {
        action: 'ticket.create', entityType: 'ticket', entityId: t.number,
        details: {
          category: it.category_id, item: it.id, priority: prio, site: siteId, approvalRequested: !!approver,
          ...(onBehalf ? { onBehalfOf: requester.username } : {}),
          ...(group ? { beneficiaryMode: group.mode, beneficiaries: beneficiaryCount } : {}),
        },
      });
      // im Auftrag für eine andere Dienststelle angelegt: Die anlegende Person kann das Ticket danach nicht öffnen
      return { ...t, visible: !onBehalf || seesSite(scope, siteId) };
    });
    reply.code(201);
    return result;
  });

  // ---- Personensuche für „Ticket im Auftrag“ (UHD/Administration) ----------
  app.get('/api/support/people', { preHandler: requireRight(pool, 'onbehalf', 'write') }, async (req) => {
    const { q } = PeopleQuery.parse(req.query);
    const like = `%${likeEscape(q)}%`;
    const { rows } = await pool.query(
      `SELECT sub, display_name AS name, username, lower(email) AS email, home_site_id
         FROM user_profiles
        WHERE (display_name ILIKE $1 OR username ILIKE $1 OR email ILIKE $1) AND ${personSql(2, 'user_profiles')}
        ORDER BY display_name LIMIT 10`, [like, siteIds(await scopeOf(pool, mustUser(req)), 'onbehalf', 'write')]);
    return { items: rows };
  });

  // ---- Eigene Tickets auflisten -------------------------------------------
  app.get('/api/tickets', { preHandler: anyRole }, async (req) => {
    const user = mustUser(req);
    const q = ListQuery.parse(req.query);
    const where: string[] = [];
    const params: unknown[] = [];
    if (q.scope === 'for_me') {
      if (!user.email) return { items: [], total: 0, page: q.page, pageSize: q.pageSize };
      params.push(user.email.toLowerCase(), user.sub);
      where.push(`NOT t.anonymized AND t.requester_sub <> $2
        AND EXISTS (SELECT 1 FROM ticket_beneficiaries b WHERE b.ticket_id = t.id AND b.email = $1)`);
    } else {
      params.push(user.sub);
      where.push('t.requester_sub = $1');
    }
    if (q.state === 'open') where.push('NOT s.is_final');
    if (q.state === 'closed') where.push('s.is_final');
    if (q.status) {
      params.push(q.status);
      where.push(`t.status = $${params.length}`);
    }
    if (q.q && q.q.trim()) {
      params.push(`%${likeEscape(q.q.trim())}%`);
      where.push(`(t.title ILIKE $${params.length} OR t.number ILIKE $${params.length})`);
    }
    const whereSql = where.join(' AND ');
    const count = await pool.query<{ n: string }>(`SELECT count(*) AS n ${TICKET_LIST_JOINS} WHERE ${whereSql}`, params);
    params.push(q.pageSize, (q.page - 1) * q.pageSize);
    const { rows } = await pool.query(
      `SELECT ${TICKET_LIST_COLUMNS} ${TICKET_LIST_JOINS} WHERE ${whereSql}
        ORDER BY s.is_final, t.updated_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    return { items: rows, total: Number(count.rows[0]?.n ?? 0), page: q.page, pageSize: q.pageSize };
  });

  // ---- Zusammenfassung für Startseite -------------------------------------
  app.get('/api/tickets/summary', { preHandler: anyRole }, async (req) => {
    const user = mustUser(req);
    const { rows } = await pool.query(
      `SELECT count(*) FILTER (WHERE NOT s.is_final)                    AS open,
              count(*) FILTER (WHERE t.status = 'waiting_for_user')    AS waiting_for_me,
              count(*) FILTER (WHERE t.status = 'resolved')            AS to_confirm,
              count(*) FILTER (WHERE s.is_final)                       AS closed
         FROM tickets t JOIN ticket_statuses s ON s.code = t.status
        WHERE t.requester_sub = $1`,
      [user.sub],
    );
    const ap = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM ticket_approvals a JOIN tickets t ON t.id = a.ticket_id
        WHERE a.state = 'pending' AND t.status = 'waiting_for_approval' AND a.approver_email = ANY($1::text[]) AND t.requester_sub <> $2`,
      [await approverEmailsFor(pool, user.email), user.sub],
    );
    const vr = allows(levelOf(await scopeOf(pool, user), 'approvers'), 'read')
      ? (await pool.query<{ n: string }>(`SELECT count(*)::text AS n FROM approver_verifications v JOIN user_profiles u ON u.sub = v.sub
          WHERE v.state = 'requested' AND v.sub <> $1 AND ${personSql(2)}`, [user.sub, siteIds(await scopeOf(pool, user), 'approvers')])).rows[0]?.n ?? '0'
      : undefined;
    return { ...rows[0], approvals_pending: user.email ? ap.rows[0]?.n ?? '0' : '0', ...(vr !== undefined ? { approver_requests: vr } : {}) };
  });

  // ---- Detail --------------------------------------------------------------
  app.get('/api/tickets/:id', { preHandler: anyRole }, async (req) => {
    const user = mustUser(req);
    const { id } = IdParam.parse(req.params);
    return getTicketDetail(pool, id, user);
  });

  // ---- Kommentar / Rückfrage beantworten ----------------------------------
  app.post('/api/tickets/:id/comments', {
    preHandler: anyRole,
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
  }, async (req, reply) => {
    const user = mustUser(req);
    const { id } = IdParam.parse(req.params);
    const body = CommentBody.parse(req.body);

    await withTx(pool, async (c) => {
      const t = await lockTicketForUser(c, id, user);
      const isRequester = t.requester_sub === user.sub;
      const isSupport = hasRole(t.actor, 'first-level', 'admin');
      if (body.internal && !isSupport) throw new HttpError(403, 'Interne Notizen sind dem Support vorbehalten', 'forbidden');
      const st = await c.query<{ is_final: boolean }>('SELECT is_final FROM ticket_statuses WHERE code = $1', [t.status]);
      assertNotFinal(!!st.rows[0]?.is_final);

      const role = primaryRole(t.actor);
      await c.query(
        'INSERT INTO ticket_comments (ticket_id, author_sub, author_role, body, internal) VALUES ($1,$2,$3,$4,$5)',
        [id, user.sub, role, body.body, body.internal],
      );
      await addEvent(c, id, user.sub, 'comment', null, body.internal ? 'internal' : 'public');
      if (!body.internal) await markFirstResponse(c, t, t.actor);

      // Antwort auf Rückfrage -> Ticket geht automatisch zurück an den Support
      // Nachricht der anfragenden Person holt ein zurückgestelltes Ticket sofort zurück in die Queue
      if (isRequester && !isSupport) await c.query('UPDATE tickets SET snoozed_until = NULL WHERE id = $1 AND snoozed_until IS NOT NULL', [id]);
      if (isRequester && t.status === 'waiting_for_user') {
        await c.query(
          `UPDATE tickets SET status = 'in_progress', version = version + 1, updated_at = now() WHERE id = $1`,
          [id],
        );
        await addEvent(c, id, user.sub, 'status', 'waiting_for_user', 'in_progress');
      } else {
        await c.query('UPDATE tickets SET updated_at = now(), version = version + 1 WHERE id = $1', [id]);
      }
      await writeAudit(c, req, {
        action: 'ticket.comment', entityType: 'ticket', entityId: t.number, details: { internal: body.internal },
      });
    });
    reply.code(201);
    return { ok: true };
  });

  // ---- Statuswechsel (Workflow-geprüft) ------------------------------------
  app.post('/api/tickets/:id/transition', { preHandler: anyRole }, async (req) => {
    const user = mustUser(req);
    const { id } = IdParam.parse(req.params);
    const body = TransitionBody.parse(req.body);
    const exists = await pool.query('SELECT 1 FROM ticket_statuses WHERE code = $1', [body.to]);
    if (!exists.rowCount) throw notFound();
    return changeStatus(pool, req, user, id, body.to, body.version, body.comment);
  });
}
