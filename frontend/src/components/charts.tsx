/**
 * Schlanke, barrierearme SVG/HTML-Diagramme (keine Fremdbibliothek, CSP-konform).
 * Regeln: dünne Marken (Balken ≤ 24px, 4px gerundetes Datenende, eckig an der Basislinie),
 * 2px-Linien, 2px Flächen-Abstand, dezentes Raster, Hover-Tooltip, Legende ab 2 Serien,
 * Tabellenansicht für jede Grafik. Farben über CSS-Variablen (--series-*, --ord-*).
 */
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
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

function niceMax(v: number): number {
  if (v <= 4) return 4;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

/** Tooltip, positioniert relativ zum Diagramm-Container. */
function Tip({ x, y, children }: { x: number; y: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    ref.current.style.left = `${x}px`;
    ref.current.style.top = `${y}px`;
  }, [x, y]);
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

export function ChartCard({ title, subtitle, table, children, wide, icon }: {
  title: string; subtitle?: string; table: TableSpec; children: ReactNode; wide?: boolean; icon?: string;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className={`card viz ${wide ? 'viz-wide' : ''}`} aria-label={title}>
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

/* ------------------------------------------------------------------ Säulen */
export type BarDatum = { label: string; value: number; forecast?: boolean; lo?: number; hi?: number; note?: string };
export function BarChart({ data, color = 'c1', format = fmtNum, height = 220, label }: {
  data: BarDatum[]; color?: string; format?: (v: number) => string; height?: number; label: string;
}) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const L = 36, R = 8, T = 12, B = 26;
  const pw = w - L - R, ph = height - T - B;
  const max = niceMax(Math.max(0, ...data.map((d) => Math.max(d.value, d.hi ?? 0))));
  const band = pw / Math.max(1, data.length);
  const firstForecast = data.findIndex((d) => d.forecast);
  const bw = Math.min(24, band * 0.62);
  const every = Math.max(1, Math.ceil((data.length * 44) / pw));
  const y = (v: number) => T + ph - (v / max) * ph;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
  const hv = hover !== null ? data[hover] : undefined;
  return (
    <div ref={ref} className="viz-plot" onMouseLeave={() => setHover(null)}>
      <svg width={w} height={height} role="img" aria-label={`${label}: ${data.map((d) => `${d.label} ${d.forecast ? 'erwartet ' : ''}${format(d.value)}`).join(', ')}`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={w - R} y1={y(t)} y2={y(t)} className={t === 0 ? 'viz-base' : 'viz-gridline'} />
            <text x={L - 6} y={y(t) + 4} className="viz-tick" textAnchor="end">{fmtNum(t)}</text>
          </g>
        ))}
        {data.map((d, i) => {
          const x = L + i * band + (band - bw) / 2;
          const top = y(d.value), h = T + ph - top, r = Math.min(4, h);
          return (
            <g key={d.label + i}>
              {hover === i ? <rect x={L + i * band} y={T} width={band} height={ph} className="viz-hoverband" /> : null}
              {d.value > 0 ? (
                <path className={`viz-fill ${color}${d.forecast ? ' viz-forecast' : ''}`}
                  d={`M${x},${T + ph} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${T + ph} Z`} />
              ) : null}
              {d.forecast && d.hi !== undefined && d.hi > (d.lo ?? 0) ? (
                <g className="viz-whisker">
                  <line x1={x + bw / 2} x2={x + bw / 2} y1={y(d.lo ?? 0)} y2={y(d.hi)} />
                  <line x1={x + bw / 2 - 3} x2={x + bw / 2 + 3} y1={y(d.hi)} y2={y(d.hi)} />
                </g>
              ) : null}
              {i === firstForecast && i > 0 ? (
                <g>
                  <line x1={L + i * band} x2={L + i * band} y1={T} y2={T + ph} className="viz-cross" />
                  <text x={L + i * band + 4} y={T + 10} className="viz-tick">Prognose →</text>
                </g>
              ) : null}
              {i % every === 0 ? <text x={x + bw / 2} y={height - 8} className="viz-tick" textAnchor="middle">{d.label}</text> : null}
              <rect x={L + i * band} y={T} width={band} height={ph + B} fill="transparent"
                onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} tabIndex={-1} />
            </g>
          );
        })}
      </svg>
      {hv && hover !== null ? (
        <Tip x={L + hover * band + band / 2} y={y(Math.max(hv.value, hv.hi ?? 0)) - 8}>
          <strong>{hv.label}</strong><br />
          {hv.forecast ? <>erwartet {format(hv.value)}{hv.hi !== undefined ? ` (${format(hv.lo ?? 0)}–${format(hv.hi)})` : ''}</> : format(hv.value)}
          {hv.note ? <><br />{hv.note}</> : null}
        </Tip>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ Linien */
/** Weiche Kurve durch alle Punkte (monoton wie d3 curveMonotoneX): keine Überschwinger unter 0 oder über Spitzen. */
export function smoothPath(pts: [number, number][]): string {
  const n = pts.length;
  if (n === 0) return '';
  if (n < 3) return pts.map(([px, py], i) => `${i ? 'L' : 'M'}${px},${py}`).join(' ');
  const sl: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = pts[i + 1]![0] - pts[i]![0];
    sl.push(dx === 0 ? 0 : (pts[i + 1]![1] - pts[i]![1]) / dx);
  }
  const t: number[] = [sl[0]!];
  for (let i = 1; i < n - 1; i++) {
    const s0 = sl[i - 1]!, s1 = sl[i]!;
    t.push(s0 * s1 <= 0 ? 0 : (Math.sign(s0) + Math.sign(s1)) * Math.min(Math.abs(s0), Math.abs(s1), 0.5 * Math.abs((s0 + s1) / 2)));
  }
  t.push(sl[n - 2]!);
  let d = `M${pts[0]![0]},${pts[0]![1]}`;
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = pts[i]!, [x1, y1] = pts[i + 1]!;
    const h = (x1 - x0) / 3;
    d += ` C${x0 + h},${y0 + t[i]! * h} ${x1 - h},${y1 - t[i + 1]! * h} ${x1},${y1}`;
  }
  return d;
}

export function LineChart({ labels, series, height = 240, label }: {
  labels: string[]; series: { name: string; values: number[]; color: string }[]; height?: number; label: string;
}) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const L = 36, R = 90, T = 12, B = 26;
  const pw = w - L - R, ph = height - T - B;
  const n = labels.length;
  const max = niceMax(Math.max(0, ...series.flatMap((s) => s.values)));
  const x = (i: number) => L + (n <= 1 ? pw / 2 : (i / (n - 1)) * pw);
  const y = (v: number) => T + ph - (v / max) * ph;
  const every = Math.max(1, Math.ceil((n * 44) / pw));
  // Endbeschriftungen mit einfacher Kollisionsvermeidung
  const ends = series.map((s) => ({ s, y: y(s.values[n - 1] ?? 0) })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i]!.y - ends[i - 1]!.y < 14) ends[i]!.y = ends[i - 1]!.y + 14;
  const onMove = (e: MouseEvent<SVGRectElement>) => {
    const bx = (e.currentTarget.ownerSVGElement?.getBoundingClientRect().left ?? 0);
    const i = Math.round(((e.clientX - bx - L) / pw) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  };
  return (
    <div ref={ref} className="viz-plot" onMouseLeave={() => setHover(null)}>
      <Legend items={series.map((s) => ({ label: s.name, color: s.color }))} />
      <svg width={w} height={height} role="img" aria-label={label}>
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <g key={f}>
            <line x1={L} x2={L + pw} y1={y(f * max)} y2={y(f * max)} className={f === 0 ? 'viz-base' : 'viz-gridline'} />
            <text x={L - 6} y={y(f * max) + 4} className="viz-tick" textAnchor="end">{fmtNum(f * max)}</text>
          </g>
        ))}
        {labels.map((l, i) => (i % every === 0 ? <text key={l + i} x={x(i)} y={height - 8} className="viz-tick" textAnchor="middle">{l}</text> : null))}
        {hover !== null ? <line x1={x(hover)} x2={x(hover)} y1={T} y2={T + ph} className="viz-cross" /> : null}
        {series.map((s) => (
          <g key={s.name}>
            <path className={`viz-area ${s.color}`}
              d={`${smoothPath(s.values.map((v, i) => [x(i), y(v)]))} L${x(n - 1)},${T + ph} L${x(0)},${T + ph} Z`} />
            <path className={`viz-line ${s.color}`} fill="none" d={smoothPath(s.values.map((v, i) => [x(i), y(v)]))} />
          </g>
        ))}
        {hover !== null ? series.map((s) => (
          <circle key={s.name} cx={x(hover)} cy={y(s.values[hover] ?? 0)} r={4.5} className={`viz-dot ${s.color}`} />
        )) : null}
        {ends.map(({ s, y: ey }) => (
          <text key={s.name} x={L + pw + 8} y={ey + 4} className="viz-endlabel">{s.name}</text>
        ))}
        <rect x={L} y={T} width={pw} height={ph} fill="transparent" onMouseMove={onMove} />
      </svg>
      {hover !== null ? (
        <Tip x={x(hover)} y={T + 4}>
          <strong>{labels[hover]}</strong>
          {series.map((s) => <div key={s.name}><span className={`viz-key ${s.color}`} aria-hidden="true" />{s.name}: {fmtNum(s.values[hover] ?? 0)}</div>)}
        </Tip>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ Liegende Balken */
export function HBarChart({ data, color = 'c1', format = fmtNum, label }: {
  data: { label: string; value: number; hint?: string }[]; color?: string; format?: (v: number) => string; label: string;
}) {
  const max = niceMax(Math.max(0, ...data.map((d) => d.value)));
  const [hover, setHover] = useState<number | null>(null);
  return (
    <ul className="viz-hbars" aria-label={label}>
      {data.map((d, i) => (
        <li key={d.label} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} className={hover === i ? 'is-hover' : ''}>
          <span className="viz-hlabel" title={d.label}>{d.label}</span>
          <span className="viz-htrack"><HBar pct={(d.value / max) * 100} color={color} /></span>
          <span className="viz-hval">{format(d.value)}{d.hint ? <span className="muted"> · {d.hint}</span> : null}</span>
        </li>
      ))}
    </ul>
  );
}
function HBar({ pct, color }: { pct: number; color: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => { if (ref.current) ref.current.style.width = `${Math.max(0, Math.min(100, pct))}%`; }, [pct]);
  return <span ref={ref} className={`viz-hbar ${color}`} />;
}

/* ------------------------------------------------------------------ Segmentierter Balken (Anteile) */
export function SegmentedBar({ parts, label }: { parts: { label: string; value: number; color: string }[]; label: string }) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  const [hover, setHover] = useState<number | null>(null);
  const shown = parts.filter((p) => p.value > 0);
  return (
    <div className="viz-seg-wrap">
      {total === 0 ? <p className="muted body-m">Keine Daten im Zeitraum.</p> : (
        <div className="viz-seg" role="img" aria-label={`${label}: ${shown.map((p) => `${p.label} ${p.value}`).join(', ')}`}>
          {shown.map((p, i) => (
            <Seg key={p.label} grow={p.value} color={p.color} onEnter={() => setHover(i)} onLeave={() => setHover(null)}
              text={p.value / total >= 0.1 ? `${Math.round((p.value / total) * 100)} %` : ''} active={hover === i} />
          ))}
        </div>
      )}
      <ul className="viz-legend viz-legend-values">
        {parts.map((p) => (
          <li key={p.label}><span className={`viz-key ${p.color}`} aria-hidden="true" />{p.label}
            <strong>{fmtNum(p.value)}</strong>{total > 0 ? <span className="muted">({Math.round((p.value / total) * 100)} %)</span> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
function Seg({ grow, color, text, onEnter, onLeave, active }: {
  grow: number; color: string; text: string; onEnter: () => void; onLeave: () => void; active: boolean;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => { if (ref.current) ref.current.style.flexGrow = String(grow); }, [grow]);
  return <span ref={ref} className={`viz-seg-part ${color} ${active ? 'is-active' : ''}`} onMouseEnter={onEnter} onMouseLeave={onLeave}>{text}</span>;
}

/* ------------------------------------------------------------------ Kennzahl */
export function StatTile({ label, value, hint, status, icon }: {
  label: string; value: string; hint?: string; status?: 'good' | 'warning' | 'critical'; icon?: string;
}) {
  return (
    <div className={`viz-stat${status ? ` is-${status}` : ''}`}>
      <span className="viz-stat-top">
        <span className="label-l muted">{label}</span>
        {icon ? <span className="viz-stat-icon" aria-hidden="true"><Icon name={icon} size={18} /></span> : null}
      </span>
      <span className="viz-stat-value">{value}</span>
      {status ? (
        <span className={`viz-status ${status}`}>
          <Icon name={status === 'good' ? 'check' : 'warning'} size={16} />
          {status === 'good' ? 'im Ziel' : status === 'warning' ? 'knapp unter Ziel' : 'unter Ziel'}
        </span>
      ) : hint ? <span className="body-s muted">{hint}</span> : null}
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
                ref={(el) => { if (el) el.style.background = v > 0 ? `color-mix(in oklab, var(--c1) ${Math.round(12 + t * 88)}%, var(--md-sys-color-surface-container-low))` : ''; }} />
            );
          })}
        </Fragment>
      ))}
    </div>
  );
}
