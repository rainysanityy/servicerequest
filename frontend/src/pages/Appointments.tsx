import { useState } from 'react';
import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthProvider';
import { Confirm, Field, FormDialog, must } from '../components/forms';
import { Icon } from '../components/Icon';
import { useModules } from '../components/Modules';
import { Legend } from '../components/Plan';
import { SubTabs } from '../components/SubTabs';
import { EmptyState, ErrorBanner, ListSkeleton, useApi, useSaver, useSnackbar } from '../components/ui';
import { addDays, dayKey, fDay, fDayShort, fRange, fromInput, HOUR, MIN, monday, ms, nextHour, time, toInput, weekday } from '../util/when';
import { Chip, Head, Kv, Section, useRun } from './fleet/shared';
import type { Tone } from './fleet/model';

/** Mitarbeitende erfahren nur, ob eine Zeit frei ist. Warum nicht, schickt der Server gar nicht erst mit. */
interface Slot { start: string; free: boolean }
interface Mine { id: string; topic: string; note: string; starts_at: string; ends_at: string; status: 'booked' | 'cancelled'; cancelled_by_uhd: boolean; message: string }
interface Offer { minutes: number; place: string; hint: string; maxOpen: number; days: { date: string; slots: Slot[] }[]; mine: Mine[] }
type AbsenceState = 'off' | 'ok' | 'stale' | 'error';
interface Item { id: string; person: string; topic: string; note: string; starts_at: string; ends_at: string; uncovered: boolean }
interface Block { id: string; starts_at: string; ends_at: string; note: string }
interface Calendar {
  absences: AbsenceState; minutes: number; staff: number; blocks: Block[]; items: Item[];
  days: { date: string; closed: string | null; ranges: { open: string; close: string }[]; present: number | null }[];
}
interface Settings {
  slot: number; parallel: number; leadHours: number; horizonDays: number; maxOpen: number; place: string; hint: string; useAbsences: boolean;
  linked: boolean; absences: AbsenceState; unmatched: number; hours: string; people: { sub: string; name: string; selected: boolean; admin: boolean }[];
}

const isLive = (a: Mine) => a.status === 'booked' && ms(a.ends_at) > Date.now();
const toneOf = (a: Mine): Tone => (a.status === 'cancelled' ? (a.cancelled_by_uhd ? ['Vom UHD abgesagt', 'error'] : ['Storniert', 'neutral']) : isLive(a) ? ['Gebucht', 'success'] : ['Vorbei', 'neutral']);
const weekText = (first: string, last: string) => (first === last ? fDay(first) : `${fDay(first).slice(0, 6)} bis ${fDay(last)}`);

export default function Appointments() {
  const { me } = useAuth();
  const manager = useModules().level('appointments') === 'manage';
  const admin = me.roles.includes('admin');
  return (
    <>
      <SubTabs label="Terminbuchung" items={[
        { to: '/termine', label: 'Termin buchen', icon: 'calendar', end: true }, { to: '/termine/meine', label: 'Meine Termine', icon: 'user_check' },
        ...(manager ? [{ to: '/termine/kalender', label: 'Kalender des UHD', icon: 'calendar_stats' }] : []),
        ...(admin ? [{ to: '/termine/einstellungen', label: 'Einstellungen', icon: 'settings' }] : []),
      ]} />
      <Routes>
        <Route index element={<BookPage />} />
        <Route path="meine" element={<MinePage />} />
        <Route path="kalender" element={manager ? <CalendarPage /> : <Navigate to="/termine" replace />} />
        <Route path="einstellungen" element={admin ? <SettingsPage /> : <Navigate to="/termine" replace />} />
        <Route path="*" element={<EmptyState icon="search" title="Seite nicht gefunden" />} />
      </Routes>
    </>
  );
}

function WeekNav({ text, prev, next, onMove, children }: { text: string; prev: boolean; next: boolean; onMove: (n: 1 | -1) => void; children?: React.ReactNode }) {
  return (
    <div className="toolbar">
      <span className="row gap-sm date-nav">
        <button type="button" className="icon-btn" aria-label="Vorige Woche" title="Vorige Woche" disabled={!prev} onClick={() => onMove(-1)}><Icon name="back" size={20} /></button>
        <strong className="title-m slot-week" aria-live="polite">{text}</strong>
        <button type="button" className="icon-btn flip" aria-label="Nächste Woche" title="Nächste Woche" disabled={!next} onClick={() => onMove(1)}><Icon name="back" size={20} /></button>
      </span>
      {children}
    </div>
  );
}

