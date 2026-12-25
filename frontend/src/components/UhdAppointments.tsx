import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { Kv } from '../pages/fleet/shared';
import { addDays, dayKey, fDayShort, fRange, ms, time } from '../util/when';
import { Field, FormDialog } from './forms';
import { Icon } from './Icon';
import { ErrorBanner, useApi, useSnackbar } from './ui';

export interface Item { id: string; person: string; topic: string; note: string; starts_at: string; ends_at: string; uncovered: boolean; /** false: für die Person eingetragen, sie hat dazu kein Konto */ by_user?: boolean }

/** Termin ansehen und absagen; im Kalender des UHD und auf der Support-Seite */
export function ItemDialog({ a, onClose, onDone }: { a: Item; onClose: () => void; onDone: () => void }) {
  const snack = useSnackbar();
  const [ask, setAsk] = useState(false);
  // Ohne Konto erreicht die Person keine Meldung
  const told = a.by_user !== false;
  if (ask) {
    return (
      <FormDialog danger title="Termin absagen?" submit="Absagen" onClose={onClose} onSubmit={async (f) => { await api.post(`/api/appointments/${a.id}/cancel`, told ? { message: f['message'] } : {}); snack('Termin abgesagt'); onDone(); }}>
        <p className="body-m mt-0 mb-0">{told ? `${a.person} bekommt eine Meldung im Portal.` : `Bitte sagen Sie ${a.person} selbst Bescheid. Der Termin wurde für diese Person eingetragen, deshalb kommt keine Meldung im Portal an.`}</p>
        {told ? <Field name="message" label={`Nachricht an ${a.person} (freiwillig)`} maxLength={300} hint="Sieht die Person genau so. Lassen Sie das Feld leer, wenn sie keinen Grund erfahren soll." /> : null}
      </FormDialog>
    );
  }
  return (
    <FormDialog title={a.topic} onClose={onClose} extra={ms(a.ends_at) > Date.now() ? <button type="button" className="btn outlined" onClick={() => setAsk(true)}>Absagen</button> : null}>
      {a.uncovered ? <p className="banner tone-warning"><Icon name="warning" size={20} /><span>Zu dieser Zeit ist inzwischen geschlossen, gesperrt oder niemand mehr da. Bitte absagen oder vertreten lassen.</span></p> : null}
      <Kv rows={[['Zeit', fRange(a.starts_at, a.ends_at)], ['Person', a.person], ['Bemerkung', a.note]]} />
    </FormDialog>
  );
}

const DAYS = 14, SHOWN = 6;
const dayText = (day: string) => { const t = dayKey(Date.now()); return day === t ? 'Heute' : day === addDays(t, 1) ? 'Morgen' : fDayShort(day); };
/** Nächste Termine vor Ort oben auf der Support-Seite; der Wochenkalender bleibt unter Terminbuchung. */
export function UpcomingAppointments({ refresh }: { refresh: number }) {
  const { data, error, reload } = useApi(() => api.get<{ items: Item[] }>('/api/appointments/calendar', { from: dayKey(Date.now()), days: String(DAYS) }), [refresh]);
  const [open, setOpen] = useState<Item | null>(null);
  // Neue Buchungen und vergangene Termine ohne Neuladen der Seite
  useEffect(() => { const t = window.setInterval(reload, 5 * 60_000); return () => window.clearInterval(t); }, [reload]);
  const items = (data?.items ?? []).filter((a) => ms(a.ends_at) > Date.now());
  const today = items.filter((a) => dayKey(a.starts_at) === dayKey(Date.now())).length;
  if (!data && !error) return null;
  return (
    <section className="card upcoming" aria-labelledby="upcoming-h">
      <div className="row between">
        <h2 id="upcoming-h" className="title-m row mt-0 mb-0"><Icon name="calendar" size={20} /> Termine vor Ort</h2>
        <Link className="body-m" to="/termine/kalender">Zum Kalender</Link>
      </div>
      {data ? <p className="body-s muted mt-0 mb-0">{items.length ? `Heute ${today || 'keine'}, ${items.length} in den nächsten ${DAYS} Tagen` : `Keine in den nächsten ${DAYS} Tagen`}</p> : null}
      <ErrorBanner error={error} />
      {items.length ? <div className="upcoming-grid">{items.slice(0, SHOWN).map((a) => (
        <button key={a.id} type="button" className="w-slot cal-item g-planned" onClick={() => setOpen(a)}>
          <strong>{dayText(dayKey(a.starts_at))}, {time(a.starts_at)}–{time(a.ends_at)}</strong><span>{a.person}</span><span>{a.topic}</span>
          {a.uncovered ? <span className="sla-chip sla-late"><Icon name="warning" size={14} />Nicht mehr besetzt</span> : null}</button>))}</div> : null}
      {open ? <ItemDialog a={open} onClose={() => setOpen(null)} onDone={() => { setOpen(null); reload(); }} /> : null}
    </section>
  );
}
