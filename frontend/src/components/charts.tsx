/**
 * Schlanke, barrierearme SVG/HTML-Diagramme (keine Fremdbibliothek, CSP-konform).
 * Regeln: dünne Marken (Säulen ≤ 40px, gerundetes Datenende, eckig an der Basislinie),
 * 2px Flächen-Abstand, dezentes Raster, Hover-Tooltip, Legende ab 2 Serien,
 * Kernaussage als Satz über der Grafik (note), laufende Zeiträume heller,
 * Tabellenansicht für jede Grafik. Farben über Klassen c1–c8 und o1–o4 (setzen --s, siehe app.css).
 * Grafiken wachsen mit der Karte, damit nebeneinander stehende Karten unten nicht leer bleiben.
 */
import { Fragment, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { CountUp, useSeen } from '../motion';
import { Icon } from './Icon';

const nf = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });
export const fmtNum = (v: number | null | undefined) => (v === null || v === undefined ? '–' : nf.format(v));
export function fmtHours(h: number | null | undefined): string {
  if (h === null || h === undefined) return '–';
  if (h >= 48) return `${nf.format(h / 24)} Tage`;
  return `${nf.format(h)} h`;
}

/** Größe der Zeichenfläche; `minHeight` ist die Mindesthöhe, in höheren Karten wächst die Grafik mit. */
function useSize(minHeight: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 600, h: minHeight });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.minHeight = `${minHeight}px`;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.max(240, Math.floor(e!.contentRect.width)), h: Math.max(minHeight, Math.floor(e!.contentRect.height)) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [minHeight]);
  return [ref, size.w, size.h] as const;
}

/** Achse mit ganzen, runden Schritten (Anzahlen: keine Marken wie 2,5 oder 7,5). */
export function countTicks(v: number, maxSteps = 5): number[] {
  const top = Math.max(1, Math.ceil(v));
  let step = 1;
  for (let p = 1; top / step > maxSteps; p *= 10) step = [2 * p, 5 * p, 10 * p].find((c) => top / c <= maxSteps) ?? 10 * p;
  return Array.from({ length: Math.max(2, Math.ceil(top / step)) + 1 }, (_, i) => i * step);
}

/** Tooltip, positioniert relativ zum Diagramm-Container; bleibt seitlich innerhalb des Diagramms. */
function Tip({ x, y, children }: { x: number; y: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const half = el.offsetWidth / 2, w = el.parentElement?.clientWidth ?? 0;
    el.style.left = `${w > 2 * half ? Math.max(half, Math.min(w - half, x)) : x}px`;
    el.style.top = `${y}px`;
  });
  return <div ref={ref} className="viz-tip" role="status">{children}</div>;
}

/* ------------------------------------------------------------------ Karte */
export interface TableSpec { columns: string[]; rows: (string | number)[][] }

/** Abschnitt der Statistikseite: Symbol, Titel und ein Satz zur Einordnung. */
export function VizSection({ icon, title, desc, tone = 'c1' }: { icon: string; title: string; desc?: string; tone?: string }) {
  return (
    <header className="viz-section">
      <span className={`viz-section-icon ${tone}`} aria-hidden="true"><Icon name={icon} size={22} /></span>
      <div>
        <h2 className="title-l mt-0 mb-0">{title}</h2>
        {desc ? <p className="body-s muted mt-0 mb-0">{desc}</p> : null}
      </div>
    </header>
  );
}

