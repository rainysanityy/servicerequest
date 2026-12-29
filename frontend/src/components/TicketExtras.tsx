import { useState } from 'react';
import { api } from '../api/client';
import { Icon } from './Icon';
import { ErrorBanner, useApi, useSnackbar } from './ui';

/* ================================================================ Zufriedenheit */
interface FeedbackState { feedback: { rating: number; comment: string | null; created_at: string } | null; canRate: boolean }

export function Stars({ value }: { value: number }) {
  return (
    <span className="stars" aria-label={`${value} von 5 Sternen`}>
      {[1, 2, 3, 4, 5].map((i) => <span key={i} className={i <= value ? 'on' : ''} aria-hidden="true">★</span>)}
    </span>
  );
}

/** Für die anfragende Person nach Lösung/Abschluss; für den Support die abgegebene Bewertung. */
export function FeedbackCard({ ticketId, status }: { ticketId: string; status: string }) {
  const st = useApi(() => api.get<FeedbackState>(`/api/tickets/${ticketId}/feedback`).catch(() => null), [ticketId, status]);
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const snack = useSnackbar();
  const d = st.data;
  if (!d) return null;
  if (d.feedback) {
    return (
      <section className="card outlined stack gap-sm" aria-label="Bewertung">
        <span className="title-s">Bewertung</span>
        <Stars value={d.feedback.rating} />
        {d.feedback.comment ? <span className="body-m">„{d.feedback.comment}“</span> : null}
      </section>
    );
  }
  if (!d.canRate) return null;
  const send = async () => {
    setBusy(true); setError(null);
    try {
      await api.post(`/api/tickets/${ticketId}/feedback`, { rating, comment: comment.trim() });
      snack('Danke für Ihre Bewertung!', { kind: 'stars', stars: rating, title: 'Danke für Ihre Bewertung!' });
      st.reload();
    } catch (e) { setError(e); } finally { setBusy(false); }
  };
  const labels = ['', 'sehr unzufrieden', 'unzufrieden', 'teils, teils', 'zufrieden', 'sehr zufrieden'];
  return (
    <section className="card stack" aria-labelledby="fb-title">
      <h2 id="fb-title" className="title-m">Wie zufrieden sind Sie mit der Erledigung?</h2>
      <div className="star-input" role="radiogroup" aria-label="Bewertung" onMouseLeave={() => setHover(0)}>
        {[1, 2, 3, 4, 5].map((i) => (
          <button key={i} type="button" role="radio" aria-checked={rating === i} aria-label={`${i} – ${labels[i]}`}
            className={i <= (hover || rating) ? 'on' : ''} onMouseEnter={() => setHover(i)} onClick={() => setRating(i)}>★</button>
        ))}
        <span className="body-s muted">{labels[hover || rating] ?? ''}</span>
      </div>
      {rating ? (
        <div className="field">
          <label htmlFor="fb-comment">Möchten Sie noch etwas sagen? (optional)</label>
          <textarea id="fb-comment" className="textarea" rows={2} maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} />
          <span className="supporting">Ihre Bewertung wird nur zusammengefasst ausgewertet – nicht je bearbeitender Person.</span>
        </div>
      ) : null}
      <ErrorBanner error={error} />
      <div className="row"><button className="btn filled" disabled={!rating || busy} onClick={() => void send()}>Bewertung senden</button></div>
    </section>
  );
}

/* ================================================================ Wiedervorlage */
const at = (d: Date, h: number) => { const x = new Date(d); x.setHours(h, 0, 0, 0); return x; };
const addDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d; };
function nextMonday(): Date { const d = new Date(); d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7)); return d; }
const toLocalInput = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
export const fmtSnooze = (iso: string) => new Date(iso).toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export function SnoozeControl({ ticketId, version, snoozedUntil, note, onDone }: {
  ticketId: string; version: number; snoozedUntil: string | null | undefined; note: string | null | undefined; onDone: () => void;
}) {
  const [custom, setCustom] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const snack = useSnackbar();
  const active = !!snoozedUntil && new Date(snoozedUntil).getTime() > Date.now();
  const set = async (until: Date | null) => {
    setBusy(true); setError(null);
    try {
      await api.post(`/api/support/tickets/${ticketId}/snooze`, { until: until ? until.toISOString() : null, note: text.trim(), version });
      snack(until ? `Zurückgestellt bis ${fmtSnooze(until.toISOString())}` : 'Wiedervorlage aufgehoben');
      setCustom(''); setText('');
      onDone();
    } catch (e) { setError(e); } finally { setBusy(false); }
  };
  return (
    <div className="stack gap-sm">
      <span className="label-l">Wiedervorlage</span>
      {active ? (
        <div className="banner tone-info"><Icon name="schedule" />
          <div className="stack gap-xs">
            <span>Zurückgestellt bis <strong>{fmtSnooze(snoozedUntil!)}</strong>{note ? ` – ${note}` : ''}. Das Ticket ist so lange in der Queue ausgeblendet; eine Antwort der anfragenden Person holt es sofort zurück.</span>
            <button className="btn text small" disabled={busy} onClick={() => void set(null)}>Wiedervorlage aufheben</button>
          </div>
        </div>
      ) : (
        <>
          <input className="input" maxLength={300} placeholder="Grund (optional), z. B. „Gerät wird geliefert“" value={text} onChange={(e) => setText(e.target.value)} aria-label="Grund der Wiedervorlage" />
          <div className="row wrap">
            <button className="btn tonal small" disabled={busy} onClick={() => void set(at(addDays(1), 8))}>Morgen 8 Uhr</button>
            <button className="btn tonal small" disabled={busy} onClick={() => void set(at(addDays(3), 8))}>In 3 Tagen</button>
            <button className="btn tonal small" disabled={busy} onClick={() => void set(at(nextMonday(), 8))}>Nächster Montag</button>
          </div>
          <div className="row wrap">
            <input type="datetime-local" className="input grow" aria-label="Eigener Zeitpunkt" value={custom} min={toLocalInput(new Date())} onChange={(e) => setCustom(e.target.value)} />
            <button className="btn tonal small" disabled={busy || !custom} onClick={() => void set(new Date(custom))}>Zurückstellen</button>
          </div>
        </>
      )}
      <ErrorBanner error={error} />
    </div>
  );
}

/* ================================================================ Antwortvorlagen */
export interface ReplyTemplate { id: string; title: string; body: string }
export function useReplyTemplates(enabled: boolean) {
  return useApi(() => (enabled ? api.get<{ items: ReplyTemplate[] }>('/api/support/reply-templates').catch(() => ({ items: [] as ReplyTemplate[] })) : Promise.resolve({ items: [] as ReplyTemplate[] })), [enabled]);
}
