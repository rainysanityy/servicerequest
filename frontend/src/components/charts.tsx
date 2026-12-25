/**
 * Schlanke, barrierearme SVG/HTML-Diagramme (keine Fremdbibliothek, CSP-konform).
 * Regeln: dünne Marken (Säulen ≤ 40px, 4px gerundetes Datenende, eckig an der Basislinie),
 * 2px Flächen-Abstand, dezentes Raster, Hover-Tooltip, Legende ab 2 Serien,
 * Kernaussage als Satz über der Grafik (note), laufende Zeiträume heller,
 * Tabellenansicht für jede Grafik. Farben über CSS-Variablen (--series-*, --ord-*).
 */
import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from './Icon';

const nf = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });
export const fmtNum = (v: number | null | undefined) => (v === null || v === undefined ? '–' : nf.format(v));
export function fmtHours(h: number | null | undefined): string {
  if (h === null || h === undefined) return '–';
  if (h >= 48) return `${nf.format(h / 24)} Tage`;
  return `${nf.format(h)} h`;
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(600);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.floor(e!.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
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
export function VizSection({ icon, title, desc }: { icon: string; title: string; desc?: string }) {
  return (
    <header className="viz-section">
      <span className="viz-section-icon" aria-hidden="true"><Icon name={icon} size={22} /></span>
      <div>
        <h2 className="title-l mt-0 mb-0">{title}</h2>
        {desc ? <p className="body-s muted mt-0 mb-0">{desc}</p> : null}
      </div>
    </header>
  );
}

/** `note`: die Kernaussage der Grafik als ein Satz, steht über der Grafik. */
export function ChartCard({ title, subtitle, note, table, children, icon }: {
  title: string; subtitle?: string; note?: ReactNode; table: TableSpec; children: ReactNode; icon?: string;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className="card viz" aria-label={title}>
      <header className="viz-head">
        {icon ? <span className="viz-head-icon" aria-hidden="true"><Icon name={icon} size={18} /></span> : null}
        <div className="viz-head-text">
          <h3 className="title-m mt-0 mb-0">{title}</h3>
          {subtitle ? <p className="body-s muted mt-0 mb-0">{subtitle}</p> : null}
        </div>
        <button type="button" className="btn text small" aria-pressed={asTable} onClick={() => setAsTable((v) => !v)}>
          <Icon name={asTable ? 'chart' : 'list'} size={16} />{asTable ? 'Grafik' : 'Tabelle'}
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
  const r = Math.min(4, base - top, w / 2);
  return `M${x},${base} V${top + r} Q${x},${top} ${x + r},${top} H${x + w - r} Q${x + w},${top} ${x + w},${top + r} V${base} Z`;
};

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
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const L = 36, R = 8, T = 22, B = 26;
  const pw = w - L - R, ph = height - T - B;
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
    <div ref={ref} className="viz-plot" onMouseLeave={() => setHover(null)}>
      <svg width={w} height={height} role="img" aria-label={`${label}: ${data.map((d) => `${d.label} ${d.forecast ? 'erwartet ' : ''}${format(d.value)}${d.partial ? ' (läuft noch)' : ''}`).join(', ')}`}>
        <YAxis ticks={ticks} x1={L} x2={w - R} y={y} />
        {data.map((d, i) => {
          const x = L + i * band + (band - bw) / 2;
          return (
            <g key={d.label + i}>
              {hover === i ? <rect x={L + i * band} y={T} width={band} height={ph} rx={6} className="viz-hoverband" /> : null}
              {d.value > 0 ? <path className={`viz-fill ${color}${d.forecast || d.partial ? ' viz-forecast' : ''}`} d={column(x, y(d.value), bw, T + ph)} /> : null}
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
              {i % every === 0 ? <text x={x + bw / 2} y={height - 8} className="viz-tick" textAnchor="middle">{d.label}</text> : null}
            </g>
          );
        })}
        {average ? <line x1={L} x2={w - R} y1={y(average.value)} y2={y(average.value)} className="viz-ref" /> : null}
        {caps ? data.map((d, i) => (d.value > 0
          ? <text key={d.label + i} x={L + (i + 0.5) * band} y={y(d.value) - 6} className="viz-cap" textAnchor="middle">{format(d.value)}</text> : null)) : null}
        {data.map((d, i) => (
          <rect key={d.label + i} x={L + i * band} y={T} width={band} height={ph + B} fill="transparent" onMouseEnter={() => setHover(i)} />
        ))}
      </svg>
      {average ? <p className="viz-refkey"><span aria-hidden="true" />{average.label}: {format(average.value)}</p> : null}
      {hv && hover !== null ? (
        <Tip x={L + hover * band + band / 2} y={y(Math.max(hv.value, hv.hi ?? 0)) - 8}>
          <strong>{hv.forecast ? `etwa ${format(hv.value)}` : format(hv.value)}</strong> · {hv.label}
          {hv.forecast && hv.hi !== undefined ? <><br />wahrscheinlich {format(hv.lo ?? 0)} bis {format(hv.hi)}</> : null}
          {hv.partial ? <><br />läuft noch</> : null}
          {hv.note ? <><br />{hv.note}</> : null}
        </Tip>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ Säulenpaare (zwei Reihen je Tag) */
export function PairedBars({ labels, series, height = 260, label }: {
  labels: string[]; series: { name: string; values: number[]; color: string }[]; height?: number; label: string;
}) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const L = 36, R = 8, T = 12, B = 26;
  const pw = w - L - R, ph = height - T - B;
  const ticks = countTicks(Math.max(0, ...series.flatMap((s) => s.values)));
  const max = ticks[ticks.length - 1]!;
  const band = pw / Math.max(1, labels.length);
  const gap = band >= 14 ? 2 : 1;
  const bw = Math.max(2, Math.min(16, (band * 0.72 - gap * (series.length - 1)) / series.length));
  const group = bw * series.length + gap * (series.length - 1);
  const every = Math.max(1, Math.ceil((labels.length * 44) / pw));
  const y = (v: number) => T + ph - (v / max) * ph;
  return (
    <div className="stack gap-xs">
      <Legend items={series.map((s) => ({ label: s.name, color: s.color }))} />
      <div ref={ref} className="viz-plot" onMouseLeave={() => setHover(null)}>
        <svg width={w} height={height} role="img" aria-label={label}>
          <YAxis ticks={ticks} x1={L} x2={w - R} y={y} />
          {labels.map((l, i) => {
            const x0 = L + i * band + (band - group) / 2;
            return (
              <g key={l + i}>
                {hover === i ? <rect x={L + i * band} y={T} width={band} height={ph} rx={6} className="viz-hoverband" /> : null}
                {series.map((s, si) => ((s.values[i] ?? 0) > 0
                  ? <path key={s.name} className={`viz-fill ${s.color}`} d={column(x0 + si * (bw + gap), y(s.values[i] ?? 0), bw, T + ph)} /> : null))}
                {i % every === 0 ? <text x={L + (i + 0.5) * band} y={height - 8} className="viz-tick" textAnchor="middle">{l}</text> : null}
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
      <ul className={`viz-hbars${hints ? ' has-hints' : ''}${long ? ' long-hints' : ''}`} aria-label={label}>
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

/* ------------------------------------------------------------------ Anteile: Balken und Liste mit Zahlen */
export function ShareList({ parts, label, empty = 'Keine Daten im Zeitraum.' }: {
  parts: { label: string; value: number; color: string }[]; label: string; empty?: string;
}) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  const [hover, setHover] = useState<string | null>(null);
  if (total === 0) return <p className="muted body-m mt-0 mb-0">{empty}</p>;
  const shown = parts.filter((p) => p.value > 0);
  return (
    <div className="viz-share" onMouseLeave={() => setHover(null)}>
      {/* Ein einziger Teil ergäbe nur einen vollen Balken ohne Aussage */}
      {shown.length > 1 ? (
        <div className="viz-seg" role="img" aria-label={`${label}: ${shown.map((p) => `${p.label} ${p.value}`).join(', ')}`}>
          {shown.map((p) => <Seg key={p.label} grow={p.value} color={p.color} dim={hover !== null && hover !== p.label} onEnter={() => setHover(p.label)} />)}
        </div>
      ) : null}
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
function Seg({ grow, color, onEnter, dim }: { grow: number; color: string; onEnter: () => void; dim: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => { if (ref.current) ref.current.style.flexGrow = String(grow); }, [grow]);
  return <span ref={ref} className={`viz-seg-part ${color}${dim ? ' is-dim' : ''}`} onMouseEnter={onEnter} />;
}

/* ------------------------------------------------------------------ Kennzahl */
export type Rating = 'good' | 'warning' | 'critical';
/** Kennzahl mit Erklärung. `goal`: Bewertung gegen einen Zielwert, als Balken mit Zielmarke und in Worten. */
export function StatTile({ label, value, hint, icon, goal }: {
  label: string; value: string; hint?: string; icon?: string;
  goal?: { status: Rating; value: number; target: number; max: number; targetLabel: string };
}) {
  return (
    <div className={`viz-stat${goal ? ` is-${goal.status}` : ''}`}>
      <span className="viz-stat-top">
        <span className="label-l muted">{label}</span>
        {icon ? <span className="viz-stat-icon" aria-hidden="true"><Icon name={icon} size={18} /></span> : null}
      </span>
      <span className="viz-stat-value">{value}</span>
      {hint ? <span className="body-s muted">{hint}</span> : null}
      {goal ? (
        <>
          <span className="viz-meter" aria-hidden="true">
            <Sized prop="width" value={(goal.value / goal.max) * 100} className={`viz-meter-fill ${goal.status}`} />
            <Sized prop="left" value={(goal.target / goal.max) * 100} className="viz-hmark" />
          </span>
          <span className={`viz-status ${goal.status}`}>
            <Icon name={goal.status === 'good' ? 'check' : 'warning'} size={16} />
            {goal.status === 'good' ? 'im Ziel' : goal.status === 'warning' ? 'knapp unter Ziel' : 'unter Ziel'} ({goal.targetLabel})
          </span>
        </>
      ) : null}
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
