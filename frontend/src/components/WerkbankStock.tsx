/**
 * Lager der Admin-Werkbank im Portal (nur UHD/Admin, nur wenn die Kopplung eingerichtet ist).
 * - StockAlert: Hinweis, welche Artikel leer oder unter Mindestbestand sind.
 * - StockIssueCard: mehrere Geräte und Artikel in einem Schritt aus dem Ticket ausbuchen.
 * - TicketStockCard: was zu diesem Ticket ausgegeben wurde und was die anfragende Person schon aus dem Lager hat.
 */
import { useAuth } from '../auth/AuthProvider';
import { useRef, useState } from 'react';
import { api, ApiError } from '../api/client';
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

/** Eine ausgewählte Position. positionId bleibt über alle Versuche gleich, damit nichts doppelt gebucht wird. */
interface Pick { positionId: string; article: StockArticle; deviceId: string; serial: string; qty: number; message?: string; unclear?: boolean }
interface IssueResult { positionId: string; state: 'booked' | 'failed' | 'unclear' | 'skipped'; text: string; message?: string }
const MAX_PICKS = 20;
const UNCLEAR = 'Keine Antwort erhalten. Ob gebucht wurde, ist offen.';

export function StockIssueCard({ ticketId, requesterName, stock, onIssued }: { ticketId: string; requesterName: string; stock: SiteStock | undefined; onIssued: () => void }) {
  const snack = useSnackbar();
  const [picks, setPicks] = useState<Pick[]>([]);
  const [person, setPerson] = useState(requesterName);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [outcome, setOutcome] = useState<{ booked: string[]; open: number } | null>(null);
  const [round, setRound] = useState(0);
  const running = useRef(false);
  // Nach einer Störung die offenen Positionen weiter zeigen, auch wenn das Lager selbst gerade fehlt
  if ((!stock || stock.error) && !picks.length) return null;
  const articles = stock?.articles ?? [];
  const categories = [...new Set(articles.map((a) => a.category))];
  const picked = (a: StockArticle) => picks.filter((p) => p.article.id === a.id).length;
  // Geräte einzeln je Seriennummer, sonst eine Zeile mit Menge
  const full = (a: StockArticle) => picked(a) >= (a.serialized ? a.in_stock : 1);
  const change = (id: string, patch: Partial<Pick>) => setPicks((l) => l.map((p) => (p.positionId === id ? { ...p, ...patch, message: undefined } : p)));
  const add = (id: string) => {
    const article = articles.find((a) => a.id === id);
    if (!article) return;
    setOutcome(null); setError(null);
    setPicks((l) => [...l, { positionId: crypto.randomUUID(), article, deviceId: '', serial: '', qty: 1 }]);
  };
  const unclear = picks.some((p) => p.unclear);
  const missing = picks.some((p) => p.article.serialized && !p.deviceId);

  const submit = async () => {
    if (running.current) return; // zweiter Klick, bevor der Knopf gesperrt ist
    running.current = true;
    setBusy(true); setError(null); setOutcome(null);
    try {
      const { results } = await api.post<{ results: IssueResult[] }>(`/api/support/tickets/${ticketId}/stock-issue`, {
        items: picks.map((p) => ({ positionId: p.positionId, articleId: p.article.id, ...(p.article.serialized ? { deviceId: p.deviceId } : { quantity: p.qty }) })),
        person, note,
      });
      const booked = results.filter((r) => r.state === 'booked').map((r) => r.text);
      const rest = picks.flatMap((p): Pick[] => {
        const r = results.find((x) => x.positionId === p.positionId);
        if (r?.state === 'booked') return [];
        // Abgelehntes Gerät: anderes wählen lassen
        const again = r?.state === 'failed' && p.article.serialized ? { deviceId: '', serial: '' } : {};
        return [{ ...p, ...again, unclear: r?.state === 'unclear', message: r?.message ? `${p.serial ? `${p.serial}: ` : ''}${r.message}` : undefined }];
      });
      setPicks(rest);
      if (rest.length) setOutcome({ booked, open: rest.length });
      else { snack(`Ausgebucht: ${booked.join(', ')}`); setNote(''); }
      onIssued();
    } catch (e) {
      setError(e);
      // Nur wenn sicher nichts gebucht wurde, bleiben die Zeilen frei änderbar
      const nothing = e instanceof ApiError && (e.status < 500 || e.code === 'stock_unavailable' || e.code === 'auth_unavailable');
      if (!nothing) setPicks((l) => l.map((p) => ({ ...p, unclear: true, message: UNCLEAR })));
    } finally {
      running.current = false;
      setBusy(false); setRound((r) => r + 1);
    }
  };
  return (
    <section className="card stack" aria-label="Aus dem Lager ausgeben">
      <div className="row"><Icon name="inventory" /><strong>Aus dem Lager{stock ? ` ${stock.name}` : ''} ausgeben</strong></div>
      <ErrorBanner error={error} />
      {outcome ? (
        <div className={`banner ${outcome.booked.length ? 'tone-warning' : 'tone-error'}`} role="alert"><Icon name="warning" />
          <div>
            {outcome.booked.length ? <><strong>Gebucht:</strong> {outcome.booked.join(', ')}.{' '}</> : null}
            <strong>{outcome.open === 1 ? 'Eine Position ist noch offen' : `${outcome.open} Positionen sind noch offen`}</strong>, der Grund steht darunter.
          </div>
        </div>
      ) : null}
      {picks.length ? (
        <ul className="stock-picks" aria-label="Ausgewählt">
          {picks.map((p) => (
            <PickRow key={p.positionId} pick={p} siteId={stock?.id} round={round} busy={busy} article={articles.find((a) => a.id === p.article.id) ?? p.article}
              taken={picks.filter((o) => o !== p).map((o) => o.deviceId)}
              onChange={(patch) => change(p.positionId, patch)} onRemove={() => setPicks((l) => l.filter((x) => x.positionId !== p.positionId))} />
          ))}
        </ul>
      ) : null}
      <div className="field"><label htmlFor="st-art">{picks.length ? 'Weiteres hinzufügen' : 'Geräte und Zubehör auswählen'}</label>
        <select id="st-art" className="select" value="" disabled={busy || picks.length >= MAX_PICKS} onChange={(e) => add(e.target.value)}>
          <option value="">{picks.length >= MAX_PICKS ? `Höchstens ${MAX_PICKS} Positionen auf einmal` : 'Bitte wählen, auch mehrere nacheinander'}</option>
          {categories.map((c) => (
            <optgroup key={c} label={c || 'Sonstiges'}>
              {articles.filter((a) => a.category === c).map((a) => (
                <option key={a.id} value={a.id} disabled={a.in_stock === 0 || full(a)}>
                  {title(a)} – {a.in_stock === 0 ? 'nicht auf Lager' : full(a) ? 'ausgewählt' : `${a.in_stock} verfügbar`}</option>
              ))}
            </optgroup>
          ))}
        </select></div>
      <div className="stock-to">
        <div className="field"><label htmlFor="st-person">Ausgegeben an</label>
          <input id="st-person" className="input" maxLength={160} value={person} disabled={busy || unclear} onChange={(e) => setPerson(e.target.value)} /></div>
        <div className="field"><label htmlFor="st-note">Notiz (optional)</label>
          <input id="st-note" className="input" maxLength={300} value={note} disabled={busy || unclear} onChange={(e) => setNote(e.target.value)} /></div>
      </div>
      <button className="btn filled" disabled={busy || !picks.length || missing || !person.trim()} onClick={() => void submit()}>
        <Icon name="check" size={18} /> {busy ? 'Wird ausgebucht …' : picks.length > 1 ? `${picks.length} Positionen ausbuchen` : 'Ausbuchen'}</button>
      <p className="body-s muted mt-0">
        {unclear ? 'Bei offenen Positionen einfach noch einmal ausbuchen: Was schon gebucht ist, wird nicht doppelt gebucht.'
          : missing ? 'Bitte noch jedes Gerät (Seriennummer) wählen.'
            : 'Bucht in der Werkbank aus (Journal mit Ticketnummer) und vermerkt es hier als interne Notiz.'}</p>
    </section>
  );
}

