/**
 * Lager der Admin-Werkbank im Portal (nur UHD/Admin, nur wenn die Kopplung eingerichtet ist).
 * - StockAlert: Hinweis, welche Artikel leer oder unter Mindestbestand sind.
 * - StockIssueCard: Gerät oder Menge direkt aus dem Ticket ausbuchen.
 * - TicketStockCard: was zu diesem Ticket ausgegeben wurde und was die anfragende Person schon aus dem Lager hat.
 */
import { useMemo, useState } from 'react';
import { api } from '../api/client';
import { Icon } from './Icon';
import { ErrorBanner, useApi, useSnackbar } from './ui';

export interface StockArticle { id: string; category: string; manufacturer: string; name: string; serialized: boolean; min_quantity: number; in_stock: number; low: boolean; empty: boolean }
/** Lager einer Dienststelle */
export interface SiteStock { id: string; name: string; articles: StockArticle[]; error?: string }
interface StockState { enabled: boolean; sites: SiteStock[] }
interface StockDevice { id: string; serial_no: string; asset_tag: string }

const title = (a: StockArticle) => (a.manufacturer ? `${a.manufacturer} ${a.name}` : a.name);

/** Lager einer Dienststelle, ohne siteId alle sichtbaren. */
export function useStock(enabled: boolean, siteId?: string | null) {
  return useApi(() => (enabled ? api.get<StockState>('/api/support/stock', { siteId: siteId ?? undefined }) : Promise.resolve({ enabled: false, sites: [] } as StockState)), [enabled, siteId]);
}

export function StockAlert({ state, compact = false }: { state: StockState | null; compact?: boolean }) {
  if (!state?.enabled) return null;
  const rows = state.sites.map((s) => ({ s, empty: s.articles.filter((a) => a.empty), low: s.articles.filter((a) => !a.empty && a.low) }))
    .filter((r) => r.s.error || r.empty.length || r.low.length);
  if (!rows.length) return null;
  // Ist die ganze Werkbank nicht erreichbar, genügt die Meldung einmal und ohne Namen
  const outage = !!rows[0]!.s.error && state.sites.every((s) => s.error === rows[0]!.s.error);
  if (outage) rows.length = 1;
  const tone = rows.some((r) => r.empty.length) ? 'tone-error' : rows.some((r) => r.low.length) ? 'tone-warning' : 'tone-neutral';
  return (
    <div className={`banner ${tone}`} role="status"><Icon name="warning" />
      <div>{rows.map(({ s, empty, low }) => (
        <div key={s.id}>
          {state.sites.length > 1 && !outage ? <strong>{s.name}: </strong> : null}
          {s.error ? s.error : null}
          {empty.length ? <><strong>Nicht mehr auf Lager:</strong> {empty.map(title).join(', ')}.{' '}</> : null}
          {low.length && !compact ? <><strong>Fast leer:</strong> {low.map((a) => `${title(a)} (${a.in_stock}/${a.min_quantity})`).join(', ')}.</> : null}
          {compact && low.length ? <>{low.length}{empty.length ? ' weitere' : ''} Artikel unter Mindestbestand.</> : null}
        </div>
      ))}</div>
    </div>
  );
}

