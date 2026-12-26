import { useState } from 'react';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthProvider';
import { BarChart, ChartCard, fmtHours, fmtNum, HBarChart, PairedBars, type Rating, ShareList, StatTile, VizSection } from '../components/charts';
import { Icon } from '../components/Icon';
import { ErrorBanner, Segmented, Skeleton, useApi } from '../components/ui';
import { auditLabel } from '../util/auditLabels';
import { PRIORITY_LABEL } from '../util/format';
import { ForecastSection } from './StatisticsForecast';

type Row = { label: string; value: number };
interface Stats {
  scope: 'user' | 'support' | 'admin';
  days: number;
  general: {
    openNow: number | null; resolved: number | null; slaPct: number | null;
    avgResolutionHours: number | null; medianFirstResponseHours: number | null;
    resolvedWeekly: Row[]; resolutionByCategory: (Row & { n: number })[];
    mine: { code: string; label: string; value: number }[];
  };
  support?: {
    openByStatus: { code: string; label: string; value: number }[];
    openByPriority: { code: string; value: number }[];
    flow: { label: string; created: number; resolved: number }[];
    aging: Row[]; categoryVolume: Row[];
    slaByPriority: { code: string; resolved: number; sla_pct: number | null; median_first_response_h: number | null }[];
    unassigned: number; overdue: number; waitingForUser: number;
    feedback?: { n: number; avg: number | null; dist: number[] | null; responseRate: number | null };
  };
  admin?: {
    topItems: Row[];
    outcomes: { code: string; label: string; value: number }[];
    usersWeekly: Row[];
    users: { total: number; active_30d: number; admins: number; uhd: number; users: number };
    deniedFlow: Row[];
    topActions: Row[];
    feedbackComments?: { number: string; rating: number; comment: string; created_at: string }[];
  };
}

// Feste Farbzuordnung je Status (Farbe folgt der Entität, nicht dem Rang)
const STATUS_SLOT: Record<string, string> = {
  new: 'c1', in_progress: 'c2', waiting_for_user: 'c3', waiting_for_approval: 'c4',
  resolved: 'c5', closed: 'c6', rejected: 'c7', withdrawn: 'c8',
};
const PRIO_SLOT: Record<string, string> = { low: 'o1', medium: 'o2', high: 'o3', critical: 'o4' };
const RANGES = [
  { value: '7', label: '7 Tage', span: 'in den letzten 7 Tagen' }, { value: '30', label: '30 Tage', span: 'in den letzten 30 Tagen' },
  { value: '90', label: '90 Tage', span: 'in den letzten 90 Tagen' }, { value: '365', label: '12 Monate', span: 'in den letzten 12 Monaten' },
] as const;

// Zielwerte für die Bewertung in Worten (im Ziel / knapp unter Ziel / unter Ziel)
const SLA_GOAL = 90, SLA_NEAR = 75, STAR_GOAL = 4, STAR_NEAR = 3;
const rate = (v: number, goal: number, near: number): Rating => (v >= goal ? 'good' : v >= near ? 'warning' : 'critical');
const count = (n: number, one: string, many: string) => `${fmtNum(n)} ${n === 1 ? one : many}`;
const sum = (v: number[]) => v.reduce((x, y) => x + y, 0);
const byValue = <T extends { value: number }>(rows: T[]) => [...rows].sort((x, y) => y.value - x.value);
/** Der letzte Abschnitt (heute bzw. diese Woche) ist noch nicht zu Ende. */
const running = (rows: Row[]) => rows.map((r, i) => ({ ...r, partial: i === rows.length - 1 }));
/** Durchschnitt der abgeschlossenen Wochen, ohne die laufende. */
const fullWeeksAvg = (rows: Row[]) => (rows.length > 1 ? sum(rows.slice(0, -1).map((r) => r.value)) / (rows.length - 1) : 0);

const flowSeries = (flow: { created: number; resolved: number }[]) => [
  { name: 'Neu eingegangen', values: flow.map((f) => f.created), color: 'c1' }, { name: 'Gelöst', values: flow.map((f) => f.resolved), color: 'c2' }];
