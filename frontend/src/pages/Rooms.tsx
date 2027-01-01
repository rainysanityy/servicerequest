import { useState } from 'react';
import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthProvider';
import { Check, Confirm, Field, FormDialog, must } from '../components/forms';
import { CalendarButton } from '../components/CalendarButton';
import { Icon } from '../components/Icon';
import { useModules } from '../components/Modules';
import { PeoplePicker, type Person } from '../components/PeoplePicker';
import { Legend, Plan } from '../components/Plan';
import { SubTabs } from '../components/SubTabs';
import { EmptyState, ErrorBanner, ListSkeleton, Segmented, useApi, useSnackbar } from '../components/ui';
import { addDays, dayKey, dayStart, fDay, fDayShort, fRange, fromInput, HOUR, MIN, monday, ms, nextHour, time, toInput, weekday } from '../util/when';
import { Chip, Head, Kv, Section, useRun } from './fleet/shared';
import type { Tone } from './fleet/model';

interface Room { id: string; name: string; location: string; seats: number; equipment: string[]; note: string; needs_approval: boolean; active: boolean; manage: boolean; managers?: Person[] }
type Status = 'requested' | 'confirmed' | 'rejected' | 'cancelled';
interface Slot { id: string; room_id: string; starts_at: string; ends_at: string; status: Status; mine: boolean; by_user?: boolean | null; title: string | null; person: string | null; persons: number | null; note: string | null }
interface Mine { id: string; room_id: string; room_name: string; location: string; title: string; persons: number | null; note: string; starts_at: string; ends_at: string; status: Status; decision_note: string; person?: string }
interface RoomsData { rooms: Room[]; bookings: Slot[] }
const STATUS: Record<Status, Tone> = { requested: ['Wartet auf Freigabe', 'warning'], confirmed: ['Bestätigt', 'success'], rejected: ['Abgelehnt', 'error'], cancelled: ['Storniert', 'neutral'] };
const isOver = (b: { ends_at: string }) => ms(b.ends_at) <= Date.now();
const isLive = (b: { status: Status; ends_at: string }) => (b.status === 'requested' || b.status === 'confirmed') && !isOver(b);
const roomSpec = (r: Room) => [`${r.seats} ${r.seats === 1 ? 'Platz' : 'Plätze'}`, r.location].filter(Boolean).join(' · ');
const loadRooms = (from: number, to: number) => api.get<RoomsData>('/api/rooms', { from: new Date(from).toISOString(), to: new Date(to).toISOString() });

export default function Rooms() {
  const manager = useModules().level('rooms') === 'manage';
  // Zähler für offene Anfragen; „version“ lädt nach jeder Änderung neu
  const [version, setVersion] = useState(0);
  const changed = () => setVersion((n) => n + 1);
  const open = useApi(() => (manager ? api.get<{ items: Mine[] }>('/api/rooms/requests') : Promise.resolve({ items: [] as Mine[] })), [manager, version]);
  return (
    <>
      <SubTabs label="Raumbuchung" items={[
        { to: '/raeume', label: 'Belegung', icon: 'calendar_stats', end: true }, { to: '/raeume/meine', label: 'Meine Buchungen', icon: 'calendar' },
        ...(manager ? [{ to: '/raeume/anfragen', label: 'Anfragen', icon: 'user_check', count: open.data?.items.length ?? 0 }, { to: '/raeume/verwalten', label: 'Räume verwalten', icon: 'door' }] : []),
      ]} />
      <Routes>
        <Route index element={<PlanPage changed={changed} />} />
        <Route path="meine" element={<MinePage changed={changed} />} />
        <Route path="anfragen" element={manager ? <RequestsPage data={open} changed={changed} /> : <Navigate to="/raeume" replace />} />
        <Route path="verwalten" element={manager ? <ManagePage /> : <Navigate to="/raeume" replace />} />
        <Route path="*" element={<EmptyState icon="search" title="Seite nicht gefunden" />} />
      </Routes>
    </>
  );
}

