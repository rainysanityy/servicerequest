import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { mustUser, requireRole, type AuthUser } from '../auth.js';
import { requireRight } from '../siteAccess.js';
import { performanceVisible, selSql, statsSelection } from '../statsScope.js';
import { writeAudit } from '../audit.js';
import { uuid } from '../util.js';
import { buildExportXml, exportTickets } from '../statsExport.js';

/**
 * Statistiken mit rollenabhängigem Umfang (serverseitig durchgesetzt):
 *  - user        → allgemeine Service-Kennzahlen der eigenen Dienststelle + eigene Anfragen
 *  - first-level → zusätzlich operative Support-Kennzahlen der sichtbaren Dienststellen (Recht „Statistik“)
 *  - admin       → zusätzlich Katalog und Abschlüsse; Benutzer und Sicherheit nur mit Sicht auf alles
 *
 * Datenschutz (siehe Datenschutzkonzept): ausschließlich aggregierte Werte, keine
 * Auswertungen je bearbeitender Person (keine Leistungs-/Verhaltenskontrolle).
 * Allgemeine Kennzahlen unterdrücken Gruppen mit weniger als K_MIN Tickets. Leistungswerte einer Dienststelle
 * erscheinen nur, wenn mindestens drei Personen beteiligt waren (hidden, siehe statsScope.ts).
 */
const K_MIN = 3;
/** Offen = noch nicht gelöst; gelöste, noch nicht bestätigte Tickets zählen nicht mit (wie done_at in den Grafana-Sichten) */
const OPEN = "NOT s.is_final AND s.code <> 'resolved'";
const SiteParam = z.union([z.enum(['all', 'none']), uuid]).default('all');
const ExportQuery = z.object({
  site: SiteParam,
  days: z.coerce.number().int().refine((d) => [7, 30, 90, 365].includes(d)).default(30),
  tickets: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
}).strict();
const Query = z.object({ site: SiteParam, days: z.coerce.number().int().refine((d) => [7, 30, 90, 365].includes(d)).default(30) }).strict();

/**
 * Tage und Wochen beginnen um Mitternacht deutscher Zeit; die Datenbank rechnet in UTC. Die Reihen laufen deshalb
 * über Ortszeit (ohne Zeitzone), at() macht daraus den Zeitpunkt für den Vergleich, auch bei Sommerzeitwechsel richtig.
 */
