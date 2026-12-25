import type pg from 'pg';
import { NO_SITE, selSql } from './statsScope.js';

/**
 * Anonymisierter Statistik-Export als XML.
 * Je Ticket nur strukturierte Merkmale; Zeitpunkte auf volle Stunden gerundet; laufende Nummer statt
 * Ticketnummer. Bewusst nicht enthalten: Personen (anfragend, bearbeitend, freigebend), E-Mail-Adressen,
 * Titel, Beschreibung, Formularangaben, Nachrichten, Kommentare der Zufriedenheitsabfrage.
 * Zeiten, SLA und Bewertung einer einzelnen Dienststelle nur, wenn genug Personen beteiligt waren (statsScope.ts).
 */
export interface ExportTicket {
  /** Name der Dienststelle; null bei geschützten (zu wenige Bearbeitende) */
  site: string | null;
  category: string; categoryName: string; item: string | null; priority: string; status: string; final: boolean;
  createdHour: string; weekday: number; hour: number;
  firstResponseMin: number | null; resolutionMin: number | null;
  responseSlaMet: boolean | null; resolutionSlaMet: boolean | null;
  approval: string | null; approvalWaitH: number | null;
  groupMode: string; groupSize: number; reopened: number; publicMessages: number; internalNotes: number;
  merged: boolean; snoozed: boolean; rating: number | null;
}

export async function exportTickets(pool: pg.Pool, days: number, sites: string[] | null, performance: boolean): Promise<ExportTicket[]> {
  const { rows } = await pool.query<{
    site: string | null; protected: boolean; category: string; category_name: string; item: string | null; priority: string; status: string; final: boolean;
    created_hour: Date; first_response_min: string | null; resolution_min: string | null;
    response_met: boolean | null; resolution_met: boolean | null; approval: string | null; approval_wait_h: string | null;
    group_mode: string; group_size: number; reopened: number; public_messages: number; internal_notes: number;
    merged: boolean; snoozed: boolean; rating: number | null;
  }>(
    `SELECT CASE WHEN t.site_id IS NULL THEN 'Ohne Dienststelle' ELSE si.name END AS site, coalesce(t.site_id, '${NO_SITE}'::uuid) = ANY(p.prot) AS protected,
            t.category_id AS category, c.name AS category_name, ci.name AS item, t.priority, t.status, s.is_final AS final,
            date_trunc('hour', t.created_at) AS created_hour,
            round(extract(epoch FROM t.first_response_at - t.created_at) / 60) AS first_response_min,
            round(extract(epoch FROM t.resolved_at - t.created_at) / 60) AS resolution_min,
            CASE WHEN t.response_due_at IS NULL THEN NULL WHEN t.first_response_at IS NULL THEN (CASE WHEN now() > t.response_due_at THEN FALSE END)
                 ELSE t.first_response_at <= t.response_due_at END AS response_met,
            CASE WHEN t.due_at IS NULL THEN NULL WHEN t.resolved_at IS NULL THEN (CASE WHEN now() > t.due_at THEN FALSE END)
                 ELSE t.resolved_at <= t.due_at END AS resolution_met,
            a.state AS approval,
            round((extract(epoch FROM a.decided_at - a.created_at) / 3600)::numeric, 1) AS approval_wait_h,
            t.beneficiary_mode AS group_mode,
            (SELECT count(*)::int FROM ticket_beneficiaries b WHERE b.ticket_id = t.id) AS group_size,
            (SELECT count(*)::int FROM ticket_events e WHERE e.ticket_id = t.id AND e.event_type = 'status' AND e.from_value = 'resolved'
                AND e.to_value NOT IN (SELECT code FROM ticket_statuses WHERE is_final)) AS reopened,
            (SELECT count(*)::int FROM ticket_comments m WHERE m.ticket_id = t.id AND NOT m.internal) AS public_messages,
            (SELECT count(*)::int FROM ticket_comments m WHERE m.ticket_id = t.id AND m.internal) AS internal_notes,
            t.merged_into IS NOT NULL AS merged,
            EXISTS (SELECT 1 FROM ticket_events e WHERE e.ticket_id = t.id AND e.event_type = 'snoozed' AND e.to_value IS NOT NULL) AS snoozed,
            f.rating
       FROM tickets t
       CROSS JOIN (SELECT stats_protected_sites(now() - make_interval(days => $1)) AS prot OFFSET 0) p
       LEFT JOIN sites si ON si.id = t.site_id
       JOIN categories c ON c.id = t.category_id
       JOIN ticket_statuses s ON s.code = t.status
       LEFT JOIN catalog_items ci ON ci.id = t.catalog_item_id
       LEFT JOIN ticket_approvals a ON a.ticket_id = t.id
       LEFT JOIN ticket_feedback f ON f.ticket_id = t.id
      WHERE t.created_at >= now() - make_interval(days => $1) AND ${selSql(2)}
      ORDER BY t.created_at
      LIMIT 50000`, [days, sites]);
  return rows.map((r) => {
    const local = new Date(r.created_hour);
    const perf = <T,>(v: T) => (performance ? v : null);
    return {
      site: r.protected && sites?.length !== 1 ? null : r.site,
      category: r.category, categoryName: r.category_name, item: r.item, priority: r.priority, status: r.status, final: r.final,
      createdHour: local.toISOString(), weekday: ((local.getDay() + 6) % 7) + 1, hour: local.getHours(),
      firstResponseMin: perf(r.first_response_min === null ? null : Number(r.first_response_min)),
      resolutionMin: perf(r.resolution_min === null ? null : Number(r.resolution_min)),
      responseSlaMet: perf(r.response_met), resolutionSlaMet: perf(r.resolution_met),
      approval: r.approval, approvalWaitH: r.approval_wait_h === null ? null : Number(r.approval_wait_h),
      groupMode: r.group_mode, groupSize: r.group_size, reopened: r.reopened,
      publicMessages: r.public_messages, internalNotes: r.internal_notes, merged: r.merged, snoozed: r.snoozed, rating: perf(r.rating),
    };
  });
}