/** `note`: die Kernaussage der Grafik als ein Satz, steht über der Grafik. `tone`: Farbe des Symbols, passend zur Grafik. */
export function ChartCard({ title, subtitle, note, table, children, icon, tone = 'c1' }: {
  title: string; subtitle?: string; note?: ReactNode; table: TableSpec; children: ReactNode; icon?: string; tone?: string;
}) {
  const [asTable, setAsTable] = useState(false), seen = useSeen();
  return (
    <section ref={seen} className="card viz" aria-label={title}>
      <header className="viz-head">
        {icon ? <span className={`viz-head-icon ${tone}`} aria-hidden="true"><Icon name={icon} size={18} /></span> : null}
        <div className="viz-head-text">
          <h3 className="title-m mt-0 mb-0">{title}</h3>
          {subtitle ? <p className="body-s muted mt-0 mb-0">{subtitle}</p> : null}
        </div>
        <button type="button" className="viz-toggle" aria-label={asTable ? 'Grafik' : 'Tabelle'} title={asTable ? 'Als Grafik anzeigen' : 'Als Tabelle anzeigen'}
          onClick={() => setAsTable((v) => !v)}>
          <Icon name={asTable ? 'chart' : 'list'} size={18} />
        </button>
      </header>
      {note ? <p className="viz-note">{note}</p> : null}
      {asTable ? (
        <div className="table-wrap"><table className="data">
          <thead><tr>{table.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
          <tbody>{table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
        </table></div>
      ) : children}
    </section>
  );
}

export function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <ul className="viz-legend">
      {items.map((i) => (
        <li key={i.label}><span className={`viz-key ${i.color}`} aria-hidden="true" />{i.label}</li>
      ))}
    </ul>
  );
}

/** Säule mit gerundetem oberen Ende. */
const column = (x: number, top: number, w: number, base: number) => {
  const r = Math.min(6, base - top, w / 2);
  return `M${x},${base} V${top + r} Q${x},${top} ${x + r},${top} H${x + w - r} Q${x + w},${top} ${x + w},${top + r} V${base} Z`;
};

/** Senkrechter Verlauf in der Farbe der Reihe (oben kräftig, unten etwas heller). */
function Shade({ id, color }: { id: string; color: string }) {
  return (
    <linearGradient id={id} className={color} x1="0" x2="0" y1="0" y2="1">
      <stop offset="0" className="viz-shade-a" /><stop offset="1" className="viz-shade-b" />
    </linearGradient>
  );
}

function YAxis({ ticks, x1, x2, y }: { ticks: number[]; x1: number; x2: number; y: (v: number) => number }) {
  return (
    <>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={x1} x2={x2} y1={y(t)} y2={y(t)} className={t === 0 ? 'viz-base' : 'viz-gridline'} />
          <text x={x1 - 8} y={y(t) + 4} className="viz-tick" textAnchor="end">{fmtNum(t)}</text>
        </g>
      ))}
    </>
  );
}