/* ---------------------------------------------------------------- Buchen */
function BookPage() {
  const { data, error, reload } = useApi(() => api.get<Offer>('/api/appointments'), []);
  const [week, setWeek] = useState<string | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [open, setOpen] = useState<Mine | null>(null);
  const days = data?.days ?? [];
  const weeks = [...new Set(days.map((d) => monday(d.date)))];
  // Ohne Auswahl die erste Woche, in der noch etwas frei ist
  const firstFree = days.find((d) => d.slots.some((s) => s.free));
  const cur = week && weeks.includes(week) ? week : firstFree ? monday(firstFree.date) : weeks[0];
  const shown = days.filter((d) => monday(d.date) === cur);
  const live = (data?.mine ?? []).filter(isLive);
  const mineAt = (s: Slot) => live.find((a) => ms(a.starts_at) <= ms(s.start) && ms(a.ends_at) > ms(s.start));
  const full = !!data && live.length >= data.maxOpen;
  return (
    <>
      <Head title="Termin beim UHD" text={data ? [`Vor Ort${data.place ? `: ${data.place}` : ''}`, `Dauer ${data.minutes} Minuten`].join(' · ') : 'Vor Ort beim User-Help-Desk'} />
      <ErrorBanner error={error} />
      {data?.hint ? <p className="banner tone-info"><Icon name="info" size={20} /><span>{data.hint}</span></p> : null}
      {full ? <p className="banner tone-info" role="status"><Icon name="info" size={20} /><span>Sie haben {live.length === 1 ? 'schon einen offenen Termin' : `schon ${live.length} offene Termine`}. Um einen anderen zu buchen, stornieren Sie zuerst {live.length === 1 ? 'diesen' : 'einen davon'} unter <Link to="/termine/meine">Meine Termine</Link>.</span></p> : null}
      {!data ? (error ? null : <ListSkeleton rows={4} />) : !cur || !firstFree ? (
        <EmptyState icon="calendar" title="Zurzeit ist kein Termin frei"><p className="body-m muted">Bitte schauen Sie später noch einmal vorbei oder stellen Sie eine Anfrage.</p><Link className="btn filled" to="/katalog">Zum Katalog</Link></EmptyState>
      ) : <>
        <WeekNav text={weekText(shown[0]!.date, shown.at(-1)!.date)} prev={weeks.indexOf(cur) > 0} next={weeks.indexOf(cur) < weeks.length - 1} onMove={(n) => setWeek(weeks[weeks.indexOf(cur) + n]!)} />
        <div className="slot-week-grid">{shown.map((d) => (
          <section key={d.date} className="card slot-day" aria-label={fDayShort(d.date)}>
            <h2 className={`title-m slot-head${d.date === dayKey(Date.now()) ? ' today' : ''}`}>{fDayShort(d.date)}</h2>
            <div className="slot-times">{d.slots.map((s) => {
              const own = mineAt(s);
              return own ? <button key={s.start} type="button" className="slot own" onClick={() => setOpen(own)} aria-label={`${time(s.start)}, Ihr Termin`}>{time(s.start)}</button>
                : <button key={s.start} type="button" className="slot" disabled={!s.free || full} onClick={() => setPick(s.start)} aria-label={`${time(s.start)}, ${s.free ? 'frei' : 'nicht buchbar'}`}>{time(s.start)}</button>;
            })}</div>
          </section>))}</div>
        <Legend items={[['requested', 'Frei'], ['done', 'Nicht buchbar'], ['out', 'Ihr Termin']]} />
      </>}
      {pick && data ? <BookDialog start={pick} offer={data} onClose={() => setPick(null)} onDone={() => { setPick(null); reload(); }} reload={reload} /> : null}
      {open ? <MineDialog a={open} onClose={() => setOpen(null)} onDone={() => { setOpen(null); reload(); }} /> : null}
    </>
  );
}
function BookDialog({ start, offer, onClose, onDone, reload }: { start: string; offer: Offer; onClose: () => void; onDone: () => void; reload: () => void }) {
  const snack = useSnackbar();
  const end = ms(start) + offer.minutes * MIN;
  return (
    <FormDialog title="Termin buchen" submit="Buchen" onClose={onClose} onSubmit={async (f) => {
      try { await api.post('/api/appointments', { starts_at: start, topic: f['topic'], note: f['note'] }); } catch (e) { reload(); throw e; }
      snack(`Termin gebucht: ${fRange(start, end)}`);
      onDone();
    }}>
      <Kv rows={[['Zeit', fRange(start, end)], ['Ort', offer.place]]} />
      <Field name="topic" label="Worum geht es?" required maxLength={120} hint="z. B. Notebook abholen, Smartphone einrichten" />
      <Field name="note" label="Bemerkung" area maxLength={500} hint="Bitte keine Kennwörter eintragen." />
    </FormDialog>
  );
}