export function StockIssueCard({ ticketId, requesterName, stock, onIssued }: { ticketId: string; requesterName: string; stock: SiteStock | undefined; onIssued: () => void }) {
  const snack = useSnackbar();
  const [articleId, setArticleId] = useState('');
  const [deviceId, setDeviceId] = useState('');
  const [qty, setQty] = useState(1);
  const [person, setPerson] = useState(requesterName);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const article = useMemo(() => stock?.articles.find((a) => a.id === articleId) ?? null, [stock, articleId]);
  const devices = useApi(() => (article?.serialized && stock ? api.get<StockDevice[]>(`/api/support/stock/${article.id}/devices`, { siteId: stock.id }) : Promise.resolve([])), [article?.id, stock?.id]);
  if (!stock || stock.error) return null;
  const submit = async () => {
    setBusy(true); setError(null);
    try {
      const r = await api.post<{ text: string; duplicate: boolean }>(`/api/support/tickets/${ticketId}/stock-issue`, {
        articleId, deviceId: article?.serialized ? deviceId : undefined, quantity: article?.serialized ? 1 : qty, person, note, positionId: crypto.randomUUID(),
      });
      snack(`Ausgebucht: ${r.text}`);
      setArticleId(''); setDeviceId(''); setQty(1); setNote('');
      onIssued();
    } catch (e) { setError(e); } finally { setBusy(false); }
  };
  return (
    <section className="card stack" aria-label="Aus dem Lager ausgeben">
      <div className="row"><Icon name="inventory" /><strong>Aus dem Lager {stock.name} ausgeben</strong></div>
      <ErrorBanner error={error} />
      <div className="field"><label htmlFor="st-art">Artikel</label>
        <select id="st-art" className="select" value={articleId} onChange={(e) => { setArticleId(e.target.value); setDeviceId(''); }}>
          <option value="">Bitte wählen</option>
          {stock.articles.map((a) => <option key={a.id} value={a.id} disabled={a.in_stock === 0}>{title(a)} – {a.in_stock === 0 ? 'nicht auf Lager' : `${a.in_stock} verfügbar`}</option>)}
        </select></div>
      {article?.serialized ? (
        <div className="field"><label htmlFor="st-dev">Gerät (Seriennummer)</label>
          <select id="st-dev" className="select" value={deviceId} onChange={(e) => setDeviceId(e.target.value)}>
            <option value="">Bitte wählen</option>
            {(devices.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.serial_no}{d.asset_tag ? ` · ${d.asset_tag}` : ''}</option>)}
          </select></div>
      ) : article ? (
        <div className="field"><label htmlFor="st-qty">Menge</label>
          <input id="st-qty" className="input" type="number" min={1} max={article.in_stock} value={qty} onChange={(e) => setQty(Math.max(1, Math.trunc(Number(e.target.value) || 1)))} /></div>
      ) : null}
      <div className="field"><label htmlFor="st-person">Ausgegeben an</label>
        <input id="st-person" className="input" value={person} onChange={(e) => setPerson(e.target.value)} /></div>
      <div className="field"><label htmlFor="st-note">Notiz (optional)</label>
        <input id="st-note" className="input" value={note} onChange={(e) => setNote(e.target.value)} /></div>
      <button className="btn filled" disabled={busy || !article || !person.trim() || (article.serialized && !deviceId)} onClick={() => void submit()}>
        <Icon name="check" size={18} /> Ausbuchen</button>
      <p className="body-s muted mt-0">Bucht in der Werkbank aus (Journal mit Ticketnummer) und vermerkt es hier als interne Notiz.</p>
    </section>
  );
}

interface IssuedState {
  enabled: boolean; error?: string;
  ticket: { created_at: string; kind: 'out' | 'return'; article_name: string; serial_no: string; quantity: number; person: string; status_now: string | null; still_out: boolean | null }[];
  person: { type: 'device' | 'transponder'; article_name: string; manufacturer: string; serial_no: string; since: string | null; ticket: string }[];
}
const fmtDay = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('de-DE') : '');

/** Lagerbezug im Ticket (nur UHD/Admin, nur mit Kopplung). version: nach einer Ausgabe hochzählen, damit neu geladen wird. */
export function TicketStockCard({ ticketId, ticketNumber, requesterName, version }: { ticketId: string; ticketNumber: string; requesterName: string; version: number }) {
  const { data } = useApi(() => api.get<IssuedState>(`/api/support/tickets/${ticketId}/stock`), [ticketId, version]);
  if (!data?.enabled) return null;
  if (data.error) return null;
  const others = data.person.filter((p) => p.ticket.toLowerCase() !== ticketNumber.toLowerCase());
  if (!data.ticket.length && !data.person.length) return null;
  return (
    <section className="card stack" aria-label="Lager zu diesem Ticket">
      <div className="row"><Icon name="inventory" /><strong>Lager</strong></div>
      {data.ticket.length ? (
        <div className="stack gap-xs">
          <span className="label-l">Zu diesem Ticket</span>
          {data.ticket.map((l, i) => (
            <div key={i} className="body-s">
              <strong>{l.kind === 'out' ? 'Ausgegeben' : 'Zurück'}</strong> {fmtDay(l.created_at)}: {l.quantity > 1 ? `${l.quantity} × ` : ''}{l.article_name}
              {l.serial_no ? <span className="mono"> {l.serial_no}</span> : null} an {l.person}
              {l.kind === 'out' && l.serial_no ? <span className="muted"> · {l.still_out ? 'noch ausgegeben' : 'zurückgegeben'}</span> : null}
            </div>
          ))}
        </div>
      ) : null}
      {data.person.length ? (
        <div className="stack gap-xs">
          <span className="label-l">{requesterName} hat aus dem Lager ({data.person.length})</span>
          {data.person.map((p, i) => (
            <div key={i} className="body-s">{p.manufacturer ? `${p.manufacturer} ` : ''}{p.article_name}{p.type === 'device' ? <span className="mono"> {p.serial_no}</span> : null}
              {p.since ? <span className="muted"> · seit {fmtDay(p.since)}</span> : null}{p.ticket && others.includes(p) ? <span className="muted mono"> · {p.ticket}</span> : null}</div>
          ))}
        </div>
      ) : null}
      <p className="body-s muted mt-0">Aus der Admin-Werkbank (Lager → Personen). Nur das Lager dieser Dienststelle und Geräte, die mit dem Konto der Person verknüpft sind.</p>
    </section>
  );
}