const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  // in XML 1.0 unzulässige Steuerzeichen entfernen
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
/** Gültiger XML-Elementname aus einem JSON-Schlüssel. */
const tag = (k: string) => (/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(k) ? k : `v_${k.replace(/[^A-Za-z0-9_.-]/g, '_')}`);

/** JSON → XML: Objekte als Elemente, Listen als <item>, null als leeres Element mit nil="true". */
export function toXml(name: string, v: unknown, indent = '  '): string {
  const t = tag(name);
  if (v === null || v === undefined) return `${indent}<${t} nil="true"/>\n`;
  if (Array.isArray(v)) {
    if (!v.length) return `${indent}<${t}/>\n`;
    return `${indent}<${t}>\n${v.map((x) => toXml('item', x, `${indent}  `)).join('')}${indent}</${t}>\n`;
  }
  if (v instanceof Date) return `${indent}<${t}>${v.toISOString()}</${t}>\n`;
  if (typeof v === 'object') {
    const entries = Object.entries(v as Record<string, unknown>);
    if (!entries.length) return `${indent}<${t}/>\n`;
    return `${indent}<${t}>\n${entries.map(([k, x]) => toXml(k, x, `${indent}  `)).join('')}${indent}</${t}>\n`;
  }
  return `${indent}<${t}>${esc(String(v))}</${t}>\n`;
}

export function buildExportXml(o: { days: number; site: string; generatedAt: Date; stats: Record<string, unknown>; tickets: ExportTicket[] }): string {
  const attrs = (r: ExportTicket, i: number) => {
    const a: [string, unknown][] = [
      ['seq', i + 1], ['site', r.site], ['category', r.category], ['priority', r.priority], ['status', r.status], ['final', r.final],
      ['createdHour', r.createdHour], ['weekday', r.weekday], ['hour', r.hour],
      ['firstResponseMin', r.firstResponseMin], ['resolutionMin', r.resolutionMin],
      ['responseSlaMet', r.responseSlaMet], ['resolutionSlaMet', r.resolutionSlaMet],
      ['approval', r.approval], ['approvalWaitH', r.approvalWaitH], ['groupMode', r.groupMode], ['groupSize', r.groupSize],
      ['reopened', r.reopened], ['publicMessages', r.publicMessages], ['internalNotes', r.internalNotes],
      ['merged', r.merged], ['snoozed', r.snoozed], ['rating', r.rating],
    ];
    return a.filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => `${k}="${esc(String(v))}"`).join(' ');
  };
  const cats = new Map(o.tickets.map((t) => [t.category, t.categoryName]));
  const items = [...new Set(o.tickets.map((t) => t.item).filter((x): x is string => !!x))];
  return `<?xml version="1.0" encoding="UTF-8"?>
<!--
  Servicerequest-Portal – anonymisierter Statistik-Export
  Enthält nur Aggregate und strukturierte Ticketmerkmale. Nicht enthalten: Namen, E-Mail-Adressen,
  Bearbeitende, Freigebende, Titel, Beschreibungen, Formularangaben, Nachrichten und Freitext-Bewertungen.
  Zeitpunkte sind auf volle Stunden gerundet (UTC), "seq" ist eine laufende Nummer ohne Bezug zur Ticketnummer.
  Dauern in Minuten bzw. Stunden ab Erstellung (Kalenderzeit). weekday: 1 = Montag … 7 = Sonntag (Ortszeit), hour: Ortszeit.
  site: Dienststelle. Haben dort im Zeitraum weniger als drei Personen Tickets gelöst, fehlen je nach Auswahl die
  Dienststelle oder Zeiten, SLA und Bewertung, damit keine Rückschlüsse auf einzelne Bearbeitende möglich sind.
  Hinweis: Auch anonymisierte Daten können bei sehr kleinen Gruppen Rückschlüsse erlauben – vor der Weitergabe
  an externe Dienste die Freigabe nach Datenschutzkonzept beachten.
-->
<servicerequestExport version="1" generatedAt="${o.generatedAt.toISOString()}" periodDays="${o.days}" site="${esc(o.site)}" tickets="${o.tickets.length}">
${toXml('statistics', o.stats)}  <categories>
${[...cats].map(([id, n]) => `    <category id="${esc(id)}" name="${esc(n)}"/>`).join('\n')}
  </categories>
  <catalogItems>
${items.map((n, i) => `    <catalogItem ref="${i + 1}" name="${esc(n)}"/>`).join('\n')}
  </catalogItems>
  <tickets>
${o.tickets.map((t, i) => `    <ticket ${attrs(t, i)}${t.item ? ` item="${items.indexOf(t.item) + 1}"` : ''}/>`).join('\n')}
  </tickets>
</servicerequestExport>
`;
}