/* ---------------------------------------------------------------- Belegung */
interface Draft { room?: string; from: number; to: number }
function PlanPage({ changed }: { changed: () => void }) {
  const isAdmin = useAuth().hasRole('admin');
  const today = dayKey(Date.now());
  const [view, setView] = useState<'day' | 'week'>('day');
  const [day, setDay] = useState(today);
  const [seats, setSeats] = useState('');
  const [equipment, setEquipment] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [slot, setSlot] = useState<Slot | null>(null);
  const first = view === 'day' ? day : monday(day);
  const days = Array.from({ length: view === 'day' ? 1 : 7 }, (_, i) => addDays(first, i));
  const from = dayStart(first), to = dayStart(addDays(first, days.length));
  const { data, error, reload } = useApi(() => loadRooms(from, to), [from, to]);
  const refresh = () => { reload(); changed(); };
  const rooms = (data?.rooms ?? []).filter((r) => r.active && r.seats >= (Number(seats) || 0) && (!equipment || r.equipment.includes(equipment)));
  const all = (data?.rooms ?? []).filter((r) => r.active);
  const equipments = [...new Set(all.flatMap((r) => r.equipment))].sort((a, b) => a.localeCompare(b, 'de'));
  const slots = (id: string) => (data?.bookings ?? []).filter((b) => b.room_id === id);
  // Zeitachse 7–19 Uhr, erweitert um frühere und spätere Buchungen
  const hour = (h: number) => from + (new Date(`${first}T00:00`).setHours(h) - from);
  const shown = rooms.flatMap((r) => slots(r.id));
  const h0 = Math.min(7, ...shown.map((b) => (ms(b.starts_at) <= from ? 0 : new Date(b.starts_at).getHours())));
  const h1 = Math.max(19, ...shown.map((b) => (ms(b.ends_at) >= to ? 24 : new Date(b.ends_at).getHours() + (new Date(b.ends_at).getMinutes() ? 1 : 0))));
  const move = (n: number) => setDay(addDays(day, n * days.length));
  const label = (b: Slot) => b.title ?? 'Belegt';
  const describe = (b: Slot) => `${label(b)}${b.person && !b.mine ? `, ${b.person}` : ''}, ${fRange(b.starts_at, b.ends_at)}${b.status === 'requested' ? ', wartet auf Freigabe' : ''}`;
  const cls = (b: Slot) => (b.status === 'requested' ? 'requested' : b.mine ? 'out' : 'planned');
  const start = (room: string, t: number) => { const s = Math.max(Math.floor(t / (30 * MIN)) * 30 * MIN, Math.ceil(Date.now() / (30 * MIN)) * 30 * MIN); setDraft({ room, from: s, to: s + HOUR }); };
  const free = () => { const s = first > today ? hour(9) : nextHour(); return { from: s, to: s + HOUR }; };
  return (
    <>
      <Head title="Raumbuchung" text={view === 'day' ? `${fDayShort(day)}${day.slice(0, 4)}: Klick in eine freie Zeit bucht den Raum.` : `Woche ${fDay(days[0]!)} bis ${fDay(days[6]!)}`}>
        <button type="button" className="btn filled" disabled={!all.length} onClick={() => setDraft(free())}><Icon name="add" size={20} /> Raum buchen</button></Head>
      <div className="toolbar">
        <Segmented<'day' | 'week'> label="Zeitraum" value={view} onChange={setView} options={[{ value: 'day', label: 'Tag' }, { value: 'week', label: 'Woche' }]} />
        <span className="row gap-sm date-nav"><button type="button" className="icon-btn" aria-label="Zurück" title="Zurück" onClick={() => move(-1)}><Icon name="back" size={20} /></button>
          <input type="date" className="input" aria-label="Datum" value={day} onChange={(e) => { if (e.target.value) setDay(e.target.value); }} />
          <button type="button" className="icon-btn flip" aria-label="Weiter" title="Weiter" onClick={() => move(1)}><Icon name="back" size={20} /></button>
          <button type="button" className="btn outlined small" disabled={day === today} onClick={() => setDay(today)}>Heute</button></span>
        <input type="number" className="input seats" min={1} max={2000} aria-label="Plätze mindestens" placeholder="Plätze mindestens" value={seats} onChange={(e) => setSeats(e.target.value)} />
        {equipments.length ? <select className="select" aria-label="Ausstattung" value={equipment} onChange={(e) => setEquipment(e.target.value)}><option value="">Jede Ausstattung</option>{equipments.map((x) => <option key={x}>{x}</option>)}</select> : null}
      </div>
      <ErrorBanner error={error} />
      {!data ? (error ? null : <ListSkeleton rows={4} />) : !rooms.length ? (
        <EmptyState icon="door" title={all.length ? 'Kein Raum passt zu diesen Filtern' : 'Noch keine Räume angelegt'}>{!all.length && isAdmin ? <Link className="btn filled" to="/raeume/verwalten">Räume anlegen</Link> : null}</EmptyState>
      ) : view === 'day' ? <>
        <Plan label={`Belegung der Räume am ${fDay(day)}, seitlich scrollbar`} corner="Raum" from={hour(h0)} to={hour(h1)}
          ticks={Array.from({ length: h1 - h0 }, (_, i) => ({ key: String(h0 + i), label: `${h0 + i}` }))}
          rows={rooms.map((r) => ({ key: r.id, head: <RoomHead r={r} />, pickLabel: `Freie Zeit anklicken, um „${r.name}“ zu buchen`, onPick: (t) => { if (t > Date.now() - 30 * MIN) start(r.id, t); },
            bars: slots(r.id).map((b) => ({ key: b.id, from: ms(b.starts_at), to: ms(b.ends_at), cls: isOver(b) && !b.mine ? 'done' : cls(b), label: label(b), title: describe(b), onClick: b.title === null ? undefined : () => setSlot(b) })) }))} />
        <RoomLegend />
      </> : <>
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Belegung der Woche, seitlich scrollbar"><table className="data week-plan">
          <thead><tr><th scope="col">Raum</th>{days.map((d) => <th key={d} scope="col" className={d === today ? 'today' : ''}>{fDayShort(d)}</th>)}</tr></thead>
          <tbody>{rooms.map((r) => (
            <tr key={r.id}><th scope="row"><RoomHead r={r} /></th>{days.map((d) => {
              const a = dayStart(d), z = dayStart(addDays(d, 1));
              return (
                <td key={d} className={[0, 6].includes(weekday(d)) ? 'we' : ''}>
                  {slots(r.id).filter((b) => ms(b.starts_at) < z && ms(b.ends_at) > a).map((b) => {
                    const when = `${ms(b.starts_at) < a ? '0:00' : time(b.starts_at)}–${ms(b.ends_at) >= z ? '24:00' : time(b.ends_at)}`;
                    const inner = <><strong>{when}</strong> {label(b)}</>;
                    return b.title === null ? <span key={b.id} className={`w-slot g-${cls(b)}`}>{inner}</span> : <button key={b.id} type="button" className={`w-slot g-${cls(b)}`} title={describe(b)} onClick={() => setSlot(b)}>{inner}</button>;
                  })}
                  {z > Date.now() ? <button type="button" className="w-add" aria-label={`${r.name} am ${fDayShort(d)} buchen`} title="Buchen" onClick={() => start(r.id, Math.max(new Date(`${d}T09:00`).getTime(), d === today ? nextHour() : 0))}><Icon name="add" size={16} /></button> : null}
                </td>
              );
            })}</tr>))}</tbody>
        </table></div>
        <RoomLegend />
      </>}
      {draft && data ? <BookingDialog rooms={all} draft={draft} onClose={() => setDraft(null)} onDone={() => { setDraft(null); refresh(); }} /> : null}
      {slot && data ? <SlotDialog b={{ ...slot, title: slot.title ?? '', note: slot.note ?? '', person: slot.person ?? undefined }} mine={slot.mine} rooms={data.rooms} onClose={() => setSlot(null)} onDone={() => { setSlot(null); refresh(); }} /> : null}
    </>
  );
}
const RoomLegend = () => <Legend items={[['out', 'Eigene Buchung'], ['planned', 'Belegt'], ['requested', 'Wartet auf Freigabe'], ['done', 'Vorbei']]} />;
function RoomHead({ r }: { r: Room }) {
  return <span className="g-name" title={[r.equipment.join(', '), r.note].filter(Boolean).join('. ') || undefined}><strong>{r.name}</strong><span className="muted">{roomSpec(r)}</span>{r.equipment.length ? <span className="muted g-equip">{r.equipment.join(', ')}</span> : null}</span>;
}

