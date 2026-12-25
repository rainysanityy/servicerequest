import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

export interface Bar { key: string; from: number; to: number; cls: string; label: string; title: string; href?: string; onClick?: () => void }
export interface PlanRow { key: string; head: ReactNode; bars: Bar[]; onPick?: (time: number) => void; pickLabel?: string }
export interface Tick { key: string; label: ReactNode; cls?: string }

/** Belegungsplan: Zeilen mit Balken auf einer Zeitachse; überschneidende Balken rücken untereinander. */
export function Plan({ from, to, ticks, rows, label, corner }: { from: number; to: number; ticks: Tick[]; rows: PlanRow[]; label: string; corner: string }) {
  const pos = (t: number) => Math.min(100, Math.max(0, ((t - from) / (to - from)) * 100));
  const now = pos(Date.now());
  const cols = { gridTemplateColumns: `repeat(${ticks.length}, 1fr)` };
  return (
    <div className="gantt-wrap" tabIndex={0} role="region" aria-label={label}>
      <div className="gantt">
        <div className="g-row g-top"><span className="g-name muted">{corner}</span><div className="g-days" style={cols}>{ticks.map((t) => <span key={t.key} className={`g-day ${t.cls ?? ''}`}>{t.label}</span>)}</div></div>
        {rows.map((r) => {
          const lanes: number[] = [];
          const bars = r.bars.filter((b) => b.to > from && b.from < to).sort((a, b) => a.from - b.from).map((b) => {
            const left = pos(b.from), width = Math.max(1.4, pos(b.to) - left);
            let lane = lanes.findIndex((end) => end <= left + 0.01);
            if (lane < 0) lane = lanes.length;
            lanes[lane] = left + width;
            return { ...b, left, width, lane };
          });
          return (
            <div key={r.key} className="g-row">{r.head}
              <div className="g-days" style={{ ...cols, minHeight: Math.max(1, lanes.length) * 32 + 20 }}
                onClick={r.onPick ? (e) => { const box = e.currentTarget.getBoundingClientRect(); if (!(e.target as Element).closest('.g-bar')) r.onPick!(from + ((e.clientX - box.left) / box.width) * (to - from)); } : undefined}
                title={r.pickLabel} data-pick={r.onPick ? '' : undefined}>
                {ticks.map((t) => <span key={t.key} className={`g-day ${t.cls ?? ''}`} />)}
                {now > 0 && now < 100 ? <span className="g-now" style={{ left: `${now}%` }} /> : null}
                {bars.map((b) => {
                  // Kurze Balken: Beschriftung daneben, wenn dort Platz ist
                  const crowded = bars.some((o) => o !== b && o.lane === b.lane && o.left >= b.left + b.width && o.left < b.left + b.width + 14);
                  const size = b.width >= 7 ? '' : !crowded && b.left + b.width < 84 ? ' g-short' : ' g-tiny';
                  const props = { className: `g-bar g-${b.cls}${size}`, style: { left: `${b.left}%`, width: `calc(${b.width}% - 2px)`, top: 12 + b.lane * 32 }, title: b.title, 'aria-label': b.title };
                  const text = <span>{b.label}</span>;
                  return b.href ? <Link key={b.key} to={b.href} {...props}>{text}</Link>
                    : b.onClick ? <button key={b.key} type="button" onClick={b.onClick} {...props}>{text}</button> : <span key={b.key} role="img" {...props}>{text}</span>;
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
export const Legend = ({ items }: { items: [cls: string, label: string][] }) => <div className="legend">{items.map(([c, l]) => <span key={c}><i className={`g-${c}`} />{l}</span>)}</div>;
