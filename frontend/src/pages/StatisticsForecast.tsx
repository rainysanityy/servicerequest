import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { BarChart, ChartCard, fmtNum, Heatmap, HBarChart, StatTile, type BarDatum, VizSection } from '../components/charts';
import { Icon } from '../components/Icon';
import { ErrorBanner, Skeleton, useApi } from '../components/ui';
import { PRIORITY_LABEL } from '../util/format';

interface Forecast {
  generatedAt: string; historyDays: number; enough: boolean; todaySoFar: number;
  history: { date: string; actual: number | null }[];
  daily: { date: string; expected: number; lo: number; hi: number; closed: boolean }[];
  backtest: { days: number; mae: number; meanActual: number } | null;
  week: number;
  categories: { label: string; value: number; last8w: number }[];
  heatmap: { weeks: number; cells: number[][] };
  peaks: { weekday: number; hour: number; perHour: number }[];
  atRisk: { id: string; number: string; title: string; risk: number; phase: 'response' | 'resolution'; dueAt: string; priority: string; n: number; basisLabel: string }[];
}

const WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const WD_LONG = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const dayLabel = (iso: string) => {
  const d = new Date(`${iso}T12:00:00`);
  return `${WD[(d.getDay() + 6) % 7]} ${d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}`;
};
const hh = (h: number) => `${String(h).padStart(2, '0')}`;

