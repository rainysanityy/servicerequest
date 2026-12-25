import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { mustUser, requireRole } from '../auth.js';
import { requireRight, scopeOf, siteIds, siteSql } from '../siteAccess.js';
import { NO_SITE, selSql, statsSelection } from '../statsScope.js';
import { dayKey } from '../holidays.js';
import {
  backtest, BASIS_LABEL, comparable, conditionalEta, forecastDaily, hourlyProfile, MIN_SAMPLE, peakSlots, profile, slaRisk,
  type Basis, type DoneTicket,
} from '../forecast.js';
import { loadServiceCalendar } from '../workflow.js';

/**
 * Prognosen (siehe forecast.ts). Datenschutz: nur Aggregate über Tickets, keine Auswertung je
 * bearbeitender Person. Dauer-Profile werden erst ab MIN_SAMPLE erledigten Tickets angezeigt.
 */
const H = 3_600_000;
const uuid = z.string().uuid();
const ForecastQuery = z.object({ site: z.union([z.enum(['all', 'none']), uuid]).default('all') }).strict();

interface Cache<T> { at: number; v: T }
let doneCache: Cache<DoneTicket[]> | null = null;

/** Erledigte Tickets der letzten 365 Tage (10 Minuten zwischengespeichert). */
async function loadDone(pool: pg.Pool): Promise<DoneTicket[]> {
  if (doneCache && Date.now() - doneCache.at < 600_000) return doneCache.v;
  const { rows } = await pool.query<{
    site_id: string | null; catalog_item_id: string | null; category_id: string; priority: string; created_at: Date; first_response_at: Date | null; resolved_at: Date;
  }>(`SELECT site_id, catalog_item_id, category_id, priority, created_at, first_response_at, resolved_at
        FROM tickets WHERE resolved_at IS NOT NULL AND resolved_at >= now() - interval '365 days'
       ORDER BY resolved_at DESC LIMIT 20000`);
  const v = rows.map((r) => ({
    siteId: r.site_id, itemId: r.catalog_item_id, categoryId: r.category_id, priority: r.priority,
    createdAt: r.created_at, firstResponseAt: r.first_response_at, resolvedAt: r.resolved_at,
  }));
  doneCache = { at: Date.now(), v };
  return v;
}

/** Voraussichtliche Erledigung eines offenen Tickets (nur Vergleich mit gleichem Eintrag bzw. Kategorie). */
export async function etaFor(pool: pg.Pool, t: { itemId: string | null; categoryId: string; createdAt: Date }): Promise<{ at: string; p80At: string; n: number } | null> {
  const done = (await loadDone(pool)).filter((d) => d.categoryId === t.categoryId);
  const cmp = comparable(done, { itemId: t.itemId, categoryId: t.categoryId, priority: '' }, 'resolution');
  if (!cmp || (cmp.basis !== 'item' && cmp.basis !== 'category')) return null;
  const ageH = (Date.now() - t.createdAt.getTime()) / H;
  const eta = conditionalEta(profile(cmp.hours), ageH);
  if (!eta) return null;
  const at = (h: number) => new Date(t.createdAt.getTime() + h * H).toISOString();
  return { at: at(eta.medianH), p80At: at(eta.p80H), n: cmp.hours.length };
}

export interface RiskInfo { risk: number; phase: 'response' | 'resolution'; basis: Basis; n: number }

/** Risiko je offenem Ticket mit laufender Frist (Reaktion, solange keine erste Antwort, sonst Lösung). */
async function riskFor(pool: pg.Pool, sites: string[] | null, cond: string): Promise<Map<string, RiskInfo & { number: string; title: string; dueAt: string; priority: string }>> {
  const done = await loadDone(pool);
  const { rows } = await pool.query<{
    id: string; number: string; title: string; site_id: string | null; catalog_item_id: string | null; category_id: string; priority: string;
    created_at: Date; first_response_at: Date | null; response_due_at: Date | null; due_at: Date | null;
  }>(`SELECT t.id, t.number, t.title, t.site_id, t.catalog_item_id, t.category_id, t.priority, t.created_at, t.first_response_at, t.response_due_at, t.due_at
        FROM tickets t JOIN ticket_statuses s ON s.code = t.status
       WHERE NOT s.is_final AND t.status <> 'resolved' AND ${cond}
       ORDER BY t.due_at NULLS LAST LIMIT 2000`, [sites]);
  const now = Date.now();
  const out = new Map<string, RiskInfo & { number: string; title: string; dueAt: string; priority: string }>();
  for (const t of rows) {
    const phase = !t.first_response_at && t.response_due_at ? 'response' : 'resolution';
    const due = phase === 'response' ? t.response_due_at : t.due_at;
    if (!due || due.getTime() <= now) continue;               // überfällig zeigt bereits die Ampel
    // Erfahrung der eigenen Dienststelle zuerst; reicht sie für Antrag oder Kategorie nicht, zählen alle
    const like = { itemId: t.catalog_item_id, categoryId: t.category_id, priority: t.priority };
    const own = comparable(done.filter((d) => d.siteId === t.site_id), like, phase);
    const cmp = own && (own.basis === 'item' || own.basis === 'category') ? own : comparable(done, like, phase);
    if (!cmp) continue;
    const ageH = (now - t.created_at.getTime()) / H, dueH = (due.getTime() - t.created_at.getTime()) / H;
    const { risk } = slaRisk(cmp.hours, ageH, dueH);
    out.set(t.id, { risk, phase, basis: cmp.basis, n: cmp.hours.length, number: t.number, title: t.title, dueAt: due.toISOString(), priority: t.priority });
  }
  return out;
}