/* ---------------------------------------------------------------- Buchen und ändern */
interface Editable { /** false: von der Raumverwaltung für diese Person eingetragen */ by_user?: boolean | null; person?: string; id: string; room_id: string; title: string; persons: number | null; note: string; starts_at: string; ends_at: string }
function BookingDialog({ rooms, draft, edit, onClose, onDone }: { rooms: Room[]; draft: Draft; edit?: Editable; onClose: () => void; onDone: () => void }) {
  const snack = useSnackbar();
  const [room, setRoom] = useState(draft.room ?? '');
  const [from, setFrom] = useState(toInput(draft.from));
  const [to, setTo] = useState(toInput(draft.to));
  const ok = !!from && to > from;
  // Belegung des gewählten Zeitraums, damit belegte Räume schon in der Auswahl erkennbar sind
  const busy = useApi(() => (ok && ms(to) - ms(from) < 32 * 24 * HOUR ? loadRooms(ms(from), ms(to)) : Promise.resolve(null)), [from, to]);
  const taken = new Set((busy.data?.bookings ?? []).filter((b) => b.id !== edit?.id).map((b) => b.room_id));
  const r = rooms.find((x) => x.id === room);
  // Verwalter buchen ihre Räume auch für andere; bei einer eigenen Buchung bleibt die Person, wie sie ist
  const forOther = edit ? edit.by_user === false : !!r?.manage;
  const begin = (v: string) => { if (v && ok) setTo(toInput(ms(v) + (ms(to) - ms(from)))); setFrom(v); };
  return (
    <FormDialog wide title={edit ? 'Buchung ändern' : 'Raum buchen'} submit={edit ? 'Speichern' : r?.needs_approval && !r.manage ? 'Anfragen' : 'Buchen'} onClose={onClose} onSubmit={async (f) => {
      must(ok, 'Das Ende muss nach dem Beginn liegen.');
      const body = { room_id: room, title: f['title'], persons: Number(f['persons']) || null, note: f['note'], starts_at: fromInput(from), ends_at: fromInput(to), ...(forOther && f['person'] ? { person: f['person'] } : {}) };
      const res = await (edit ? api.put<{ status: Status }>(`/api/rooms/bookings/${edit.id}`, body) : api.post<{ status: Status }>('/api/rooms/bookings', body));
      snack(res.status === 'requested' ? 'Anfrage gesendet, der Raum ist vorgemerkt' : edit ? 'Buchung gespeichert' : `${r?.name ?? 'Raum'}${forOther && f['person'] ? ` für ${f['person']}` : ''} gebucht`,
        edit ? undefined : res.status === 'requested' ? { kind: 'sent', title: 'Raum angefragt', sub: 'Er ist für Sie vorgemerkt' } : { title: 'Raum gebucht', sub: r?.name });
      onDone();
    }}>
      <div className="form-grid">
        <Field name="from" label="Beginn" type="datetime-local" required value={from} onValue={begin} />
        <Field name="to" label="Ende" type="datetime-local" required value={to} min={from} onValue={setTo} />
        <div className="field span-all"><label htmlFor="rb-room">Raum<span className="req" aria-hidden="true"> *</span></label>
          <select id="rb-room" className="select" required value={room} onChange={(e) => setRoom(e.target.value)}>
            <option value="">Bitte wählen</option>
            {[...rooms].sort((a, b) => Number(taken.has(a.id)) - Number(taken.has(b.id))).map((x) => <option key={x.id} value={x.id} disabled={taken.has(x.id)}>{x.name} ({roomSpec(x)}){taken.has(x.id) ? ' – belegt' : ''}</option>)}
          </select>
          {r ? <span className="supporting">{[taken.has(r.id) ? 'In dieser Zeit schon belegt.' : '', r.equipment.join(', '), r.note, r.needs_approval && !r.manage ? 'Die Buchung muss bestätigt werden.' : ''].filter(Boolean).join(' · ')}</span> : null}</div>
        {forOther ? <Field all name="person" label="Für wen?" required={!!edit} maxLength={120} defaultValue={edit?.person} hint={edit ? 'Name der Person' : 'Name der Person. Leer lassen, wenn Sie selbst buchen.'} /> : null}
        <Field name="title" label="Anlass" required defaultValue={edit?.title} hint="Sehen nur Sie und wer den Raum verwaltet." />
        <Field name="persons" label="Personen" type="number" min={1} max={r?.seats ?? 2000} defaultValue={edit?.persons ?? ''} />
        <Field all name="note" label="Bemerkung" maxLength={500} defaultValue={edit?.note} />
      </div>
    </FormDialog>
  );
}