/** Prognosen für UHD/Admin (Statistikseite). */
export function ForecastSection() {
  const { data: f, error, loading } = useApi(() => api.get<Forecast>('/api/forecast'), []);

  if (loading && !f) return <><VizSection icon="trending" tone="c4" title="Prognosen" /><Skeleton height={280} radius={28} /></>;
  if (error || !f) return <><VizSection icon="trending" tone="c4" title="Prognosen" /><ErrorBanner error={error} /></>;

  // Stundenbereich: mindestens 7–18 Uhr, erweitert um Stunden mit Eingang
  const active = f.heatmap.cells.flatMap((r) => r.map((v, h) => (v > 0 ? h : -1))).filter((h) => h >= 0);
  const hFrom = Math.min(7, ...active), hTo = Math.max(18, ...active);
  const hours = Array.from({ length: hTo - hFrom + 1 }, (_, i) => hFrom + i);
  const cells = f.heatmap.cells.map((r) => hours.map((h) => r[h] ?? 0));
  const today = f.daily[0];
  const bars: BarDatum[] = [
    ...f.history.filter((h) => h.actual !== null).slice(-14).map((h) => ({ label: dayLabel(h.date), value: h.actual ?? 0 })),
    ...f.daily.map((d) => ({ label: dayLabel(d.date), value: d.expected, lo: d.lo, hi: d.hi, forecast: true, note: d.closed ? 'Feier-/Schließtag' : undefined })),
  ];

  return (
    <>
      <VizSection icon="trending" tone="c4" title="Prognosen"
        desc={`Schätzung aus früheren Wochen und erledigten Vergleichstickets – zur Orientierung, keine Zusage · Stand ${new Date(f.generatedAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr`} />
      {!f.enough ? (
        <div className="banner tone-info"><Icon name="info" />
          <div>Für Aufkommens-Prognosen sind noch zu wenige Daten vorhanden ({f.historyDays} {f.historyDays === 1 ? 'Tag' : 'Tage'} Historie). Sie erscheinen ab 14 Tagen und 10 Tickets und werden mit jeder Woche genauer.
            Risiko-Hinweise und Dauer-Erfahrungswerte erscheinen, sobald je Vergleichsgruppe mindestens 8 erledigte Tickets vorliegen.</div>
        </div>
      ) : (
        <div className="viz-stats">
          <StatTile icon="calendar_stats" label="Erwartet heute" value={today ? `${fmtNum(today.expected)}` : '–'} 
            hint={today ? `neue Tickets, ${today.closed ? 'Feier-/Schließtag' : `wahrscheinlich ${today.lo} bis ${today.hi}`} · bisher ${f.todaySoFar} eingegangen` : undefined} />
          <StatTile icon="calendar" label="Erwartet nächste 7 Tage" value={fmtNum(f.week)} hint="neue Tickets insgesamt" trend={f.daily.slice(0, 7).map((d) => d.expected)} />
          <StatTile icon="target" label="Genauigkeit der Prognose" value={f.backtest ? `± ${fmtNum(f.backtest.mae)}` : '–'}
            hint={f.backtest ? `Tickets pro Tag Abweichung in den letzten ${f.backtest.days} Tagen; eingegangen sind im Schnitt ${fmtNum(f.backtest.meanActual)} pro Tag` : 'noch kein Rückblick möglich'} />
          <StatTile icon="alarm" tone="c7" label="Frist gefährdet" value={fmtNum(f.atRisk.length)} hint="offene Tickets, die ihre Frist eher verpassen als einhalten" />
        </div>
      )}
      {f.enough ? (
        <div className={`viz-grid ${f.categories.length ? 'lead' : ''}`}>
          <ChartCard icon="chart" title="Ticketaufkommen: Ist und Prognose" subtitle="neue Tickets pro Tag · letzte 14 und nächste 14 Tage"
            note="Helle Säulen sind geschätzt. Der senkrechte Strich zeigt die Spanne, in der 8 von 10 Tagen liegen dürften."
            table={{ columns: ['Tag', 'Tickets', 'Spanne'], rows: bars.map((b) => [b.label + (b.forecast ? ' (Prognose)' : ''), fmtNum(b.value), b.forecast ? `${b.lo ?? 0}–${b.hi ?? 0}` : '']) }}>
            <BarChart data={bars} label="Ticketaufkommen Ist und Prognose" height={280} />
          </ChartCard>
          {f.categories.length ? (
            <ChartCard icon="category" title="Erwartet nach Kategorie" subtitle="neue Tickets, nächste 7 Tage"
              note="Aufgeteilt nach dem Anteil jeder Kategorie in den letzten 8 Wochen."
              table={{ columns: ['Kategorie', 'Erwartet', 'Letzte 8 Wochen'], rows: f.categories.map((c) => [c.label, fmtNum(c.value), c.last8w]) }}>
              <HBarChart data={f.categories.map((c) => ({ label: c.label, value: c.value, title: `${c.last8w} in den letzten 8 Wochen` }))} label="Erwartete Tickets nach Kategorie" />
            </ChartCard>
          ) : null}
        </div>
      ) : null}
      <div className="viz-grid n2">
        <ChartCard icon="alarm" tone="c7" title="Gefährdete Fristen" subtitle="offene Tickets, die ihre Frist nach bisheriger Erfahrung verpassen könnten"
          note={f.atRisk.length ? 'Die Prozentzahl ist die geschätzte Wahrscheinlichkeit, dass die Frist verpasst wird.' : undefined}
          table={{ columns: ['Ticket', 'Risiko', 'Frist', 'Fällig'], rows: f.atRisk.map((r) => [`${r.number} ${r.title}`, `${Math.round(r.risk * 100)} %`, r.phase === 'response' ? 'Reaktion' : 'Lösung', new Date(r.dueAt).toLocaleString('de-DE')]) }}>
          {f.atRisk.length ? (
            <ul className="forecast-risk">
              {f.atRisk.map((r) => (
                <li key={r.id} title={`Grundlage: ${r.n} erledigte Tickets (${r.basisLabel})`}>
                  <span className="sla-chip sla-risk">{Math.round(r.risk * 100)} %</span>
                  <div>
                    <Link to={`/support/tickets/${r.id}`}>{r.title}</Link>
                    <p className="body-s muted"><span className="mono">{r.number}</span> · {PRIORITY_LABEL[r.priority] ?? r.priority} · {r.phase === 'response' ? 'erste Antwort' : 'Lösung'} fällig {new Date(r.dueAt).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}</p>
                  </div>
                </li>
              ))}
            </ul>
          ) : <p className="muted body-m">Derzeit keine offenen Tickets mit erhöhtem Risiko.</p>}
        </ChartCard>
        <ChartCard icon="flame" title="Spitzenzeiten" subtitle={`durchschnittlich neue Tickets je Stunde · letzte ${fmtNum(f.heatmap.weeks)} Wochen`}
          note={f.peaks.length ? <>Am meisten los ist <strong>{WD_LONG[f.peaks[0]!.weekday - 1]} von {f.peaks[0]!.hour} bis {f.peaks[0]!.hour + 2} Uhr</strong>{f.peaks.length > 1 ? <>, danach {f.peaks.slice(1).map((p) => `${WD_LONG[p.weekday - 1]} ${p.hour}–${p.hour + 2} Uhr`).join(' und ')}</> : null}.</> : undefined}
          table={{ columns: ['Wochentag', ...hours.map((h) => `${hh(h)} Uhr`)], rows: cells.map((r, i) => [WD_LONG[i]!, ...r.map((v) => fmtNum(v))]) }}>
          <Heatmap rows={WD} cols={hours.map((h) => hh(h))} cells={cells} label="Eingang je Wochentag und Stunde"
            cellLabel={(r, c, v) => `${WD_LONG[r]} ${hh(hours[c]!)}–${hh(hours[c]! + 1)} Uhr: Ø ${fmtNum(v)} Tickets`} />
        </ChartCard>
      </div>
    </>
  );
}