export async function forecastRoutes(app: FastifyInstance, { pool }: { pool: pg.Pool }) {
  const anyRole = requireRole(pool, 'user', 'first-level', 'admin');
  const support = requireRole(pool, 'first-level', 'admin');

  /** Erfahrungswert für Antragstellende: wie lange dauern Anfragen dieser Art? */
  app.get('/api/catalog/items/:id/duration', { preHandler: anyRole, config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req) => {
    const { id } = z.object({ id: uuid }).strict().parse(req.params);
    const item = (await pool.query<{ category_id: string; default_priority: string }>(
      'SELECT category_id, default_priority FROM catalog_items WHERE id = $1', [id])).rows[0];
    if (!item) return { n: 0 };
    const done = await loadDone(pool);
    // nur Katalogeintrag oder Kategorie – „alle Tickets“ wäre für Antragstellende irreführend
    const cmp = comparable(done.filter((d) => d.categoryId === item.category_id), { itemId: id, categoryId: item.category_id, priority: '' }, 'resolution');
    if (!cmp || (cmp.basis !== 'item' && cmp.basis !== 'category')) return { n: 0 };
    return { n: cmp.hours.length, basis: cmp.basis, basisLabel: BASIS_LABEL[cmp.basis], profile: profile(cmp.hours) };
  });

  /** Risiko je offenem Ticket für die Support-Queue. */
  app.get('/api/support/sla-risk', { preHandler: support, config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    const m = await riskFor(pool, siteIds(await scopeOf(pool, mustUser(req))), siteSql(1));
    return { minSample: MIN_SAMPLE, items: Object.fromEntries([...m].map(([id, r]) => [id, { risk: r.risk, phase: r.phase, basis: r.basis, n: r.n }])) };
  });

  /** Prognosen für die Statistikseite (UHD/Admin). */
  app.get('/api/forecast', { preHandler: requireRight(pool, 'stats', 'read'), config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const { ids: sites } = await statsSelection(pool, mustUser(req), ForecastQuery.parse(req.query).site);
    const now = new Date();
    const { rows } = await pool.query<{ created_at: Date; category_id: string; category_name: string }>(
      `SELECT t.created_at, t.category_id, c.name AS category_name
         FROM tickets t JOIN categories c ON c.id = t.category_id
        WHERE t.created_at >= now() - interval '200 days' AND ${selSql(1)} ORDER BY t.created_at`, [sites]);
    const first = (await pool.query<{ first: Date | null }>(`SELECT min(t.created_at) AS first FROM tickets t WHERE ${selSql(1)}`, [sites])).rows[0]?.first ?? null;
    const historyDays = first ? Math.floor((now.getTime() - first.getTime()) / 86_400_000) : 0;
    const cal = await loadServiceCalendar(pool, sites?.length === 1 && sites[0] !== NO_SITE ? sites[0]! : null);
    const closed = new Set(cal.closed.keys());

    const counts = new Map<string, number>();
    for (const r of rows) { const k = dayKey(r.created_at); counts.set(k, (counts.get(k) ?? 0) + 1); }
    const since = first ?? now;
    const enough = historyDays >= 14 && rows.length >= 10;

    // letzte 28 Tage Ist + 14 Tage Prognose
    const history = Array.from({ length: 28 }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 28 + i);
      return { date: dayKey(d), actual: d >= new Date(since.getFullYear(), since.getMonth(), since.getDate()) ? counts.get(dayKey(d)) ?? 0 : null };
    });
    const daily = enough ? forecastDaily(counts, now, 14, since, closed) : [];
    const todaySoFar = counts.get(dayKey(now)) ?? 0;

    // Kategorien: Anteil der letzten 8 Wochen × Wochenprognose
    const week = daily.slice(0, 7).reduce((s, d) => s + d.expected, 0);
    const recent = rows.filter((r) => r.created_at.getTime() >= now.getTime() - 56 * 86_400_000);
    const byCat = new Map<string, number>();
    for (const r of recent) byCat.set(r.category_name, (byCat.get(r.category_name) ?? 0) + 1);
    const categories = enough && recent.length
      ? [...byCat].map(([label, n]) => ({ label, value: Math.round((week * n) / recent.length * 10) / 10, last8w: n }))
        .sort((a, b) => b.value - a.value)
      : [];

    const heat = hourlyProfile(rows.map((r) => r.created_at), now, 8, since);
    const risks = [...(await riskFor(pool, sites, selSql(1))).entries()]
      .filter(([, r]) => r.risk >= 0.5)
      .sort((a, b) => b[1].risk - a[1].risk)
      .slice(0, 10)
      .map(([id, r]) => ({ id, ...r, basisLabel: BASIS_LABEL[r.basis] }));

    return {
      generatedAt: now.toISOString(), historyDays, enough, todaySoFar,
      history, daily, backtest: enough ? backtest(counts, now, since, closed) : null,
      week: Math.round(week * 10) / 10, categories,
      heatmap: heat, peaks: peakSlots(heat.cells),
      atRisk: risks,
    };
  });
}
