import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { BarChart, ChartCard, fmtNum, Heatmap, HBarChart, StatTile, type BarDatum } from '../components/charts';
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
const CAP_KEY = 'srp.forecast.capacity';
const dayLabel = (iso: string) => {
  const d = new Date(`${iso}T12:00:00`);
  return `${WD[(d.getDay() + 6) % 7]} ${d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}`;
};
const hh = (h: number) => `${String(h).padStart(2, '0')}`;

/** Prognosen für UHD/Admin (Statistikseite). */
export function ForecastSection() {
  const { data: f, error, loading } = useApi(() => api.get<Forecast>('/api/forecast'), []);
  const [cap, setCap] = useState<number>(() => {
    try { const v = Number(localStorage.getItem(CAP_KEY)); return v > 0 && v <= 30 ? v : 3; } catch { return 3; }
  });
  const setCapacity = (v: number) => {
    const c = Math.max(0.5, Math.min(30, v || 3));
    setCap(c);
    try { localStorage.setItem(CAP_KEY, String(c)); } catch { /* nur für diese Sitzung */ }
  };

  if (loading && !f) return <><h2 className="headline-s section-h">Prognosen</h2><Skeleton height={280} radius={28} /></>;
  if (error || !f) return <><h2 className="headline-s section-h">Prognosen</h2><ErrorBanner error={error} /></>;

  // Stundenbereich: mindestens 7–18 Uhr, erweitert um Stunden mit Eingang
  const active = f.heatmap.cells.flatMap((r) => r.map((v, h) => (v > 0 ? h : -1))).filter((h) => h >= 0);
  const hFrom = Math.min(7, ...active), hTo = Math.max(18, ...active);
  const hours = Array.from({ length: hTo - hFrom + 1 }, (_, i) => hFrom + i);
  const cells = f.heatmap.cells.map((r) => hours.map((h) => r[h] ?? 0));
  const staffing = f.heatmap.cells.map((r, wd) => {
    const total = r.reduce((a, b) => a + b, 0);
    const peakH = r.indexOf(Math.max(...r));
    const peak = r[peakH] ?? 0;
    return { wd, total, peakH, peak, staff: peak > 0 ? Math.ceil(peak / cap) : 0 };
  });
  const today = f.daily[0];
  const bars: BarDatum[] = [
    ...f.history.filter((h) => h.actual !== null).slice(-14).map((h) => ({ label: dayLabel(h.date), value: h.actual ?? 0 })),
    ...f.daily.map((d) => ({ label: dayLabel(d.date), value: d.expected, lo: d.lo, hi: d.hi, forecast: true, note: d.closed ? 'Feier-/Schließtag' : undefined })),
  ];

  return (
    <>
      <h2 className="headline-s section-h">Prognosen</h2>
      <div className="banner tone-neutral viz-note"><Icon name="trending" />
        Schätzungen aus den eigenen Tickets (Wochentagsmuster, Trend, erledigte Vergleichstickets) – Orientierung für die Planung, keine Zusage.
        Stand {new Date(f.generatedAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr.
      </div>
      {!f.enough ? (
        <div className="banner tone-info"><Icon name="info" />
          <div>Für Aufkommens-Prognosen sind noch zu wenige Daten vorhanden ({f.historyDays} {f.historyDays === 1 ? 'Tag' : 'Tage'} Historie). Sie erscheinen ab 14 Tagen und 10 Tickets und werden mit jeder Woche genauer.
            Risiko-Hinweise und Dauer-Erfahrungswerte erscheinen, sobald je Vergleichsgruppe mindestens 8 erledigte Tickets vorliegen.</div>
        </div>
      ) : (
        <div className="viz-stats">
          <StatTile label="Erwartet heute" value={today ? `${fmtNum(today.expected)}` : '–'} hint={today ? `Spanne ${today.lo}–${today.hi} · bisher ${f.todaySoFar}` : undefined} />
          <StatTile label="Erwartet nächste 7 Tage" value={fmtNum(f.week)} hint="neue Tickets" />
          <StatTile label="Treffergenauigkeit" value={f.backtest ? `± ${fmtNum(f.backtest.mae)}` : '–'}
            hint={f.backtest ? `Tickets/Tag Abweichung in den letzten ${f.backtest.days} Tagen (Ø ${fmtNum(f.backtest.meanActual)}/Tag)` : 'noch kein Rückblick möglich'} />
          <StatTile label="Frist gefährdet" value={fmtNum(f.atRisk.length)} hint="offene Tickets, Risiko ≥ 50 %" />
        </div>
      )}
      <div className="viz-grid">
        {f.enough ? (
          <ChartCard title="Ticketaufkommen: Ist und Prognose" subtitle="letzte 14 Tage und nächste 14 Tage · Strich = 80-%-Spanne" wide
            table={{ columns: ['Tag', 'Tickets', 'Spanne'], rows: bars.map((b) => [b.label + (b.forecast ? ' (Prognose)' : ''), fmtNum(b.value), b.forecast ? `${b.lo ?? 0}–${b.hi ?? 0}` : '']) }}>
            <BarChart data={bars} label="Ticketaufkommen Ist und Prognose" />
          </ChartCard>
        ) : null}
        {f.enough && f.categories.length ? (
          <ChartCard title="Erwartet nach Kategorie" subtitle="nächste 7 Tage · Anteil der letzten 8 Wochen"
            table={{ columns: ['Kategorie', 'Erwartet', 'Letzte 8 Wochen'], rows: f.categories.map((c) => [c.label, fmtNum(c.value), c.last8w]) }}>
            <HBarChart data={f.categories.map((c) => ({ label: c.label, value: c.value, hint: `${c.last8w} in den letzten 8 Wochen` }))} label="Erwartete Tickets nach Kategorie" />
          </ChartCard>
        ) : null}
        <ChartCard title="Gefährdete Fristen" subtitle="offene Tickets, die nach Erfahrungswerten ihre Frist wahrscheinlich reißen"
          table={{ columns: ['Ticket', 'Risiko', 'Frist', 'Fällig'], rows: f.atRisk.map((r) => [`${r.number} ${r.title}`, `${Math.round(r.risk * 100)} %`, r.phase === 'response' ? 'Reaktion' : 'Lösung', new Date(r.dueAt).toLocaleString('de-DE')]) }}>
          {f.atRisk.length ? (
            <ul className="forecast-risk">
              {f.atRisk.map((r) => (
                <li key={r.id} title={`Grundlage: ${r.n} erledigte Tickets (${r.basisLabel})`}>
                  <span className="sla-chip sla-risk">{Math.round(r.risk * 100)} %</span>
                  <Link to={`/support/tickets/${r.id}`}><span className="mono">{r.number}</span> {r.title}</Link>
                  <span className="body-s muted">{r.phase === 'response' ? 'Reaktion' : 'Lösung'} bis {new Date(r.dueAt).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })} · {PRIORITY_LABEL[r.priority] ?? r.priority}</span>
                </li>
              ))}
            </ul>
          ) : <p className="muted body-m">Derzeit keine offenen Tickets mit erhöhtem Risiko.</p>}
        </ChartCard>
        <ChartCard title="Spitzenzeiten" subtitle={`Ø neue Tickets je Stunde und Woche · letzte ${fmtNum(f.heatmap.weeks)} Wochen`} wide
          table={{ columns: ['Wochentag', ...hours.map((h) => `${hh(h)} Uhr`)], rows: cells.map((r, i) => [WD_LONG[i]!, ...r.map((v) => fmtNum(v))]) }}>
          <Heatmap rows={WD} cols={hours.map((h) => hh(h))} cells={cells} label="Eingang je Wochentag und Stunde"
            cellLabel={(r, c, v) => `${WD_LONG[r]} ${hh(hours[c]!)}–${hh(hours[c]! + 1)} Uhr: Ø ${fmtNum(v)} Tickets`} />
          {f.peaks.length ? (
            <p className="body-m">Spitzen: {f.peaks.map((p) => `${WD_LONG[p.weekday - 1]} ${hh(p.hour)}–${hh(p.hour + 2)} Uhr (Ø ${fmtNum(p.perHour)}/Std.)`).join(' · ')}</p>
          ) : null}
        </ChartCard>
        <ChartCard title="Besetzungsvorschlag" subtitle="aus dem Eingang zur Spitzenstunde je Wochentag" wide
          table={{ columns: ['Wochentag', 'Ø Tickets/Tag', 'Spitzenstunde', 'Tickets/Std.', 'Personen'], rows: staffing.map((s) => [WD_LONG[s.wd]!, fmtNum(s.total), s.peak ? `${hh(s.peakH)} Uhr` : '–', fmtNum(s.peak), s.staff]) }}>
          <div className="stack">
            <div className="field">
              <label htmlFor="cap">Erledigungen pro Person und Stunde (Ihre Erfahrung)</label>
              <input id="cap" className="input" type="number" min={0.5} max={30} step={0.5} value={cap} onChange={(e) => setCapacity(Number(e.target.value))} />
              <span className="supporting">Das Portal erfasst keinen Zeitaufwand je Ticket – der Wert wird nur in diesem Browser gespeichert.</span>
            </div>
            <div className="table-wrap"><table className="data staff-table">
              <thead><tr><th>Wochentag</th><th>Ø Tickets/Tag</th><th>Spitzenstunde</th><th>Tickets/Std.</th><th>Personen zur Spitze</th></tr></thead>
              <tbody>
                {staffing.filter((s) => s.total > 0 || s.wd < 5).map((s) => (
                  <tr key={s.wd}>
                    <td>{WD_LONG[s.wd]}</td><td>{fmtNum(s.total)}</td><td>{s.peak ? `${hh(s.peakH)} Uhr` : '–'}</td>
                    <td>{fmtNum(s.peak)}</td><td><strong>{s.staff}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </div>
        </ChartCard>
      </div>
    </>
  );
}