const NOW_LOCAL = "(now() AT TIME ZONE 'Europe/Berlin')";
const at = (local: string) => `((${local}) AT TIME ZONE 'Europe/Berlin')`;
const WEEKS = `generate_series(date_trunc('week', ${NOW_LOCAL}) - interval '11 weeks', date_trunc('week', ${NOW_LOCAL}), interval '1 week') AS w(week)`;
/** $1 = Tage, $2 = 'day' oder 'week' */
const BUCKETS = `generate_series(date_trunc($2, ${NOW_LOCAL} - make_interval(days => $1 - 1)), date_trunc($2, ${NOW_LOCAL}), ('1 ' || $2)::interval) AS b(ts)`;

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export async function statsRoutes(app: FastifyInstance, { pool }: { pool: pg.Pool }) {
  const anyRole = requireRole(pool, 'user', 'first-level', 'admin');

  /** need: verlangte Stufe im Bereich „Statistik“, damit Dienststellen in die Kennzahlen eingehen */
  const compute = async (user: AuthUser, days: number, want: string, need: 'read' | 'write' = 'read') => {
    const bucket = days <= 90 ? 'day' : 'week';
    const sel = await statsSelection(pool, user, want, need);
    const isSupport = sel.support, sites = sel.ids;
    const visible = await performanceVisible(pool, sites, days);
    // Administration einer einzelnen Dienststelle: gleiche Auswertung, aber nur für ihre Tickets
    const isAdmin = isSupport && (user.roles as string[]).some((r) => r === 'admin' || r === 'site-admin');
    const q = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as T[];

    // ------------------------------------------------------------ allgemein (alle)
    const [headline] = await q(
      `SELECT
         (SELECT count(*) FROM tickets t JOIN ticket_statuses s ON s.code = t.status WHERE ${OPEN} AND ${selSql(2)}) AS open_now,
         count(*) FILTER (WHERE t.resolved_at IS NOT NULL) AS resolved,
         round((100.0 * count(*) FILTER (WHERE t.resolved_at <= t.due_at) / NULLIF(count(*) FILTER (WHERE t.due_at IS NOT NULL), 0))::numeric, 1) AS sla_pct,
         round((avg(extract(epoch FROM t.resolved_at - t.created_at)) / 3600)::numeric, 1) AS avg_resolution_h,
         round((percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM t.first_response_at - t.created_at)) / 3600)::numeric, 1) AS median_first_response_h
       FROM tickets t
      WHERE t.resolved_at >= now() - make_interval(days => $1) AND ${selSql(2)}`,
      [days, sites],
    );
    const resolvedWeekly = await q(
      `SELECT to_char(w.week, 'DD.MM.') AS label, count(t.id)::int AS value
         FROM ${WEEKS}
         LEFT JOIN tickets t ON t.resolved_at >= ${at('w.week')} AND t.resolved_at < ${at("w.week + interval '1 week'")} AND ${selSql(1)}
        GROUP BY w.week ORDER BY w.week`, [sites],
    );
    // Je Zeile zusätzlich: innerhalb der Auswahl mindestens drei Personen, außerhalb keine oder mindestens drei (Differenz)
    const cell = (cond: string) => `($2::uuid[] IS NULL OR (count(DISTINCT t.assignee_sub) FILTER (WHERE ${cond} AND ${selSql(2)}) >= 3
      AND count(DISTINCT t.assignee_sub) FILTER (WHERE ${cond} AND NOT ${selSql(2)}) NOT IN (1, 2)))`;
    const resolutionByCategory = visible ? await q(
      `SELECT c.name AS label, (count(*) FILTER (WHERE ${selSql(2)}))::int AS n,
              round((avg(extract(epoch FROM t.resolved_at - t.created_at)) FILTER (WHERE ${selSql(2)}) / 3600)::numeric, 1) AS value
         FROM tickets t JOIN categories c ON c.id = t.category_id
        WHERE t.resolved_at >= now() - make_interval(days => $1)
        GROUP BY c.name, c.sort_order HAVING count(*) FILTER (WHERE ${selSql(2)}) >= $3 AND ${cell('TRUE')} ORDER BY c.sort_order`,
      [days, sites, K_MIN],
    ) : [];
    const mine = await q(
      `SELECT s.code, s.label, s.sort_order, count(t.id)::int AS value
         FROM ticket_statuses s LEFT JOIN tickets t ON t.status = s.code AND t.requester_sub = $1
        GROUP BY s.code, s.label, s.sort_order ORDER BY s.sort_order`,
      [user.sub],
    );

    const perf = (v: unknown) => (visible ? num(v) : null);
    const result: Record<string, unknown> = {
      scope: isAdmin ? 'admin' : isSupport ? 'support' : 'user',
      days, site: sel.site, siteName: sel.name, sites: sel.options, hidden: !visible,
      general: {
        openNow: num(headline?.['open_now']),
        resolved: perf(headline?.['resolved']),
        slaPct: perf(headline?.['sla_pct']),
        avgResolutionHours: perf(headline?.['avg_resolution_h']),
        medianFirstResponseHours: perf(headline?.['median_first_response_h']),
        resolvedWeekly: visible ? resolvedWeekly : [],
        resolutionByCategory: resolutionByCategory.map((r) => ({ ...r, value: num(r['value']) })),
        mine,
      },
    };

    // ------------------------------------------------------------ Support (UHD + Admin)
    if (isSupport) {
      const [openByStatus, openByPriority, flow, slaByPriority, aging, categoryVolume, [ops]] = await Promise.all([
        q(`SELECT s.code, s.label, count(t.id)::int AS value FROM ticket_statuses s
             LEFT JOIN tickets t ON t.status = s.code AND ${selSql(1)} WHERE ${OPEN}
            GROUP BY s.code, s.label, s.sort_order ORDER BY s.sort_order`, [sites]),
        q(`SELECT p.priority AS code, count(t.id)::int AS value
             FROM unnest(ARRAY['low','medium','high','critical']) WITH ORDINALITY AS p(priority, ord)
             LEFT JOIN (SELECT t.priority, t.id FROM tickets t JOIN ticket_statuses s ON s.code = t.status WHERE ${OPEN} AND ${selSql(1)}) t
               ON t.priority = p.priority
            GROUP BY p.priority, p.ord ORDER BY p.ord`, [sites]),
        q(`SELECT to_char(b.ts, 'DD.MM.') AS label,
                  (SELECT count(*) FROM tickets t WHERE t.created_at >= ${at('b.ts')} AND t.created_at < ${at("b.ts + ('1 ' || $2)::interval")} AND ${selSql(3)})::int AS created,
                  (SELECT count(*) FROM tickets t WHERE t.resolved_at >= ${at('b.ts')} AND t.resolved_at < ${at("b.ts + ('1 ' || $2)::interval")} AND ${selSql(3)})::int AS resolved
             FROM ${BUCKETS}
            ORDER BY b.ts`, [days, bucket, sites]),
        // dieselben Tickets wie die SLA-Erfüllung oben: im Zeitraum gelöst
        q(`SELECT p.priority AS code,
                  (count(t.id) FILTER (WHERE ${selSql(2)}))::int AS resolved,
                  round((100.0 * count(t.id) FILTER (WHERE t.resolved_at <= t.due_at AND ${selSql(2)}) / NULLIF(count(t.id) FILTER (WHERE t.due_at IS NOT NULL AND ${selSql(2)}), 0))::numeric, 1) AS sla_pct,
                  round((percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM t.first_response_at - t.created_at)) FILTER (WHERE ${selSql(2)}) / 3600)::numeric, 1) AS median_first_response_h,
                  NOT ${cell('TRUE')} AS hidden
             FROM unnest(ARRAY['low','medium','high','critical']) WITH ORDINALITY AS p(priority, ord)
             LEFT JOIN tickets t ON t.priority = p.priority AND t.resolved_at >= now() - make_interval(days => $1)
            GROUP BY p.priority, p.ord ORDER BY p.ord`, [days, sites]),
        q(`SELECT b.label, count(t.id)::int AS value
             FROM (VALUES (1, '< 1 Tag', 0, 1), (2, '1–3 Tage', 1, 3), (3, '3–7 Tage', 3, 7), (4, '7–14 Tage', 7, 14), (5, '> 14 Tage', 14, 100000))
                  AS b(ord, label, lo, hi)
             LEFT JOIN (SELECT t.id, extract(epoch FROM now() - t.created_at) / 86400 AS age
                          FROM tickets t JOIN ticket_statuses s ON s.code = t.status WHERE ${OPEN} AND ${selSql(1)}) t
               ON t.age >= b.lo AND t.age < b.hi
            GROUP BY b.ord, b.label ORDER BY b.ord`, [sites]),
        q(`SELECT c.name AS label, count(t.id)::int AS value FROM categories c
             LEFT JOIN tickets t ON t.category_id = c.id AND t.created_at >= now() - make_interval(days => $1) AND ${selSql(2)}
            WHERE c.active GROUP BY c.name, c.sort_order ORDER BY c.sort_order`, [days, sites]),
        q(`SELECT count(*) FILTER (WHERE t.assignee_sub IS NULL)::int AS unassigned,
                  count(*) FILTER (WHERE t.due_at < now())::int AS overdue,
                  count(*) FILTER (WHERE t.status = 'waiting_for_user')::int AS waiting_for_user
             FROM tickets t JOIN ticket_statuses s ON s.code = t.status WHERE ${OPEN} AND ${selSql(1)}`, [sites]),
      ]);
      // Zufriedenheit (nur Durchschnitt/Verteilung; erst ab K_MIN Bewertungen)
      const fb = (await q<{ n: number; avg: string | null; d1: number; d2: number; d3: number; d4: number; d5: number; closed: number }>(
        `SELECT count(f.*)::int AS n, round(avg(f.rating)::numeric, 1)::text AS avg,
                count(*) FILTER (WHERE f.rating = 1)::int AS d1, count(*) FILTER (WHERE f.rating = 2)::int AS d2,
                count(*) FILTER (WHERE f.rating = 3)::int AS d3, count(*) FILTER (WHERE f.rating = 4)::int AS d4,
                count(*) FILTER (WHERE f.rating = 5)::int AS d5,
                (SELECT count(*)::int FROM tickets t WHERE t.resolved_at >= now() - make_interval(days => $1) AND t.merged_into IS NULL AND ${selSql(2)}) AS closed
           FROM ticket_feedback f JOIN tickets t ON t.id = f.ticket_id
          WHERE f.created_at >= now() - make_interval(days => $1) AND ${selSql(2)}`, [days, sites]))[0];
      const feedback = !visible ? { n: 0, avg: null, dist: null, responseRate: null } : fb && fb.n >= K_MIN
        ? { n: fb.n, avg: num(fb.avg), dist: [fb.d1, fb.d2, fb.d3, fb.d4, fb.d5], responseRate: fb.closed ? Math.round((fb.n / fb.closed) * 100) : null }
        : { n: fb?.n ?? 0, avg: null, dist: null, responseRate: null };
      result['support'] = {
        feedback,
        openByStatus, openByPriority, aging, categoryVolume,
        flow: visible ? flow : flow.map((f) => ({ ...f, resolved: null })),
        // gelöst = 0 verrät nichts über einzelne Personen und bleibt sichtbar
        slaByPriority: slaByPriority.map((r) => (visible && (!r['hidden'] || r['resolved'] === 0)
          ? { code: r['code'], resolved: r['resolved'], sla_pct: num(r['sla_pct']), median_first_response_h: r['hidden'] ? null : num(r['median_first_response_h']), hidden: false }
          : { code: r['code'], resolved: null, sla_pct: null, median_first_response_h: null, hidden: true })),
        unassigned: ops?.['unassigned'] ?? 0, overdue: ops?.['overdue'] ?? 0, waitingForUser: ops?.['waiting_for_user'] ?? 0,
      };
    }

    // ------------------------------------------------------------ Administration
    if (isAdmin) {
      const [topItems, outcomes, usersWeekly, [userCounts], deniedFlow, topActions] = await Promise.all([
        q(`SELECT ci.name AS label, count(t.id)::int AS value FROM tickets t JOIN catalog_items ci ON ci.id = t.catalog_item_id
            WHERE t.created_at >= now() - make_interval(days => $1) AND ${selSql(2)}
            GROUP BY ci.name ORDER BY value DESC, ci.name LIMIT 10`, [days, sites]),
        q(`SELECT s.code, s.label, count(t.id)::int AS value
             FROM ticket_statuses s LEFT JOIN tickets t ON t.status = s.code AND t.closed_at >= now() - make_interval(days => $1) AND ${selSql(2)}
            WHERE s.is_final GROUP BY s.code, s.label, s.sort_order ORDER BY s.sort_order`, [days, sites]),
        q(`SELECT to_char(w.week, 'DD.MM.') AS label,
                  (SELECT count(*) FROM user_profiles p WHERE p.first_seen >= ${at('w.week')} AND p.first_seen < ${at("w.week + interval '1 week'")})::int AS value
             FROM ${WEEKS}
            ORDER BY w.week`),
        q(`SELECT count(*)::int AS total,
                  count(*) FILTER (WHERE last_seen >= now() - interval '30 days')::int AS active_30d,
                  count(*) FILTER (WHERE 'admin' = ANY(roles))::int AS admins,
                  count(*) FILTER (WHERE 'first-level' = ANY(roles) AND NOT 'admin' = ANY(roles))::int AS uhd,
                  count(*) FILTER (WHERE NOT roles && ARRAY['first-level','admin']::text[])::int AS users
             FROM user_profiles WHERE username NOT LIKE 'anon-%'`),
        q(`SELECT to_char(b.ts, 'DD.MM.') AS label,
                  (SELECT count(*) FROM audit_log a WHERE a.outcome = 'denied' AND a.ts >= ${at('b.ts')} AND a.ts < ${at("b.ts + ('1 ' || $2)::interval")})::int AS value
             FROM ${BUCKETS}
            ORDER BY b.ts`, [days, bucket]),
        q(`SELECT action AS label, count(*)::int AS value FROM audit_log
            WHERE ts >= now() - make_interval(days => $1) GROUP BY action ORDER BY value DESC LIMIT 8`, [days]),
      ]);
      const feedbackComments = await q(
        `SELECT t.number, f.rating, f.comment, f.created_at FROM ticket_feedback f JOIN tickets t ON t.id = f.ticket_id
          WHERE f.comment IS NOT NULL AND f.created_at >= now() - make_interval(days => $1) AND ${selSql(2)} ORDER BY f.created_at DESC LIMIT 10`, [days, sites]);
      // Benutzer, Rollen und Audit gehören zu keiner Dienststelle und erscheinen nur in der Gesamtansicht
      const portal = sites ? {} : { usersWeekly, users: userCounts, deniedFlow, topActions };
      result['admin'] = { topItems, outcomes: visible ? outcomes : [], feedbackComments: visible ? feedbackComments : [], ...portal };
    }
    return { result, sel, visible };
  };

  app.get('/api/stats', { preHandler: anyRole, config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    const { days, site } = Query.parse(req.query);
    return (await compute(mustUser(req), days, site)).result;
  });

  /**
   * Anonymisierter XML-Export (UHD/Admin) zur Auswertung, z. B. in KI-Werkzeugen:
   * Kennzahlen wie auf der Statistikseite (ohne Freitext) und je Ticket nur strukturierte Merkmale –
   * keine Namen, E-Mail-Adressen, Titel, Beschreibungen, Formularangaben, Nachrichten oder Bearbeitende.
   */
  app.get('/api/stats/export.xml', { preHandler: requireRight(pool, 'stats', 'write'), config: { rateLimit: { max: 6, timeWindow: '1 minute' } } }, async (req, reply) => {
    const user = mustUser(req);
    const { days, tickets, site } = ExportQuery.parse(req.query);
    const { result: stats, sel, visible } = await compute(user, days, site, 'write');
    delete stats['sites'];
    const admin = stats['admin'] as Record<string, unknown> | undefined;
    if (admin) delete admin['feedbackComments'];                 // Freitext gehört nicht in den Export
    delete (stats['general'] as Record<string, unknown>)['mine'];   // eigene Tickets der exportierenden Person
    const rows = tickets ? await exportTickets(pool, days, sel.ids, visible) : [];
    await writeAudit(pool, req, { action: 'stats.export', entityType: 'stats', entityId: `${days}d`, details: { format: 'xml', site: sel.site, tickets: rows.length } });
    const xml = buildExportXml({ days, site: sel.name ?? '', generatedAt: new Date(), stats, tickets: rows });
    const stamp = new Date().toISOString().slice(0, 10);
    reply.header('Content-Type', 'application/xml; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="servicerequest-statistik-${days}d-${stamp}.xml"`)
      .header('Cache-Control', 'no-store');
    return xml;
  });
}