/* ---------------------------------------------------------------- Meine Termine */
function MineDialog({ a, onClose, onDone }: { a: Mine; onClose: () => void; onDone: () => void }) {
  const [ask, setAsk] = useState(false);
  const run = useRun(onDone);
  if (ask) return <Confirm title="Termin stornieren?" label="Stornieren" text={`${fRange(a.starts_at, a.ends_at)} wird wieder frei.`} onClose={onClose} onYes={() => run(() => api.post(`/api/appointments/${a.id}/cancel`), 'Termin storniert')} />;
  return (
    <FormDialog title={a.topic} onClose={onClose} extra={isLive(a) ? <button type="button" className="btn outlined" onClick={() => setAsk(true)}>Stornieren</button> : null}>
      <div className="row"><Chip tone={toneOf(a)} /></div>
      <Kv rows={[['Zeit', fRange(a.starts_at, a.ends_at)], ['Bemerkung', a.note], ['Nachricht des UHD', a.message]]} />
    </FormDialog>
  );
}
function MinePage() {
  const { data, error, reload } = useApi(() => api.get<Offer>('/api/appointments'), []);
  const [open, setOpen] = useState<Mine | null>(null);
  const items = data?.mine ?? [], live = items.filter(isLive), past = items.filter((a) => !isLive(a));
  const rows = (l: Mine[]) => <div className="list compact">{l.map((a) => (
    <button key={a.id} type="button" className="list-item" onClick={() => setOpen(a)}>
      <span className="avatar tone-secondary" aria-hidden="true"><Icon name="calendar" size={20} /></span>
      <span className="stack"><span className="title-m">{a.topic}</span><span className="meta"><span>{fRange(a.starts_at, a.ends_at)}</span>{data?.place && isLive(a) ? <span>{data.place}</span> : null}{a.message ? <span>{a.message}</span> : null}</span></span>
      <span className="row"><Chip tone={toneOf(a)} /><Icon name="chevron" /></span>
    </button>))}</div>;
  return (
    <>
      <Head title="Meine Termine" text="Termine beim UHD ansehen oder stornieren."><Link className="btn filled" to="/termine"><Icon name="add" size={20} /> Termin buchen</Link></Head>
      <ErrorBanner error={error} />
      {!data ? (error ? null : <ListSkeleton rows={3} />) : !items.length ? <EmptyState icon="calendar" title="Noch keine Termine" /> : (
        <div className="stack"><Section title="Aktuell" count={live.length} none="Keine kommenden Termine.">{rows(live)}</Section>{past.length ? <Section title="Frühere" count={past.length}>{rows(past)}</Section> : null}</div>
      )}
      {open ? <MineDialog a={open} onClose={() => setOpen(null)} onDone={() => { setOpen(null); reload(); }} /> : null}
    </>
  );
}