/* ------------------------------------------------------------------ Säulen */
/** `partial`: Zeitraum läuft noch (heller dargestellt, damit er nicht wie ein Einbruch wirkt). */
export type BarDatum = { label: string; value: number; forecast?: boolean; partial?: boolean; lo?: number; hi?: number; note?: string };
export function BarChart({ data, color = 'c1', format = fmtNum, height = 240, label, average }: {
  data: BarDatum[]; color?: string; format?: (v: number) => string; height?: number; label: string;
  /** Gestrichelte Vergleichslinie, z. B. Durchschnitt */
  average?: { value: number; label: string };
}) {
  const [ref, w, h] = useSize(height), id = useId();
  const [hover, setHover] = useState<number | null>(null);
  const L = 36, R = 8, T = 22, B = 26;
  const pw = w - L - R, ph = h - T - B;
  const ticks = countTicks(Math.max(0, ...data.map((d) => Math.max(d.value, d.hi ?? 0))));
  const max = ticks[ticks.length - 1]!;
  const band = pw / Math.max(1, data.length);
  const firstForecast = data.findIndex((d) => d.forecast);
  const bw = Math.min(40, band * 0.62);
  // Werte direkt an die Säulen schreiben, solange sie nebeneinander passen
  const caps = firstForecast < 0 && data.length <= 14 && band >= 22;
  const every = Math.max(1, Math.ceil((data.length * (firstForecast < 0 ? 44 : 60)) / pw));
  const y = (v: number) => T + ph - (v / max) * ph;
  const hv = hover !== null ? data[hover] : undefined;
  return (
    <div className="viz-chart">
      <div ref={ref} className="viz-plot" onMouseLeave={() => setHover(null)}>
      <svg width={w} height={h} role="img" aria-label={`${label}: ${data.map((d) => `${d.label} ${d.forecast ? 'erwartet ' : ''}${format(d.value)}${d.partial ? ' (läuft noch)' : ''}`).join(', ')}`}>
        <defs><Shade id={id} color={color} /></defs>
        <YAxis ticks={ticks} x1={L} x2={w - R} y={y} />
        {average ? <line x1={L} x2={w - R} y1={y(average.value)} y2={y(average.value)} className="viz-ref" /> : null}
        {data.map((d, i) => {
          const x = L + i * band + (band - bw) / 2;
          return (
            <g key={d.label + i}>
              {hover === i ? <rect x={L + i * band} y={T} width={band} height={ph} rx={6} className="viz-hoverband" /> : null}
              {d.value > 0 ? <path className={`viz-col-mark${d.forecast || d.partial ? ' viz-forecast' : ''}`} fill={`url(#${id})`} d={column(x, y(d.value), bw, T + ph)} /> : null}
              {d.forecast && d.hi !== undefined && d.hi > (d.lo ?? 0) ? (
                <g className="viz-whisker">
                  <line x1={x + bw / 2} x2={x + bw / 2} y1={y(d.lo ?? 0)} y2={y(d.hi)} />
                  <line x1={x + bw / 2 - 4} x2={x + bw / 2 + 4} y1={y(d.hi)} y2={y(d.hi)} />
                </g>
              ) : null}
              {i === firstForecast && i > 0 ? (
                <g>
                  <line x1={L + i * band} x2={L + i * band} y1={4} y2={T + ph} className="viz-cross" />
                  <text x={L + i * band - 6} y={13} className="viz-tick" textAnchor="end">bisher</text>
                  <text x={L + i * band + 6} y={13} className="viz-tick">erwartet</text>
                </g>
              ) : null}
              {i % every === 0 ? <text x={x + bw / 2} y={h - 8} className="viz-tick" textAnchor="middle">{d.label}</text> : null}
            </g>
          );
        })}
        {caps ? data.map((d, i) => (d.value > 0
          ? <text key={d.label + i} x={L + (i + 0.5) * band} y={y(d.value) - 6} className="viz-cap" textAnchor="middle">{format(d.value)}</text> : null)) : null}
        {data.map((d, i) => (
          <rect key={d.label + i} x={L + i * band} y={T} width={band} height={ph + B} fill="transparent" onMouseEnter={() => setHover(i)} />
        ))}
      </svg>
      {hv && hover !== null ? (
        <Tip x={L + hover * band + band / 2} y={y(Math.max(hv.value, hv.hi ?? 0)) - 8}>
          <strong>{hv.forecast ? `etwa ${format(hv.value)}` : format(hv.value)}</strong> · {hv.label}
          {hv.forecast && hv.hi !== undefined ? <><br />wahrscheinlich {format(hv.lo ?? 0)} bis {format(hv.hi)}</> : null}
          {hv.partial ? <><br />läuft noch</> : null}
          {hv.note ? <><br />{hv.note}</> : null}
        </Tip>
      ) : null}
      </div>
      {average ? <p className="viz-refkey"><span aria-hidden="true" />{average.label}: {format(average.value)}</p> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ Säulenpaare (zwei Reihen je Tag) */
export function PairedBars({ labels, series, height = 260, label }: {
  labels: string[]; series: { name: string; values: number[]; color: string }[]; height?: number; label: string;
}) {
  const [ref, w, h] = useSize(height), id = useId();
  const [hover, setHover] = useState<number | null>(null);
  const L = 36, R = 8, T = 12, B = 26;
  const pw = w - L - R, ph = h - T - B;
  const ticks = countTicks(Math.max(0, ...series.flatMap((s) => s.values)));
  const max = ticks[ticks.length - 1]!;
  const band = pw / Math.max(1, labels.length);
  const gap = band >= 14 ? 2 : 1;
  const bw = Math.max(2, Math.min(18, (band * 0.72 - gap * (series.length - 1)) / series.length));
  const group = bw * series.length + gap * (series.length - 1);
  const every = Math.max(1, Math.ceil((labels.length * 44) / pw));
  const y = (v: number) => T + ph - (v / max) * ph;
  return (
    <div className="viz-chart">
      <Legend items={series.map((s) => ({ label: s.name, color: s.color }))} />
      <div ref={ref} className="viz-plot" onMouseLeave={() => setHover(null)}>
        <svg width={w} height={h} role="img" aria-label={label}>
          <defs>{series.map((s, si) => <Shade key={s.name} id={`${id}${si}`} color={s.color} />)}</defs>
          <YAxis ticks={ticks} x1={L} x2={w - R} y={y} />
          {labels.map((l, i) => {
            const x0 = L + i * band + (band - group) / 2;
            return (
              <g key={l + i}>
                {hover === i ? <rect x={L + i * band} y={T} width={band} height={ph} rx={6} className="viz-hoverband" /> : null}
                {series.map((s, si) => ((s.values[i] ?? 0) > 0
                  ? <path key={s.name} className="viz-col-mark" fill={`url(#${id}${si})`} d={column(x0 + si * (bw + gap), y(s.values[i] ?? 0), bw, T + ph)} /> : null))}
                {i % every === 0 ? <text x={L + (i + 0.5) * band} y={h - 8} className="viz-tick" textAnchor="middle">{l}</text> : null}
                <rect x={L + i * band} y={T} width={band} height={ph + B} fill="transparent" onMouseEnter={() => setHover(i)} />
              </g>
            );
          })}
        </svg>
        {hover !== null ? (
          <Tip x={L + (hover + 0.5) * band} y={y(Math.max(...series.map((s) => s.values[hover] ?? 0))) - 8}>
            {labels[hover]}
            {series.map((s) => <div key={s.name}><span className={`viz-key ${s.color}`} aria-hidden="true" /><strong>{fmtNum(s.values[hover] ?? 0)}</strong> {s.name}</div>)}
          </Tip>
        ) : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Liegende Balken */
export type HBarDatum = { label: string; value: number | null; hint?: string; title?: string };
/** `max` fest vorgeben (z. B. 100 bei Prozent), sonst füllt der größte Wert die Breite. `mark`: senkrechte Vergleichslinie (Ziel, Durchschnitt). */
export function HBarChart({ data, color = 'c1', format = fmtNum, label, max: fixed, mark, empty = 'keine Daten' }: {
  data: HBarDatum[]; color?: string; format?: (v: number) => string; label: string; max?: number;
  mark?: { value: number; label: string }; empty?: string;
}) {
  const max = fixed ?? Math.max(mark?.value ?? 0, ...data.map((d) => d.value ?? 0));
  const hints = data.some((d) => d.hint), long = data.some((d) => (d.hint?.length ?? 0) > 14);
  return (
    <div className="viz-hwrap">
      <ul className={`viz-hbars${hints ? ' has-hints' : ''}${long ? ' long-hints' : ''}`} aria-label={label}
        ref={(el) => { if (el) el.style.maxHeight = `${data.length * 68}px`; }}>
        {data.map((d) => (
          <li key={d.label} title={d.title}>
            <span className="viz-hlabel">{d.label}</span>
            <span className="viz-htrack">
              {d.value !== null ? <Sized prop="width" value={max > 0 ? (d.value / max) * 100 : 0} className={`viz-hbar ${color}`} /> : null}
              {mark && max > 0 ? <Sized prop="left" value={(mark.value / max) * 100} className="viz-hmark" /> : null}
            </span>
            <span className={`viz-hval${d.value === null ? ' is-empty' : ''}`}>{d.value === null ? empty : format(d.value)}</span>
            {hints ? <span className="viz-hhint">{d.hint}</span> : null}
          </li>
        ))}
      </ul>
      {mark ? <p className="viz-refkey is-vertical"><span aria-hidden="true" />{mark.label}: {format(mark.value)}</p> : null}
    </div>
  );
}
/** Breite bzw. Position in Prozent – per Skript gesetzt, weil die CSP keine style-Attribute erlaubt. */
function Sized({ prop, value, className }: { prop: 'width' | 'left'; value: number; className: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => { if (ref.current) ref.current.style[prop] = `${Math.max(0, Math.min(100, value))}%`; }, [prop, value]);
  return <span ref={ref} className={className} />;
}

/* ------------------------------------------------------------------ Anteile: Ring mit Summe und Liste mit Zahlen */
export function ShareList({ parts, label, unit, empty = 'Keine Daten im Zeitraum.' }: {
  parts: { label: string; value: number; color: string }[]; label: string;
  /** Steht unter der Summe in der Mitte, Vorgabe „Tickets“ */
  unit?: string; empty?: string;
}) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  const [hover, setHover] = useState<string | null>(null);
  if (total === 0) return <p className="muted body-m mt-0 mb-0">{empty}</p>;
  const shown = parts.filter((p) => p.value > 0), active = shown.find((p) => p.label === hover);
  const R = 58, C = 2 * Math.PI * R, gap = shown.length > 1 ? 3 : 0;
  let at = 0;
  return (
    <div className="viz-share" onMouseLeave={() => setHover(null)}>
      <div className="viz-donut" role="img" aria-label={`${label}: ${shown.map((p) => `${p.label} ${p.value}`).join(', ')}`}>
        <svg viewBox="0 0 136 136">
          {shown.map((p) => {
            const len = (p.value / total) * C, from = at;
            at += len;
            return <circle key={p.label} cx="68" cy="68" r={R} transform="rotate(-90 68 68)" className={`viz-arc ${p.color}${active && active !== p ? ' is-dim' : ''}`}
              strokeDasharray={`${Math.max(2, len - gap)} ${C}`} strokeDashoffset={-from - gap / 2} onMouseEnter={() => setHover(p.label)} />;
          })}
        </svg>
        <span className="viz-donut-mid"><strong>{fmtNum(active?.value ?? total)}</strong><span>{active ? `${Math.round((active.value / total) * 100)} %` : unit ?? (total === 1 ? 'Ticket' : 'Tickets')}</span></span>
      </div>
      <ul className="viz-sharelist" aria-label={label}>
        {parts.map((p) => (
          <li key={p.label} className={`${p.value === 0 ? 'is-zero' : ''}${hover === p.label ? ' is-hover' : ''}`} onMouseEnter={() => setHover(p.value > 0 ? p.label : null)}>
            <span className={`viz-key ${p.color}`} aria-hidden="true" />
            <span className="viz-share-name">{p.label}</span>
            <strong>{fmtNum(p.value)}</strong>
            <span className="viz-share-pct">{Math.round((p.value / total) * 100)} %</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------ Kennzahl */
export type Rating = 'good' | 'warning' | 'critical';

/** Ring um das Symbol: Anteil von 0 bis 1, `target` als Zielmarke. */
function Ring({ value, target, icon }: { value: number; target?: number; icon?: string }) {
  const R = 25, C = 2 * Math.PI * R, share = Math.max(0, Math.min(1, value));
  return (
    <span className="viz-ring" aria-hidden="true">
      <svg viewBox="0 0 58 58">
        <circle cx="29" cy="29" r={R} className="viz-ring-track" />
        {share > 0 ? <circle cx="29" cy="29" r={R} transform="rotate(-90 29 29)" className="viz-ring-fill" strokeDasharray={`${share * C} ${C}`} /> : null}
        {target !== undefined ? <line x1="29" x2="29" y1="0" y2="8" transform={`rotate(${target * 360} 29 29)`} className="viz-ring-goal" /> : null}
      </svg>
      {icon ? <Icon name={icon} size={20} /> : null}
    </span>
  );
}

/** Kleiner Verlauf ohne Achsen; die Zahlen dazu stehen in der Grafik darunter. */
function Spark({ values }: { values: number[] }) {
  const id = useId(), W = 92, H = 44, max = Math.max(1, ...values);
  const pts = values.map((v, i) => [3 + (i / Math.max(1, values.length - 1)) * (W - 8), H - 5 - (v / max) * (H - 10)] as const);
  const line = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' L'), end = pts[pts.length - 1]!;
  return (
    <svg className="viz-spark" viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true">
      <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop offset="0" className="viz-area-a" /><stop offset="1" className="viz-area-b" /></linearGradient></defs>
      <path d={`M${line} L${end[0]},${H} L${pts[0]![0]},${H} Z`} fill={`url(#${id})`} />
      <path d={`M${line}`} className="viz-spark-line" pathLength={1} />
      <circle cx={end[0]} cy={end[1]} r="3.5" className="viz-spark-end" />
    </svg>
  );
}

/**
 * Kennzahl mit Erklärung. `goal`: Bewertung gegen einen Zielwert, als Ring mit Zielmarke und in Worten.
 * `share`: Anteil am Ganzen (0–1) als Ring, `trend`: Verlauf als kleine Linie.
 */
export function StatTile({ label, value, hint, icon, goal, share, trend, tone = 'c1' }: {
  label: string; value: string; hint?: string; icon?: string; share?: number; trend?: number[]; tone?: string;
  goal?: { status: Rating; value: number; target: number; max: number; targetLabel: string };
}) {
  const [, num = value, unit = ''] = /^((?:± )?[\d.,]+)(.*)$/.exec(value) ?? [];
  return (
    <div className={`viz-stat ${goal ? `is-${goal.status}` : tone}`}>
      <div className="viz-stat-top">
        <div>
          <span className="viz-stat-label">{label}</span>
          <span className="viz-stat-value"><CountUp text={num} />{unit ? <small>{unit}</small> : null}</span>
        </div>
        {goal ? <Ring value={goal.value / goal.max} target={goal.target / goal.max} icon={icon} />
          : share !== undefined ? <Ring value={share} icon={icon} />
            : trend && trend.length > 1 ? <Spark values={trend} />
              : icon ? <span className="viz-stat-icon" aria-hidden="true"><Icon name={icon} size={22} /></span> : null}
      </div>
      {goal ? (
        <span className={`viz-status ${goal.status}`}>
          <Icon name={goal.status === 'good' ? 'check' : 'warning'} size={16} />
          {goal.status === 'good' ? 'im Ziel' : goal.status === 'warning' ? 'knapp unter Ziel' : 'unter Ziel'} ({goal.targetLabel})
        </span>
      ) : null}
      {hint ? <span className="viz-stat-hint">{hint}</span> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ Heatmap (Wochentag × Stunde) */
export function Heatmap({ rows, cols, cells, format = fmtNum, label, cellLabel }: {
  rows: string[]; cols: string[]; cells: number[][]; format?: (v: number) => string; label: string;
  cellLabel?: (r: number, c: number, v: number) => string;
}) {
  const max = Math.max(0, ...cells.flat());
  return (
    <>
    <div className="viz-heat" role="img" aria-label={label}
      ref={(el) => { if (el) el.style.gridTemplateColumns = `auto repeat(${cols.length}, minmax(0, 1fr))`; }}>
      <span />
      {cols.map((c, i) => <span key={c} className="viz-heat-col">{i % 2 === 0 ? c : ''}</span>)}
      {rows.map((r, ri) => (
        <Fragment key={r}>
          <span className="viz-heat-row">{r}</span>
          {cols.map((c, ci) => {
            const v = cells[ri]?.[ci] ?? 0;
            const t = max > 0 ? v / max : 0;
            return (
              <span key={c} className="viz-heat-cell" title={cellLabel ? cellLabel(ri, ci, v) : `${r} ${c}: ${format(v)}`}
                ref={(el) => { if (el) el.style.background = v > 0 ? `color-mix(in oklab, var(--c1) ${Math.round(18 + t * 82)}%, var(--md-sys-color-surface-container-low))` : ''; }} />
            );
          })}
        </Fragment>
      ))}
    </div>
    <p className="viz-heat-key" aria-hidden="true">weniger<span className="viz-heat-scale" />mehr Tickets</p>
    </>
  );
}