function PickRow({ pick, article, siteId, round, busy, taken, onChange, onRemove }: {
  pick: Pick; article: StockArticle; siteId: string | undefined; round: number; busy: boolean; taken: string[]; onChange: (patch: Partial<Pick>) => void; onRemove: () => void;
}) {
  const name = title(article);
  const choose = article.serialized && !pick.unclear && !!siteId;
  // round: nach jedem Versuch neu laden, vergriffene Geräte verschwinden aus der Auswahl
  const devices = useApi(() => (choose ? api.get<StockDevice[]>(`/api/support/stock/${article.id}/devices`, { siteId }) : Promise.resolve([])), [article.id, siteId, choose, round]);
  return (
    <li className="stock-pick">
      <span className="stock-pick-name">{name}</span>
      {pick.unclear ? <span className={article.serialized ? 'mono body-s' : 'body-s'}>{article.serialized ? pick.serial : `${pick.qty} Stück`}</span>
        : article.serialized ? (
          <select className="select" aria-label={`Gerät (Seriennummer) für ${name}`} value={pick.deviceId} disabled={busy}
            onChange={(e) => onChange({ deviceId: e.target.value, serial: devices.data?.find((d) => d.id === e.target.value)?.serial_no ?? '' })}>
            <option value="">{devices.error ? 'Geräte nicht abrufbar' : 'Seriennummer wählen'}</option>
            {(devices.data ?? []).filter((d) => !taken.includes(d.id)).map((d) => <option key={d.id} value={d.id}>{d.serial_no}{d.asset_tag ? ` · ${d.asset_tag}` : ''}</option>)}
          </select>
        ) : (
          <input className="input" type="number" min={1} max={Math.min(100, article.in_stock)} aria-label={`Menge für ${name}`} value={pick.qty} disabled={busy}
            onChange={(e) => onChange({ qty: Math.max(1, Math.min(100, article.in_stock, Math.trunc(Number(e.target.value) || 1))) })} />
        )}
      {pick.unclear ? null : <button type="button" className="icon-btn" aria-label={`${name} entfernen`} title="Entfernen" disabled={busy} onClick={onRemove}><Icon name="close" size={18} /></button>}
      {pick.message ? <span className="stock-pick-msg body-s">{pick.message}</span> : null}
    </li>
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
  const { me } = useAuth();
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
      <p className="body-s muted mt-0">Aus der Admin-Werkbank (Lager → Personen). Nur {me.multiSite ? 'das Lager dieser Dienststelle und ' : ''}Geräte, die mit dem Konto der Person verknüpft sind.</p>
    </section>
  );
}