/** Eigene Buchung oder eine in einem Raum, den man verwaltet: ansehen, ändern, entscheiden, stornieren. */
function SlotDialog({ b, mine, rooms, onClose, onDone }: { b: Editable & { status: Status; person?: string; decision_note?: string; room_name?: string; location?: string }; mine: boolean; rooms?: Room[]; onClose: () => void; onDone: () => void }) {
  const [step, setStep] = useState<'info' | 'edit' | 'cancel' | 'reject'>('info');
  const run = useRun(onDone);
  const list = useApi(() => (rooms ? Promise.resolve(rooms) : loadRooms(ms(b.starts_at), ms(b.ends_at)).then((d) => d.rooms)), []);
  const all = list.data ?? [];
  const manager = !!all.find((r) => r.id === b.room_id)?.manage;
  const name = b.room_name ?? all.find((r) => r.id === b.room_id)?.name ?? '';
  if (step === 'edit') return <BookingDialog rooms={all.filter((r) => r.id === b.room_id || (r.active && (mine || r.manage)))} edit={b} draft={{ room: b.room_id, from: ms(b.starts_at), to: ms(b.ends_at) }} onClose={onClose} onDone={onDone} />;
  if (step === 'cancel' && mine) return <Confirm title="Buchung stornieren?" label="Stornieren" text={`${name}, ${fRange(b.starts_at, b.ends_at)}, wird wieder frei.`} onClose={onClose} onYes={() => run(() => api.post(`/api/rooms/bookings/${b.id}/cancel`), 'Buchung storniert')} />;
  if (step !== 'info') {
    return (
      <FormDialog danger title={step === 'reject' ? 'Anfrage ablehnen' : 'Buchung stornieren?'} submit={step === 'reject' ? 'Ablehnen' : 'Stornieren'} onClose={onClose}
        onSubmit={async (f) => { await api.post(`/api/rooms/bookings/${b.id}/${step}`, { reason: f['reason'] }); await run(async () => undefined, step === 'reject' ? 'Anfrage abgelehnt' : 'Buchung storniert'); }}>
        <Field name="reason" label={b.by_user === false ? 'Grund (freiwillig)' : `Grund (sieht ${b.person ?? 'die anfragende Person'})`} maxLength={300}
          hint={b.by_user === false ? `${b.person} bekommt keine Meldung im Portal. Bitte sagen Sie selbst Bescheid.` : undefined} />
      </FormDialog>
    );
  }
  const live = isLive(b), decide = manager && live && b.status === 'requested';
  return (
    <FormDialog title={b.title || 'Buchung'} onClose={onClose} extra={live ? <>
      <button type="button" className="btn outlined" onClick={() => setStep(decide && !mine ? 'reject' : 'cancel')}>{decide && !mine ? 'Ablehnen' : 'Stornieren'}</button>
      <button type="button" className={`btn ${decide ? 'tonal' : 'filled'}`} disabled={!list.data} onClick={() => setStep('edit')}>Ändern</button>
      {decide ? <button type="button" className="btn filled" onClick={() => void run(() => api.post(`/api/rooms/bookings/${b.id}/approve`), 'Buchung bestätigt', { title: 'Buchung bestätigt', sub: name, quick: true })}>Bestätigen</button> : null}
    </> : null}>
      <div className="row"><Chip tone={isOver(b) && b.status === 'confirmed' ? ['Vorbei', 'neutral'] : STATUS[b.status]} /></div>
      <Kv rows={[['Raum', name], ['Zeit', fRange(b.starts_at, b.ends_at)], [b.by_user === false ? 'Gebucht für' : 'Gebucht von', b.person], ['Personen', b.persons], ['Bemerkung', b.note], ['Hinweis zur Entscheidung', b.decision_note]]} />
      {mine && live ? <CalendarButton entry={{ id: `raum-${b.id}`, title: b.title || name, place: [name, b.location ?? all.find((r) => r.id === b.room_id)?.location].filter(Boolean).join(', '), note: b.note, from: b.starts_at, to: b.ends_at, tentative: b.status === 'requested' }} /> : null}
    </FormDialog>
  );
}

