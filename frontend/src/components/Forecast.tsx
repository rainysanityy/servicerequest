import { api } from '../api/client';
import { Icon } from './Icon';
import { useApi } from './ui';

/**
 * Erfahrungswerte zur Bearbeitungsdauer (Prognose aus erledigten Tickets der letzten 12 Monate).
 * Das Profil hat 21 Stützstellen (0 %, 5 %, …, 100 %) in Stunden ab Erstellung.
 */
export interface DurationProfile { n: number; basis?: 'item' | 'category'; basisLabel?: string; profile?: number[] }

const quantile = (q: readonly number[], p: number) => {
  const i = Math.max(0, Math.min(1, p)) * (q.length - 1);
  const lo = Math.floor(i), hi = Math.ceil(i);
  return q[lo]! + (q[hi]! - q[lo]!) * (i - lo);
};
const cdf = (q: readonly number[], x: number) => {
  if (x < q[0]!) return 0;
  if (x >= q[q.length - 1]!) return 1;
  const step = 1 / (q.length - 1);
  for (let k = 1; k < q.length; k++) if (x < q[k]!) return (k - 1) * step + (q[k]! > q[k - 1]! ? ((x - q[k - 1]!) / (q[k]! - q[k - 1]!)) * step : 0);
  return 1;
};

/** Gesamtdauer (Median, 80 %), gegeben dass das Ticket schon `ageH` Stunden offen ist; null = ungewöhnlich lange. */
export function etaFromProfile(q: readonly number[], ageH = 0): { medianH: number; p80H: number } | null {
  if (q.length < 2) return null;
  const f = cdf(q, Math.max(0, ageH));
  if (f >= 0.97) return null;
  return { medianH: Math.max(ageH, quantile(q, f + (1 - f) * 0.5)), p80H: Math.max(ageH, quantile(q, f + (1 - f) * 0.8)) };
}

export function fmtSpan(h: number): string {
  if (h < 1) return 'unter einer Stunde';
  if (h < 1.5) return 'etwa einer Stunde';
  if (h < 24) return `etwa ${Math.round(h)} Stunden`;
  const d = Math.round(h / 24);
  return d <= 1 ? 'etwa einem Tag' : `etwa ${d} Tagen`;
}
function fmtEta(d: Date): string {
  const now = new Date();
  const same = d.toDateString() === now.toDateString();
  const tomorrow = d.toDateString() === new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toDateString();
  const time = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  if (same) return `heute gegen ${time} Uhr`;
  if (tomorrow) return 'morgen';
  return d.toLocaleDateString('de-DE', { weekday: 'long', day: '2-digit', month: '2-digit' });
}

const NONE: DurationProfile = { n: 0 };
function useDuration(itemId: string | null | undefined) {
  return useApi<DurationProfile>(() => (itemId
    ? api.get<DurationProfile>(`/api/catalog/items/${encodeURIComponent(itemId)}/duration`).catch(() => NONE)
    : Promise.resolve(NONE)), [itemId ?? '']);
}

/** Im Antragsformular: „Anfragen dieser Art sind meist nach … erledigt“. */
export function RequestDurationHint({ itemId }: { itemId: string }) {
  const { data } = useDuration(itemId);
  const eta = data?.profile ? etaFromProfile(data.profile) : null;
  if (!data || !eta) return null;
  return (
    <div className="card outlined stack gap-sm">
      <span className="title-s row"><Icon name="schedule" size={18} /> Erfahrungswert</span>
      <span className="body-m">Anfragen dieser Art sind meist nach <strong>{fmtSpan(eta.medianH)}</strong> erledigt, 8 von 10 nach höchstens {fmtSpan(eta.p80H)}.</span>
      <span className="body-s muted">Prognose aus {data.n} erledigten Tickets der letzten 12 Monate ({data.basisLabel}) – keine Zusage.</span>
    </div>
  );
}

/** Im Ticket (offen): voraussichtliche Erledigung, abhängig vom bisherigen Alter. */
export function TicketEta({ itemId, createdAt }: { itemId: string | null | undefined; createdAt: string }) {
  const { data } = useDuration(itemId);
  if (!data?.profile) return null;
  const start = new Date(createdAt).getTime();
  const ageH = (Date.now() - start) / 3_600_000;
  const eta = etaFromProfile(data.profile, ageH);
  const basis = `Prognose aus ${data.n} vergleichbaren erledigten Tickets (${data.basisLabel}) – keine Zusage.`;
  return (
    <div className="kv-row" title={basis}>
      <dt>Voraussichtlich erledigt</dt>
      <dd>
        {eta ? <>{fmtEta(new Date(start + eta.medianH * 3_600_000))}<br /><span className="body-s muted">8 von 10 bis {fmtEta(new Date(start + eta.p80H * 3_600_000))}</span></>
          : <span className="body-s">dauert länger als vergleichbare Anfragen</span>}
      </dd>
    </div>
  );
}