/**
 * Lange Zeiträume in gleich große Abschnitte summieren (von heute rückwärts), sonst sind die Säulen nicht mehr lesbar:
 * 90 Tage je 7 Tage, 12 Monate je 4 Wochen. Ein angefangener erster Abschnitt unter halber Länge entfällt,
 * er sähe wie ein Einbruch aus. Die Tabelle zeigt weiterhin jeden Tag bzw. jede Woche.
 */
export function flowBuckets(flow: { label: string; created: number; resolved: number }[], size: number) {
  const out: typeof flow = [];
  for (let end = flow.length; end > 0; end -= size) {
    const part = flow.slice(Math.max(0, end - size), end);
    if (part.length * 2 < size) break;
    out.unshift({ label: part[0]!.label, created: sum(part.map((f) => f.created)), resolved: sum(part.map((f) => f.resolved)) });
  }
  return out;
}
const FLOW = {
  7: { size: 1, unit: '7 Tage · Tickets pro Tag' }, 30: { size: 1, unit: '30 Tage · Tickets pro Tag' },
  90: { size: 7, unit: '90 Tage · Tickets je 7 Tage, Datum = erster Tag' }, 365: { size: 4, unit: '12 Monate · Tickets je 4 Wochen, Datum = erster Tag' },
};
function flowNote(flow: { created: number; resolved: number }[]) {
  const diff = sum(flow.map((f) => f.created)) - sum(flow.map((f) => f.resolved));
  if (diff === 0) return 'Es wurden genauso viele Tickets gelöst, wie neu eingegangen sind.';
  return diff > 0 ? <>Es kamen <strong>{count(diff, 'Ticket', 'Tickets')} mehr herein</strong>, als gelöst wurden.</>
    : <>Es wurden <strong>{count(-diff, 'Ticket', 'Tickets')} mehr gelöst</strong>, als neu eingegangen sind.</>;
}

const tbl = (rows: Row[], col: string, fmt: (v: number) => string = fmtNum) => ({ columns: [col, 'Wert'], rows: rows.map((r) => [r.label, fmt(r.value)]) });