/* ---------------------------------------------------------------- Kalender des UHD */
const ABSENCE_TEXT: Partial<Record<AbsenceState, string>> = {
  stale: 'Die Werkbank antwortet gerade nicht. Es gilt der zuletzt abgerufene Stand der Fehlzeiten.',
  error: 'Die Fehlzeiten aus der Werkbank sind nicht abrufbar. Bis sie wieder da sind, lassen sich keine neuen Termine buchen.',
};
function AbsenceBanner({ state }: { state: AbsenceState }) {
  return ABSENCE_TEXT[state] ? <p className={`banner ${state === 'error' ? 'tone-error' : 'tone-warning'}`} role="status"><Icon name="warning" size={20} /><span>{ABSENCE_TEXT[state]}</span></p> : null;
}
function CalendarPage() {
  const [week, setWeek] = useState(() => monday(dayKey([0, 6].includes(new Date().getDay()) ? Date.now() + 2 * 24 * HOUR : Date.now())));
  const { data, error, reload } = useApi(() => api.get<Calendar>('/api/appointments/calendar', { from: week, days: '7' }), [week]);
  const [item, setItem] = useState<Item | null>(null);
  const [block, setBlock] = useState<Block | 'new' | null>(null);
  const today = dayKey(Date.now());
  const on = <T extends Block | Item>(l: T[], day: string) => l.filter((b) => dayKey(b.starts_at) <= day && dayKey(ms(b.ends_at) - 1) >= day);
  // Wochenende nur, wenn dort geöffnet ist oder etwas ansteht
  const days = (data?.days ?? []).filter((d) => ![0, 6].includes(weekday(d.date)) || d.ranges.length || on(data!.items, d.date).length);
  const blockTime = (b: Block, day: string) => {
    const from = dayKey(b.starts_at) < day ? null : time(b.starts_at), to = dayKey(b.ends_at) > day ? null : time(b.ends_at);
    return !from && !to ? 'Ganzer Tag' : `${from ?? '00:00'}–${to ?? '24:00'}`;
  };
  const people = (d: Calendar['days'][number]) => (d.closed ? d.closed : !d.ranges.length ? 'Keine Servicezeit' : d.present === null ? '' : data!.absences === 'off' ? '' : `${d.present} von ${data!.staff} da`);
  return (
    <>
      <Head title="Kalender des UHD" text="Gebuchte Termine und gesperrte Zeiten. Gründe und Fehlzeiten sehen Mitarbeitende nicht.">
        <button type="button" className="btn filled" onClick={() => setBlock('new')}><Icon name="lock" size={20} /> Zeit sperren</button></Head>
      <ErrorBanner error={error} />
      {data ? <AbsenceBanner state={data.absences} /> : null}
      {data && !data.staff ? <p className="banner tone-warning" role="status"><Icon name="warning" size={20} /><span>Es gibt noch kein UHD-Konto, das Termine übernehmen kann. Deshalb ist nichts buchbar.</span></p> : null}
      <WeekNav text={weekText(week, addDays(week, 6))} prev next onMove={(n) => setWeek(addDays(week, 7 * n))}>
        <button type="button" className="btn outlined small" disabled={week === monday(today)} onClick={() => setWeek(monday(today))}>Diese Woche</button></WeekNav>
      {!data ? (error ? null : <ListSkeleton rows={4} />) : (
        <div className="slot-week-grid">{days.map((d) => {
          const list = [...on(data.blocks, d.date).map((b) => ({ b, a: null, t: b.starts_at })), ...on(data.items, d.date).map((a) => ({ a, b: null, t: a.starts_at }))].sort((x, y) => ms(x.t) - ms(y.t));
          return (
            <section key={d.date} className="card slot-day" aria-label={fDayShort(d.date)}>
              <h2 className={`title-m slot-head${d.date === today ? ' today' : ''}`}>{fDayShort(d.date)}<span className={`body-s ${d.present === 0 && !d.closed && d.ranges.length ? 'overdue' : 'muted'}`}>{people(d)}</span></h2>
              {list.length ? list.map(({ a, b }) => (a ? (
                <button key={a.id} type="button" className={`w-slot cal-item ${ms(a.ends_at) <= Date.now() ? 'g-done' : 'g-planned'}`} onClick={() => setItem(a)}>
                  <strong>{time(a.starts_at)}–{time(a.ends_at)}</strong><span>{a.person}</span><span>{a.topic}</span>
                  {a.uncovered ? <span className="sla-chip sla-late"><Icon name="warning" size={14} />Nicht mehr besetzt</span> : null}</button>
              ) : (
                <button key={b!.id + d.date} type="button" className="w-slot cal-item g-block" onClick={() => setBlock(b)}><strong>{blockTime(b!, d.date)}</strong><span>{b!.note || 'Gesperrt'}</span></button>
              ))) : <p className="body-s muted mt-0 mb-0">Keine Termine</p>}
            </section>
          );
        })}</div>
      )}
      {item ? <ItemDialog a={item} onClose={() => setItem(null)} onDone={() => { setItem(null); reload(); }} /> : null}
      {block === 'new' ? <BlockDialog onClose={() => setBlock(null)} onDone={() => { setBlock(null); reload(); }} />
        : block ? <Unblock b={block} onClose={() => setBlock(null)} onDone={() => { setBlock(null); reload(); }} /> : null}
    </>
  );
}
function ItemDialog({ a, onClose, onDone }: { a: Item; onClose: () => void; onDone: () => void }) {
  const snack = useSnackbar();
  const [ask, setAsk] = useState(false);
  if (ask) {
    return (
      <FormDialog danger title="Termin absagen?" submit="Absagen" onClose={onClose} onSubmit={async (f) => { await api.post(`/api/appointments/${a.id}/cancel`, { message: f['message'] }); snack('Termin abgesagt'); onDone(); }}>
        <p className="body-m mt-0 mb-0">{a.person} bekommt eine Meldung im Portal.</p>
        <Field name="message" label={`Nachricht an ${a.person} (freiwillig)`} maxLength={300} hint="Sieht die Person genau so. Lassen Sie das Feld leer, wenn sie keinen Grund erfahren soll." />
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
function BlockDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const snack = useSnackbar();
  const [from, setFrom] = useState(toInput(nextHour()));
  const [to, setTo] = useState(toInput(nextHour() + HOUR));
  const begin = (v: string) => { if (v && to > from) setTo(toInput(ms(v) + ms(to) - ms(from))); setFrom(v); };
  return (
    <FormDialog wide title="Zeit sperren" submit="Sperren" onClose={onClose} onSubmit={async (f) => {
      must(from && to > from, 'Das Ende muss nach dem Beginn liegen.');
      const r = await api.post<{ affected: number }>('/api/appointments/blocks', { starts_at: fromInput(from), ends_at: fromInput(to), note: f['note'] });
      snack(r.affected ? `Zeit gesperrt. ${r.affected === 1 ? 'Ein Termin liegt' : `${r.affected} Termine liegen`} darin und ${r.affected === 1 ? 'bleibt' : 'bleiben'} bestehen, bis Sie absagen.` : 'Zeit gesperrt');
      onDone();
    }}>
      <div className="form-grid">
        <Field name="from" label="Beginn" type="datetime-local" required value={from} onValue={begin} />
        <Field name="to" label="Ende" type="datetime-local" required value={to} min={from} onValue={setTo} />
        <Field all name="note" label="Notiz für den UHD" maxLength={120} hint="z. B. Teamrunde. Mitarbeitende sehen nur, dass die Zeit nicht buchbar ist." />
      </div>
    </FormDialog>
  );
}
function Unblock({ b, onClose, onDone }: { b: Block; onClose: () => void; onDone: () => void }) {
  const run = useRun(onDone);
  return <Confirm title="Sperre aufheben?" label="Aufheben" text={`${b.note || 'Gesperrt'}, ${fRange(b.starts_at, b.ends_at)}. Danach ist die Zeit wieder buchbar.`} onClose={onClose} onYes={() => run(() => api.post(`/api/appointments/blocks/${b.id}/delete`), 'Sperre aufgehoben')} />;
}

/* ---------------------------------------------------------------- Einstellungen */
function SettingsPage() {
  const { data, error, setData } = useApi(() => api.get<Settings>('/api/appointments/settings'), []);
  return (
    <>
      <Head title="Einstellungen der Terminbuchung" text="Wann, wo und bei wem Termine buchbar sind. Ein- und ausschalten lässt sich der Bereich unter Admin → Buchungen." />
      <ErrorBanner error={error} />
      {data ? <SettingsForm s={data} onSaved={setData} /> : error ? null : <ListSkeleton rows={4} />}
    </>
  );
}
function SettingsForm({ s, onSaved }: { s: Settings; onSaved: (s: Settings) => void }) {
  const saver = useSaver();
  const [away, setAway] = useState(s.useAbsences);
  const [staff, setStaff] = useState(() => s.people.filter((p) => p.selected).map((p) => p.sub));
  const num = (f: FormData, k: string) => Number(f.get(k));
  const text = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
  return (
    <form className="stack" onSubmit={(e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      void saver.save(async () => onSaved(await api.put<Settings>('/api/appointments/settings', {
        slot: num(f, 'slot'), parallel: num(f, 'parallel'), leadHours: num(f, 'leadHours'), horizonDays: num(f, 'horizonDays'), maxOpen: num(f, 'maxOpen'),
        place: text(f, 'place'), hint: text(f, 'hint'), useAbsences: away, staff,
      })), 'Einstellungen gespeichert');
    }}>
      <div className="grid cols-2">
        <section className="card stack">
          <h2 className="title-l mt-0 mb-0">Termine</h2>
          <div className="form-grid">
            <Field name="slot" label="Dauer" defaultValue={s.slot} options={[15, 20, 30, 45, 60].map((n) => [String(n), `${n} Minuten`] as const)} />
            <Field name="parallel" label="Termine gleichzeitig" type="number" required min={1} max={20} defaultValue={s.parallel} hint="Nie mehr, als Personen da sind." />
            <Field name="leadHours" label="Vorlauf in Stunden" type="number" required min={0} max={168} defaultValue={s.leadHours} hint="So kurzfristig darf gebucht werden." />
            <Field name="horizonDays" label="Tage im Voraus" type="number" required min={1} max={90} defaultValue={s.horizonDays} />
            <Field name="maxOpen" label="Offene Termine je Person" type="number" required min={1} max={20} defaultValue={s.maxOpen} />
            <Field name="place" label="Ort" maxLength={120} defaultValue={s.place} hint="z. B. Gebäude A, Raum 012" />
            <Field all name="hint" label="Hinweis für alle, die buchen" area maxLength={300} defaultValue={s.hint} />
          </div>
        </section>
        <div className="stack">
          <section className="card stack">
            <div className="row between"><h2 className="title-l mt-0 mb-0">Öffnungszeiten</h2><Link className="btn tonal small" to="/admin/sla">Ändern</Link></div>
            <p className="body-m mt-0 mb-0">{s.hours}</p>
            <p className="body-s muted mt-0 mb-0">Es gelten die Servicezeiten des Portals mit Feier- und Schließtagen. Die Werkbank führt keine Öffnungszeiten.</p>
          </section>
          <section className="card stack">
            <h2 className="title-l mt-0 mb-0">Fehlzeiten aus der Werkbank</h2>
            {s.linked ? <label className="notif-switch">
              <span className="body-m"><strong>Fehlzeiten berücksichtigen</strong><br /><span className="muted">Wer dort als abwesend oder mobil arbeitend eingetragen ist, zählt an dem Tag nicht mit.</span></span>
              <input type="checkbox" role="switch" className="switch" aria-label="Fehlzeiten berücksichtigen" checked={away} onChange={(e) => setAway(e.target.checked)} />
            </label> : <p className="body-m mt-0 mb-0">Die Werkbank ist nicht gekoppelt. Bis dahin gelten alle als anwesend; einzelne Zeiten sperren Sie im Kalender des UHD.</p>}
            <AbsenceBanner state={s.absences} />
            {s.absences === 'error' ? <p className="body-s muted mt-0 mb-0">Häufigste Ursache: Die Werkbank ist noch nicht auf dem Stand, der Fehlzeiten liefert.</p> : null}
            {s.unmatched ? <p className="body-m mt-0 mb-0">{s.unmatched === 1 ? 'Eine Person mit Fehlzeiten in der Werkbank passt' : `${s.unmatched} Personen mit Fehlzeiten in der Werkbank passen`} zu keinem UHD-Konto im Portal. Ihre Einträge zählen hier nicht.</p> : null}
          </section>
          <section className="card stack">
            <h2 className="title-l mt-0 mb-0">Wer übernimmt Termine?</h2>
            {s.people.length ? <>
              <p className="body-m muted mt-0 mb-0">{staff.length ? 'Nur die ausgewählten Personen zählen.' : 'Ohne Auswahl zählen alle UHD-Konten.'}</p>
              <div className="grid cols-2 gap-sm">{s.people.map((p) => (
                <label key={p.sub} className="checkbox"><input type="checkbox" checked={staff.includes(p.sub)} onChange={(e) => setStaff((l) => (e.target.checked ? [...l, p.sub] : l.filter((x) => x !== p.sub)))} /><span>{p.name}{p.admin ? <span className="muted"> (Admin)</span> : null}</span></label>))}</div>
            </> : <p className="body-m mt-0 mb-0">Noch kein UHD-Konto hat sich im Portal angemeldet.</p>}
          </section>
        </div>
      </div>
      <ErrorBanner error={saver.error} />
      <div className="row"><button type="submit" className="btn filled" disabled={saver.busy}>Speichern</button></div>
    </form>
  );
}
