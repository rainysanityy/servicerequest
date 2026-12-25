/**
 * Auswahl der Dienststelle für Statistik, Prognose und Export. Wer welche Dienststelle sehen darf, entscheidet
 * allein siteAccess.ts:
 *
 *  - siteIds() = null (Sicht auf alles): alle Dienststellen zusammen, eine einzelne oder „Ohne Dienststelle“.
 *  - sonst UHD und Administration nur die eigenen Dienststellen, zusammen oder einzeln.
 *  - Mitarbeitende: allgemeine Kennzahlen der eigenen, fest gewählten Dienststelle.
 * Gesamtzahlen über fremde Dienststellen gibt es nur mit Sicht auf alles, auch nicht als Summe.
 * Tickets ohne Dienststelle (aus der Zeit vor der Trennung) sind eine eigene Auswahl und zählen bei keiner
 * Dienststelle mit, sonst wären sie mehrfach enthalten.
 */
import type pg from 'pg';
import type { AuthUser } from './auth.js';
import { allows, homeSite, levelOf, scopeOf, siteIds } from './siteAccess.js';
import { sitesOn } from './siteSwitch.js';
import { forbidden } from './util.js';

/** Schlüssel für Tickets ohne Dienststelle, siehe stats_site_key() in Migration 025 */
export const NO_SITE = '00000000-0000-0000-0000-000000000000';

export interface StatsSel {
  /** 'all', 'none' oder die ID der Dienststelle */
  site: string;
  /** Name der Auswahl; null = Dienststelle noch nicht gewählt bzw. zugeordnet, es gibt nichts zu zeigen */
  name: string | null;
  options: { id: string; name: string }[];
  /** Darf die Person Support-Kennzahlen sehen? */
  support: boolean;
  /** Abfrageparameter für selSql(): null = alle */
  ids: string[] | null;
}

export async function statsSelection(pool: pg.Pool, user: AuthUser, want: string, need: 'read' | 'write' = 'read'): Promise<StatsSel> {
  const access = await scopeOf(pool, user);
  const support = access.support && allows(levelOf(access, 'stats'), need);
  // Ohne Dienststellen: alles zusammen, wie bei einer einzigen; beschränkte UHD-Konten sehen weiter nur ihre Tickets
  const allowed = !sitesOn() && !access.support ? null : support ? siteIds(access, 'stats', need) : access.support ? siteIds(access) : [(await homeSite(pool, user.sub))?.id].filter((id) => id !== undefined);
  if (!sitesOn()) {
    if (want !== 'all') throw forbidden();
    return { site: 'all', name: 'Alle Tickets', options: [], support, ids: allowed };
  }
  const own = (await pool.query<{ id: string; name: string }>(
    'SELECT id, name FROM sites WHERE $1::uuid[] IS NULL OR id = ANY($1) ORDER BY sort_order, lower(name)', [allowed])).rows;
  const legacy = !allowed && !!(await pool.query('SELECT 1 FROM tickets WHERE site_id IS NULL LIMIT 1')).rowCount;
  const options = [
    ...(!allowed || own.length > 1 ? [{ id: 'all', name: allowed ? 'Alle meine Dienststellen' : 'Alle Dienststellen' }] : []),
    ...own,
    ...(legacy ? [{ id: 'none', name: 'Ohne Dienststelle' }] : []),
  ];
  const chosen = want === 'all' ? options[0] : options.find((o) => o.id === want);
  if (!chosen) {
    if (want !== 'all') throw forbidden();
    return { site: 'all', name: null, options, support, ids: [] };
  }
  const ids = chosen.id === 'none' ? [NO_SITE] : chosen.id !== 'all' ? [chosen.id] : allowed;
  return { site: chosen.id, name: chosen.name, options, support, ids };
}

/** SQL-Bedingung zu StatsSel.ids: param ist die Platzhalternummer, alias das Kürzel der Tabelle tickets. */
export const selSql = (param: number, alias = 't') =>
  `($${param}::uuid[] IS NULL OR coalesce(${alias}.site_id, '${NO_SITE}'::uuid) = ANY($${param}::uuid[]))`;

/**
 * Leistungswerte zeigen? Nur wenn an der Auswahl genug verschiedene Personen beteiligt waren (Migration 025),
 * damit die Zahlen keine Rückschlüsse auf einzelne Bearbeitende erlauben.
 */
export async function performanceVisible(pool: pg.Pool, ids: string[] | null, days: number): Promise<boolean> {
  if (!ids) return true;
  return (await pool.query<{ ok: boolean }>('SELECT stats_sites_visible($1::uuid[], now() - make_interval(days => $2)) AS ok', [ids, days])).rows[0]!.ok;
}