/** Anonymisierter XML-Export (UHD/Admin), z. B. zur Auswertung in KI-Werkzeugen. */
function ExportButton({ days }: { days: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  return (
    <span className="stack gap-xs">
      <button className="btn tonal" disabled={busy} title="Kennzahlen und anonymisierte Ticketmerkmale des gewählten Zeitraums – ohne Namen, Texte oder Bearbeitende"
        onClick={async () => {
          setBusy(true); setError(null);
          try { await api.download('/api/stats/export.xml', { days }, `servicerequest-statistik-${days}d.xml`); } catch (e) { setError(e); } finally { setBusy(false); }
        }}>
        <Icon name="download" /> {busy ? 'Exportiere …' : 'XML-Export (anonymisiert)'}
      </button>
      <ErrorBanner error={error} />
    </span>
  );
}

export default function Statistics() {
  const { hasRole } = useAuth();
  const [days, setDays] = useState<'7' | '30' | '90' | '365'>('30');
  const { data, error, loading } = useApi(() => api.get<Stats>('/api/stats', { days }), [days]);
  const g = data?.general, s = data?.support, a = data?.admin;
  const { label: rangeLabel, span } = RANGES.find((r) => r.value === days)!;
  const slowest = byValue(g?.resolutionByCategory ?? []);
  const old = sum((s?.aging ?? []).slice(3).map((r) => r.value)); // Gruppen 7–14 und > 14 Tage
  const flow = flowBuckets(s?.flow ?? [], FLOW[days].size);
  const ofOpen = (n: number) => (g?.openNow ? n / g.openNow : 0);
  const ofUsers = (n: number) => (a?.users.total ? n / a.users.total : 0);
  const newUsers = sum((a?.usersWeekly ?? []).map((r) => r.value)), denied = sum((a?.deniedFlow ?? []).map((r) => r.value));

  return (
    <div className="viz-page">
      <div className="page-head compact">
        <div>
          <h1 className="headline-l">Statistik</h1>
          <p className="muted body-m">
            {hasRole('admin') ? 'Alle Kennzahlen: Service, Support-Betrieb, Katalog, Benutzer und Sicherheit.'
              : hasRole('first-level') ? 'Service- und Support-Kennzahlen für den UHD.'
                : 'Allgemeine Service-Kennzahlen und Ihre eigenen Anfragen.'}
          </p>
        </div>
        <div className="row wrap">
          <Segmented label="Zeitraum" value={days} onChange={setDays} options={RANGES.map((r) => ({ value: r.value, label: r.label }))} />
          {hasRole('first-level', 'admin') ? (
            <a className="btn outlined" href="/grafana/" target="_blank" rel="noopener"
              title="Dashboards in Grafana (Anmeldung mit Ihrem Portal-Konto, nur anonymisierte Kennzahlen)">
              <Icon name="trending" /> In Grafana öffnen
            </a>
          ) : null}
          {hasRole('first-level', 'admin') ? <ExportButton days={days} /> : null}
        </div>
      </div>
      <p className="viz-privacy body-s muted"><Icon name="lock" size={16} /> Alle Werte sind zusammengefasst – keine Auswertung einzelner Bearbeitender (Datenschutzkonzept).</p>
      <ErrorBanner error={error} />

      {loading && !data ? (
        <div className="viz-grid n2">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} height={280} radius={28} />)}</div>
      ) : g ? (
        <>
          <VizSection icon="chart" title="Service-Überblick" desc={`Wie schnell und zuverlässig Anfragen erledigt werden – ${span}`} />
          <div className="viz-stats">
            <StatTile icon="check" label="Gelöst" value={fmtNum(g.resolved)} hint={`Tickets ${span}`} trend={g.resolvedWeekly.slice(0, -1).map((r) => r.value)} />
            <StatTile icon="target" label="SLA-Erfüllung" value={g.slaPct === null ? '–' : `${fmtNum(g.slaPct)} %`} hint="der gelösten Tickets waren vor Ablauf der Frist fertig"
              goal={g.slaPct === null ? undefined : { status: rate(g.slaPct, SLA_GOAL, SLA_NEAR), value: g.slaPct, target: SLA_GOAL, max: 100, targetLabel: `ab ${SLA_GOAL}\u00a0%` }} />
            <StatTile icon="stopwatch" tone="c6" label="Ø Lösungszeit" value={fmtHours(g.avgResolutionHours)} hint="vom Absenden bis zur Lösung, Nächte und Wochenenden zählen mit" />
            <StatTile icon="message_question" tone="c6" label="Erste Antwort (Median)" value={fmtHours(g.medianFirstResponseHours)} hint="die Hälfte der Anfragen wurde schneller beantwortet, die andere langsamer" />
            <StatTile icon="ticket" label="Offene Tickets" value={fmtNum(g.openNow)} hint="im Moment noch nicht gelöst" />
          </div>
          <div className="viz-grid n3 taper">
            <ChartCard icon="chart" title="Gelöste Tickets pro Woche" subtitle="letzte 12 Wochen, Datum = Wochenbeginn" table={tbl(g.resolvedWeekly, 'Woche ab')}
              note="Die letzte Säule ist heller, weil die Woche noch läuft.">
              <BarChart data={running(g.resolvedWeekly)} label="Gelöste Tickets pro Woche"
                average={sum(g.resolvedWeekly.map((r) => r.value)) ? { value: fullWeeksAvg(g.resolvedWeekly), label: 'Durchschnitt der vollen Wochen' } : undefined} />
            </ChartCard>
            <ChartCard icon="stopwatch" tone="c6" title="Ø Lösungszeit nach Kategorie" subtitle={`${rangeLabel} · nur Kategorien ab 3 Tickets`}
              note={slowest.length > 1 ? <>Am längsten dauert <strong>{slowest[0]!.label}</strong>, am schnellsten geht <strong>{slowest[slowest.length - 1]!.label}</strong>.</> : undefined}
              table={{ columns: ['Kategorie', 'Ø Lösungszeit', 'Tickets'], rows: slowest.map((r) => [r.label, fmtHours(r.value), r.n]) }}>
              {slowest.length ? (
                <HBarChart data={slowest.map((r) => ({ label: r.label, value: r.value, hint: `${r.n} Tickets` }))} format={fmtHours} color="c6" label="Ø Lösungszeit nach Kategorie"
                  mark={g.avgResolutionHours !== null ? { value: g.avgResolutionHours, label: 'Durchschnitt aller Tickets' } : undefined} />
              ) : <p className="muted body-m">Zu wenige Daten im Zeitraum.</p>}
            </ChartCard>
            <ChartCard icon="ticket" title="Meine Anfragen nach Status" subtitle="alle eigenen Tickets seit Beginn" table={{ columns: ['Status', 'Anzahl'], rows: g.mine.map((m) => [m.label, m.value]) }}>
              <ShareList label="Meine Anfragen" empty="Sie haben noch keine Anfragen gestellt."
                parts={g.mine.filter((m) => m.value > 0).map((m) => ({ label: m.label, value: m.value, color: STATUS_SLOT[m.code] ?? 'c1' }))} />
            </ChartCard>
          </div>

          {s ? (
            <>
              <VizSection icon="support" tone="c2" title="Support-Betrieb" desc="Was gerade offen ist, was hereinkommt und wie zufrieden die Anfragenden sind" />
              <div className="viz-stats">
                <StatTile icon="user_off" label="Nicht zugewiesen" value={fmtNum(s.unassigned)} share={ofOpen(s.unassigned)} hint="offene Tickets, die noch niemand übernommen hat" />
                <StatTile icon="alarm" label="SLA überschritten" value={fmtNum(s.overdue)} share={ofOpen(s.overdue)} hint="ungelöste Tickets, deren Lösungsfrist abgelaufen ist" />
                <StatTile icon="hourglass" label="Warten auf Rückmeldung" value={fmtNum(s.waitingForUser)} share={ofOpen(s.waitingForUser)} hint="Rückfrage gestellt, die anfragende Person ist am Zug" />
                <StatTile icon="star" label="Zufriedenheit" value={s.feedback?.avg != null ? `${fmtNum(s.feedback.avg)} von 5` : '–'}
                  hint={s.feedback?.avg != null ? `${s.feedback.n} Bewertungen${s.feedback.responseRate != null ? ` · ${s.feedback.responseRate} % haben bewertet` : ''}` : `noch zu wenige Bewertungen (${s.feedback?.n ?? 0})`}
                  goal={s.feedback?.avg == null ? undefined : { status: rate(s.feedback.avg, STAR_GOAL, STAR_NEAR), value: s.feedback.avg, target: STAR_GOAL, max: 5, targetLabel: `ab ${STAR_GOAL} Sternen` }} />
              </div>
              <div className={`viz-grid ${s.feedback?.dist ? 'lead' : ''}`}>
                <ChartCard icon="chart_line" title="Eingang und Erledigung" subtitle={FLOW[days].unit} note={flowNote(flow)}
                  table={{ columns: ['Zeitraum', 'Neu', 'Gelöst'], rows: s.flow.map((f) => [f.label, f.created, f.resolved]) }}>
                  <PairedBars label="Eingang und Erledigung" labels={flow.map((f) => f.label)} series={flowSeries(flow)} />
                </ChartCard>
                {s.feedback?.dist ? (
                  <ChartCard icon="star" tone="star" title="Zufriedenheit" subtitle={`${rangeLabel} · Sterne nach Abschluss, 5 ist am besten`}
                    note={<><strong>{sum(s.feedback.dist.slice(3))} von {s.feedback.n}</strong> Bewertungen haben 4 oder 5 Sterne.</>}
                    table={{ columns: ['Sterne', 'Anzahl'], rows: s.feedback.dist.map((v, i) => [`${i + 1} ★`, v]) }}>
                    <HBarChart data={s.feedback.dist.map((v, i) => ({ label: `${i + 1} ★`, value: v })).reverse()} color="star" label="Verteilung der Bewertungen" />
                  </ChartCard>
                ) : null}
              </div>
              <div className="viz-grid n3">
                <ChartCard icon="list_check" title="Offene Tickets nach Status" subtitle="im Moment" table={{ columns: ['Status', 'Anzahl'], rows: s.openByStatus.map((m) => [m.label, m.value]) }}>
                  <ShareList label="Offene Tickets nach Status" empty="Keine offenen Tickets." parts={s.openByStatus.map((m) => ({ label: m.label, value: m.value, color: STATUS_SLOT[m.code] ?? 'c1' }))} />
                </ChartCard>
                <ChartCard icon="flame" title="Offene Tickets nach Priorität" subtitle="im Moment" table={{ columns: ['Priorität', 'Anzahl'], rows: s.openByPriority.map((p) => [PRIORITY_LABEL[p.code] ?? p.code, p.value]) }}>
                  <ShareList label="Offene Tickets nach Priorität" empty="Keine offenen Tickets." parts={s.openByPriority.map((p) => ({ label: PRIORITY_LABEL[p.code] ?? p.code, value: p.value, color: PRIO_SLOT[p.code] ?? 'o2' }))} />
                </ChartCard>
                <ChartCard icon="hourglass" title="Alter offener Tickets" subtitle="Zeit seit dem Absenden, im Moment" table={tbl(s.aging, 'Alter')}
                  note={old === 0 ? 'Kein offenes Ticket ist älter als 7 Tage.' : <><strong>{count(old, 'offenes Ticket ist', 'offene Tickets sind')}</strong> älter als 7 Tage.</>}>
                  <HBarChart data={s.aging} label="Alter offener Tickets" />
                </ChartCard>
              </div>
              <div className="viz-grid n2">
                <ChartCard icon="category" title="Neue Tickets nach Kategorie" subtitle={rangeLabel} table={tbl(byValue(s.categoryVolume), 'Kategorie')}>
                  <HBarChart data={byValue(s.categoryVolume)} label="Neue Tickets nach Kategorie" />
                </ChartCard>
                <ChartCard icon="target" title="SLA-Erfüllung nach Priorität" subtitle={`Tickets, die ${span} gelöst wurden`}
                  note="Dieselben Tickets wie bei der SLA-Erfüllung oben. Der Balken zeigt, wie viel Prozent rechtzeitig vor Ablauf der Frist gelöst wurden."
                  table={{ columns: ['Priorität', 'SLA-Erfüllung', 'Gelöst', 'Erste Antwort (Median)'], rows: s.slaByPriority.map((p) => [PRIORITY_LABEL[p.code] ?? p.code, p.sla_pct === null ? '–' : `${fmtNum(p.sla_pct)} %`, p.resolved, fmtHours(p.median_first_response_h)]) }}>
                  <HBarChart label="SLA-Erfüllung nach Priorität" format={(v) => `${fmtNum(v)} %`} max={100} mark={{ value: SLA_GOAL, label: 'Ziel' }} empty="–"
                    data={s.slaByPriority.map((p) => ({ label: PRIORITY_LABEL[p.code] ?? p.code, value: p.sla_pct,
                      hint: `${p.resolved ? `${p.resolved} gelöst` : 'noch keins gelöst'}${p.median_first_response_h === null ? '' : ` · erste Antwort nach ${fmtHours(p.median_first_response_h)}`}` }))} />
                </ChartCard>
              </div>
              <ForecastSection />
            </>
          ) : null}

          {a ? (
            <>
              <VizSection icon="settings" tone="c6" title="Administration" desc="Katalognutzung, Benutzer und Sicherheit" />
              <div className="viz-stats">
                <StatTile icon="group" tone="c2" label="Benutzer gesamt" value={fmtNum(a.users.total)} hint="haben sich mindestens einmal angemeldet" />
                <StatTile icon="activity" tone="c2" label="Aktiv" share={ofUsers(a.users.active_30d)} value={fmtNum(a.users.active_30d)} hint="in den letzten 30 Tagen im Portal gewesen" />
                <StatTile icon="support" tone="c2" label="UHD" share={ofUsers(a.users.uhd)} value={fmtNum(a.users.uhd)} hint="Konten, die Tickets bearbeiten" />
                <StatTile icon="admin" tone="c2" label="Administratoren" share={ofUsers(a.users.admins)} value={fmtNum(a.users.admins)} hint="Konten mit vollem Zugriff" />
              </div>
              <div className="viz-grid n3">
                <ChartCard icon="trophy" title="Top 10 Katalogeinträge" subtitle={`${rangeLabel} · neue Tickets je Antrag`} table={tbl(a.topItems, 'Katalogeintrag')}>
                  {a.topItems.length ? <HBarChart data={a.topItems} label="Top 10 Katalogeinträge" /> : <p className="muted body-m">Keine Tickets im Zeitraum.</p>}
                </ChartCard>
                <ChartCard icon="history" tone="c4" title="Häufigste Audit-Aktionen" subtitle={`${rangeLabel} · was im Portal am häufigsten protokolliert wurde`}
                  table={{ columns: ['Aktion', 'Technischer Name', 'Wert'], rows: a.topActions.map((r) => [auditLabel(r.label), r.label, r.value]) }}>
                  <HBarChart data={a.topActions.map((r) => ({ label: auditLabel(r.label), value: r.value, title: r.label }))} color="c4" label="Häufigste Audit-Aktionen" />
                </ChartCard>
                <div className="viz-col">
                  <ChartCard icon="chart_pie" title="Abschlüsse nach Ergebnis" subtitle={rangeLabel} table={{ columns: ['Ergebnis', 'Anzahl'], rows: a.outcomes.map((o) => [o.label, o.value]) }}>
                    <ShareList label="Abschlüsse" parts={a.outcomes.map((o) => ({ label: o.label, value: o.value, color: STATUS_SLOT[o.code] ?? 'c6' }))} />
                  </ChartCard>
                  <ChartCard icon="users_group" title="Rollenverteilung" subtitle="alle Benutzer" table={{ columns: ['Rolle', 'Anzahl'], rows: [['Mitarbeitende', a.users.users], ['UHD', a.users.uhd], ['Administration', a.users.admins]] }}>
                    <ShareList label="Rollenverteilung" unit="Konten" parts={[
                      { label: 'Mitarbeitende', value: a.users.users, color: 'c1' },
                      { label: 'UHD', value: a.users.uhd, color: 'c2' },
                      { label: 'Administration', value: a.users.admins, color: 'c3' }]} />
                  </ChartCard>
                </div>
              </div>
              <div className="viz-grid n2">
                <ChartCard icon="user_check" tone="c2" title="Neue Benutzer pro Woche" subtitle="erste Anmeldung im Portal · letzte 12 Wochen, Datum = Wochenbeginn" table={tbl(a.usersWeekly, 'Woche ab')}
                  note={<><strong>{count(newUsers, 'Person hat', 'Personen haben')}</strong> sich in den letzten 12 Wochen zum ersten Mal angemeldet.</>}>
                  <BarChart data={running(a.usersWeekly)} color="c2" label="Neue Benutzer pro Woche" height={200} />
                </ChartCard>
                <ChartCard icon="shield_x" tone="c7" title="Verweigerte Zugriffe" subtitle={`${rangeLabel} · ${Number(days) <= 90 ? 'pro Tag' : 'pro Woche'}, laut Audit-Log`} table={tbl(a.deniedFlow, 'Zeitraum')}
                  note={denied === 0 ? 'Kein Zugriff wurde abgewiesen.' : <><strong>{count(denied, 'Zugriff wurde', 'Zugriffe wurden')}</strong> abgewiesen, weil die Berechtigung fehlte. Einzelne sind normal, Häufungen bitte im Audit-Log prüfen.</>}>
                  <BarChart data={a.deniedFlow} color="c7" label="Verweigerte Zugriffe" height={200} />
                </ChartCard>
              </div>
              {a.feedbackComments?.length ? (
                <div className="viz-grid">
                  <ChartCard icon="chat" tone="star" title="Kommentare zur Zufriedenheit" subtitle={`${rangeLabel} · neueste 10`}
                    table={{ columns: ['Ticket', 'Sterne', 'Kommentar'], rows: a.feedbackComments.map((c) => [c.number, c.rating, c.comment]) }}>
                    <ul className="viz-comments">
                      {a.feedbackComments.map((c) => (
                        <li key={c.number}>
                          <span className="viz-stars" role="img" aria-label={`${c.rating} von 5 Sternen`}>{'★'.repeat(c.rating)}<span>{'★'.repeat(5 - c.rating)}</span></span>
                          <span>„{c.comment}“ <span className="mono muted body-s">{c.number}</span></span>
                        </li>
                      ))}
                    </ul>
                  </ChartCard>
                </div>
              ) : null}
            </>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