/* ---------------------------------------------------------------- Listen */
function BookingRow({ b, onOpen }: { b: Mine; onOpen: () => void }) {
  return (
    <button type="button" className="list-item" onClick={onOpen}>
      <span className="avatar tone-secondary" aria-hidden="true"><Icon name="door" size={20} /></span>
      <span className="stack"><span className="title-m">{b.title}</span><span className="meta">{b.person ? <span>{b.person}</span> : null}<span>{b.room_name}{b.location ? `, ${b.location}` : ''}</span><span>{fRange(b.starts_at, b.ends_at)}</span>{b.persons ? <span>{b.persons} {b.persons === 1 ? 'Person' : 'Personen'}</span> : null}</span></span>
      <span className="row"><Chip tone={isOver(b) && b.status === 'confirmed' ? ['Vorbei', 'neutral'] : STATUS[b.status]} /><Icon name="chevron" /></span>
    </button>
  );
}
function MinePage({ changed }: { changed: () => void }) {
  const list = useApi(() => api.get<{ items: Mine[] }>('/api/rooms/mine'), []);
  const [open, setOpen] = useState<Mine | null>(null);
  const items = list.data?.items ?? [], live = items.filter(isLive), past = items.filter((b) => !isLive(b));
  const rows = (l: Mine[]) => <div className="list compact">{l.map((b) => <BookingRow key={b.id} b={b} onOpen={() => setOpen(b)} />)}</div>;
  return (
    <>
      <Head title="Meine Raumbuchungen" text="Ändern oder stornieren, solange der Termin nicht vorbei ist."><Link className="btn filled" to="/raeume"><Icon name="add" size={20} /> Raum buchen</Link></Head>
      <ErrorBanner error={list.error} />
      {list.loading && !list.data ? <ListSkeleton rows={3} /> : !items.length ? <EmptyState icon="calendar" title="Noch keine Buchungen" /> : (
        <div className="stack"><Section title="Aktuell" count={live.length} none="Keine kommenden Termine.">{rows(live)}</Section>{past.length ? <Section title="Frühere" count={past.length}>{rows(past)}</Section> : null}</div>
      )}
      {open ? <SlotDialog b={open} mine onClose={() => setOpen(null)} onDone={() => { setOpen(null); list.reload(); changed(); }} /> : null}
    </>
  );
}
function RequestsPage({ data, changed }: { data: { data: { items: Mine[] } | null; error: unknown }; changed: () => void }) {
  const [open, setOpen] = useState<Mine | null>(null);
  const items = data.data?.items;
  return (
    <>
      <Head title="Anfragen" text="Buchungen für Räume, die Sie bestätigen. Die Zeit ist bis zur Entscheidung vorgemerkt." />
      <ErrorBanner error={data.error} />
      {!items ? <ListSkeleton rows={2} /> : items.length ? <div className="list compact">{items.map((b) => <BookingRow key={b.id} b={b} onOpen={() => setOpen(b)} />)}</div> : <EmptyState icon="check" title="Keine offenen Anfragen" />}
      {open ? <SlotDialog b={open} mine={false} onClose={() => setOpen(null)} onDone={() => { setOpen(null); changed(); }} /> : null}
    </>
  );
}

/* ---------------------------------------------------------------- Räume pflegen */
function ManagePage() {
  const [now] = useState(() => Date.now());
  const { data, error, reload } = useApi(() => loadRooms(now, now + HOUR), []);
  const [edit, setEdit] = useState<Room | 'new' | null>(null);
  const isAdmin = useAuth().hasRole('admin');
  const rooms = data?.rooms.filter((r) => r.manage) ?? [];
  return (
    <>
      <Head title="Räume verwalten" text={isAdmin ? 'Welche Räume es gibt, wer sie verwaltet und ob Buchungen bestätigt werden müssen.' : 'Räume, die Ihnen zugewiesen sind.'}>{isAdmin ? <button type="button" className="btn filled" onClick={() => setEdit('new')}><Icon name="add" size={20} /> Raum anlegen</button> : null}</Head>
      <ErrorBanner error={error} />
      {!data ? (error ? null : <ListSkeleton rows={3} />) : rooms.length ? (
        <ul className="v-cards">{rooms.map((r) => (
          <li key={r.id}><button type="button" className="card room-card" onClick={() => setEdit(r)} aria-label={`${r.name} bearbeiten`}>
            <span className="row between"><strong className="title-m">{r.name}</strong><Icon name="edit" size={18} /></span><span className="body-m muted">{roomSpec(r)}</span>
            {r.equipment.length ? <span className="row gap-sm">{r.equipment.map((x) => <span key={x} className="chip tone-neutral">{x}</span>)}</span> : null}
            <span className="row gap-sm">{r.active ? null : <Chip tone={['Nicht buchbar', 'error']} />}<Chip tone={r.needs_approval ? ['Mit Freigabe', 'warning'] : ['Sofort gebucht', 'success']} /></span>
            {r.managers ? <span className="body-s muted">Verwaltung: {r.managers.map((p) => p.name).join(', ') || 'Administration'}</span> : null}</button></li>))}</ul>
      ) : <EmptyState icon="door" title={isAdmin ? 'Noch keine Räume' : 'Ihnen ist noch kein Raum zugewiesen'}>{isAdmin ? null : 'Räume weist Ihnen die Administration zu.'}</EmptyState>}
      {edit ? <RoomDialog room={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload(); }} /> : null}
    </>
  );
}
function RoomDialog({ room, onClose, onDone }: { room?: Room; onClose: () => void; onDone: () => void }) {
  const snack = useSnackbar();
  const isAdmin = useAuth().hasRole('admin');
  const [drop, setDrop] = useState(false);
  const [managers, setManagers] = useState(room?.managers ?? []);
  if (drop && room) return <Confirm title="Raum löschen?" label="Löschen" text={`„${room.name}“ wird endgültig gelöscht. Das geht nur, solange es keine Buchungen gibt.`} onClose={onClose} onYes={async () => { await api.post(`/api/rooms/list/${room.id}/delete`); snack(`${room.name} gelöscht`); onDone(); }} />;
  return (
    <FormDialog wide title={room ? 'Raum bearbeiten' : 'Raum anlegen'} submit="Speichern" onClose={onClose}
      extra={room && isAdmin ? <button type="button" className="btn text danger-text" onClick={() => setDrop(true)}>Löschen</button> : null}
      onSubmit={async (f) => {
        const body = { name: f['name'], location: f['location'], seats: Number(f['seats']), equipment: [...new Set(f['equipment']!.split(',').map((x) => x.trim()).filter(Boolean))], note: f['note'], needs_approval: f['approval'] === '1', active: f['active'] === '1', ...(isAdmin ? { managers: managers.map((p) => p.sub) } : {}) };
        await (room ? api.put(`/api/rooms/list/${room.id}`, body) : api.post('/api/rooms/list', body));
        snack(`${body.name} gespeichert`); onDone();
      }}>
      <div className="form-grid">
        <Field name="name" label="Name" required maxLength={80} defaultValue={room?.name} />
        <Field name="location" label="Ort" defaultValue={room?.location} hint="z. B. Gebäude A, 2. Stock" />
        <Field name="seats" label="Plätze" type="number" required min={1} max={2000} defaultValue={room?.seats ?? 8} />
        <Field name="equipment" label="Ausstattung" maxLength={400} defaultValue={room?.equipment.join(', ')} hint="Mit Komma trennen, z. B. Beamer, Whiteboard" />
        <Field all name="note" label="Hinweis für alle, die buchen" maxLength={500} defaultValue={room?.note} />
        <div className="span-all stack gap-sm">
          <Check name="approval" label="Buchungen müssen bestätigt werden" defaultChecked={room?.needs_approval} />
          <Check name="active" label="Buchbar" defaultChecked={room?.active ?? true} />
        </div>
        {isAdmin ? <PeoplePicker label="Verwaltet von" value={managers} onChange={setManagers}
          hint="Diese Personen bestätigen, ändern und stornieren Buchungen dieses Raums und pflegen seine Angaben. Sie bekommen dafür die Rolle Raumverwalter. Ohne Auswahl macht das die Administration." /> : null}
      </div>
    </FormDialog>
  );
}
