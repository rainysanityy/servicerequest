import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../../api/client';
import { useAuth } from '../../auth/AuthProvider';
import { Confirm, DropZone, Field, FormDialog, must, Photo, prepareFiles } from '../../components/forms';
import { Icon } from '../../components/Icon';
import { EmptyState, ErrorBanner, ListSkeleton, useApi, useSnackbar } from '../../components/ui';
import { addDays, dayKey, fRange, fromInput, fWhen, ms, toInput } from '../../util/when';
import { canEditDocs, isLate, isOpen, isVoid, MY_STEPS, myStep, myTone, spec, TYPE_OPTIONS, TYPES, type FileInfo, type FreeVehicle, type MyTrip } from './model';
import { Chip, FileRow, Head, ImageDialog, Kv, Progress, Section, sendFiles, upload, useRun } from './shared';

/** Fahrzeug suchen und anfragen. Zeigt bewusst nur frei oder nicht frei, nie warum. */
export function BookPage() {
  const { me } = useAuth();
  const [s, setS] = useState(() => { const d = addDays(dayKey(Date.now()), 1); return { from: `${d}T08:00`, to: `${d}T16:00`, seats: '', type: '' }; });
  const [query, setQuery] = useState(s);
  const [book, setBook] = useState<FreeVehicle | null>(null);
  useEffect(() => { const t = window.setTimeout(() => setQuery(s), 250); return () => window.clearTimeout(t); }, [s]);
  const problem = !query.from || !query.to || query.to <= query.from ? 'Bitte einen Zeitraum wählen, bei dem die Rückgabe nach der Abholung liegt.'
    : ms(query.from) < Date.now() - 300_000 ? 'Die Abholung liegt in der Vergangenheit. Bitte einen späteren Zeitpunkt wählen.' : null;
  const list = useApi(() => (problem ? Promise.resolve({ items: [] as FreeVehicle[] }) : api.get<{ items: FreeVehicle[] }>('/api/fleet/available', { from: fromInput(query.from), to: fromInput(query.to) })), [query.from, query.to]);
  const items = list.data?.items ?? [];
  const fit = items.filter((v) => (!s.type || v.type === s.type) && v.seats >= (Number(s.seats) || 0));
  const free = fit.filter((v) => v.free), busy = fit.filter((v) => !v.free);
  const kinds = TYPE_OPTIONS.filter(([k]) => items.some((v) => v.type === k));
  const jump = (start: string) => { const len = ms(s.to) - ms(s.from); setS({ ...s, from: toInput(start), to: toInput(ms(start) + len) }); window.scrollTo({ top: 0 }); };
  const card = (v: FreeVehicle) => <><Photo id={v.photos[0]} icon={TYPES[v.type]?.[1] ?? 'car'} className="v-photo" /><span className="v-card-body"><strong>{v.name}</strong><span className="body-m muted">{spec(v)}</span></span></>;
  return (
    <>
      <Head title="Fahrzeug buchen" text={`Hallo ${me.name.split(' ')[0]}, wann brauchen Sie ein Fahrzeug?`} />
      <section className="card book-bar" aria-label="Zeitraum und Fahrzeug">
        <Field name="from" label="Abholung" type="datetime-local" value={s.from} onValue={(from) => setS({ ...s, from })} />
        <Field name="to" label="Rückgabe" type="datetime-local" value={s.to} min={s.from} onValue={(to) => setS({ ...s, to })} />
        <Field name="seats" label="Personen mindestens" type="number" min={1} max={100} value={s.seats} onValue={(seats) => setS({ ...s, seats })} />
        <Field name="type" label="Fahrzeugart" options={[['', 'Alle Arten'], ...kinds]} value={s.type} onValue={(type) => setS({ ...s, type })} />
      </section>
      <ErrorBanner error={list.error} />
      {problem ? <div className="banner tone-error" role="alert"><Icon name="warning" /><div>{problem}</div></div> : list.loading && !list.data ? <ListSkeleton rows={3} /> : (
        <div className="stack" aria-live="polite">
          <Section title="Verfügbar" count={free.length} link={<span className="muted body-m">{fRange(query.from, query.to)}</span>}>
            {free.length ? <ul className="v-cards">{free.map((v) => (
              <li key={v.id}><div className="card v-card">{card(v)}<div className="v-card-foot"><button type="button" className="btn filled small" aria-label={`${v.name} buchen`} onClick={() => setBook(v)}>Buchen</button></div></div></li>))}</ul>
              : <EmptyState icon="car" title={items.length ? 'In diesem Zeitraum ist nichts Passendes frei' : 'Zurzeit sind keine Fahrzeuge buchbar'}>{items.length ? <p className="muted">Zeitraum, Fahrzeugart oder Personenzahl ändern.</p> : null}</EmptyState>}
          </Section>
          {busy.length ? <Section title="In diesem Zeitraum nicht verfügbar" count={busy.length}><ul className="v-cards">{busy.map((v) => (
            <li key={v.id}><div className="card v-card v-busy">{card(v)}<div className="v-card-foot">{v.free_from
              ? <button type="button" className="btn tonal small" onClick={() => jump(v.free_from!)}>Frei ab {fWhen(v.free_from)}</button> : <span className="body-m muted">Derzeit nicht buchbar</span>}</div></div></li>))}</ul></Section> : null}
        </div>
      )}
      {book ? <BookDialog v={book} from={query.from} to={query.to} seats={s.seats} onClose={() => { setBook(null); list.reload(); }} /> : null}
    </>
  );
}

function BookDialog({ v, from, to, seats, onClose }: { v: FreeVehicle; from: string; to: string; seats: string; onClose: () => void }) {
  const [pic, setPic] = useState(v.photos[0]);
  const navigate = useNavigate();
  const snack = useSnackbar();
  return (
    <FormDialog wide title={v.name} submit="Buchung anfragen" onClose={onClose} onSubmit={async (f, files) => {
      must(Number(f['persons']) <= v.seats, `Dieses Fahrzeug hat nur ${v.seats} Sitze.`);
      const ready = await prepareFiles(files, 'pdf');
      const t = await api.post<{ id: string; number: string }>('/api/fleet/requests', { vehicle_id: v.id, starts_at: fromInput(from), ends_at: fromInput(to), dest: f['dest'], purpose: f['purpose'], persons: Number(f['persons']), note: f['note'] });
      const failed = await sendFiles('trip', t.id, ready).then(() => false, () => true);
      navigate('/fahrzeuge/meine');
      snack(failed ? `${t.number} ist angefragt, aber das PDF kam nicht an. Bitte unter „Meine Buchungen“ noch einmal hochladen.` : `${t.number} angefragt`, failed);
    }}>
      <Photo id={pic} icon={TYPES[v.type]?.[1] ?? 'car'} className="v-photo" />
      {v.photos.length > 1 ? <div className="v-pick">{v.photos.map((p, i) => <button key={p} type="button" className="v-main" aria-label={`Bild ${i + 1} zeigen`} aria-pressed={p === pic} onClick={() => setPic(p)}><Photo id={p} icon="car" className="v-thumb" /></button>)}</div> : null}
      <div><strong>{fRange(from, to)}</strong><br /><span className="body-m muted">{spec(v)}</span></div>
      <div className="form-grid">
        <Field name="dest" label="Ziel" required />
        <Field name="purpose" label="Zweck" required />
        <Field name="persons" label="Personen im Fahrzeug" type="number" required min={1} max={100} defaultValue={seats || 1} />
        <Field name="note" label="Bemerkung" maxLength={500} />
        <div className="span-all"><DropZone kind="pdf" label="Fahrauftrag als PDF hochladen (auch später möglich)" /></div>
      </div>
      <p className="muted body-m mt-0 mb-0">Die KFZ-Stelle prüft die Anfrage. Bis dahin ist das Fahrzeug für Sie vorgemerkt.</p>
    </FormDialog>
  );
}

export function MyTripsPage() {
  const list = useApi(() => api.get<{ items: MyTrip[] }>('/api/fleet/mine'), []);
  const [openId, setOpenId] = useState<string | null>(null);
  const items = list.data?.items ?? [];
  const row = (t: MyTrip) => (
    <button key={t.id} type="button" className="list-item" onClick={() => setOpenId(t.id)}>
      <Photo id={t.photo} icon={TYPES[t.type]?.[1] ?? 'car'} className="v-thumb" />
      <span className="stack"><span className="title-m">{t.vehicle_name} nach {t.dest}</span>
        <span className="meta"><span className="mono">{t.number}</span><span>{fRange(t.starts_at, t.ends_at)}</span>
          {t.status === 'planned' && !t.files.length ? <span className="sla-chip sla-warn"><Icon name="pdf" size={14} />PDF fehlt noch</span> : null}</span>
        {isVoid(t) ? null : <Progress steps={MY_STEPS} step={myStep(t)} waiting={t.status === 'requested' || isLate(t)} />}</span>
      <span className="row"><Chip tone={myTone(t)} /><Icon name="chevron" /></span>
    </button>
  );
  const current = items.filter(isOpen), past = items.filter((t) => !isOpen(t));
  const open = items.find((t) => t.id === openId);
  return (
    <>
      <Head title="Meine Buchungen" text="Stand der Freigabe, Abholung und Unterlagen."><Link className="btn filled" to="/fahrzeuge/buchen"><Icon name="add" size={20} /> Fahrzeug buchen</Link></Head>
      <ErrorBanner error={list.error} />
      {list.loading && !list.data ? <ListSkeleton rows={3} /> : !items.length ? <EmptyState icon="calendar" title="Noch keine Buchungen" /> : (
        <div className="stack">
          <Section title="Aktuell" count={current.length} none="Keine offenen Buchungen."><div className="list compact">{current.map(row)}</div></Section>
          {past.length ? <Section title="Frühere" count={past.length}><div className="list compact">{past.map(row)}</div></Section> : null}
        </div>
      )}
      {open ? <MyTripDialog t={open} reload={list.reload} onClose={() => setOpenId(null)} /> : null}
    </>
  );
}

function MyTripDialog({ t, reload, onClose }: { t: MyTrip; reload: () => void; onClose: () => void }) {
  const can = canEditDocs(t);
  const run = useRun(reload);
  const [view, setView] = useState<FileInfo | null>(null);
  const [stop, setStop] = useState(false);
  const [busy, setBusy] = useState(false);
  if (stop) {
    return <Confirm title="Buchung stornieren?" text={`${t.vehicle_name}, ${fRange(t.starts_at, t.ends_at)}, wird wieder frei.`} label="Stornieren" onClose={onClose}
      onYes={async () => { await run(() => api.post(`/api/fleet/requests/${t.id}/withdraw`), 'Buchung storniert'); onClose(); }} />;
  }
  return (
    <FormDialog wide title={`${t.vehicle_name} nach ${t.dest}`} onClose={onClose} extra={can ? <button type="button" className="btn outlined" onClick={() => setStop(true)}>Buchung stornieren</button> : null}>
      <div className="row"><span className="mono muted">{t.number}</span><Chip tone={myTone(t)} /></div>
      {t.photo ? <Photo id={t.photo} icon="car" className="v-photo" /> : null}
      {isVoid(t) && t.decision_note ? <div className="banner tone-error"><Icon name="info" /><div><strong>Grund:</strong> {t.decision_note}</div></div> : null}
      {t.status === 'planned' ? <div className="banner tone-success"><Icon name="check" /><div><strong>Freigegeben.</strong> Schlüssel bitte bei der KFZ-Stelle abholen und den Führerschein mitbringen.{t.files.length ? '' : ' Der Fahrauftrag als PDF wird vorher noch gebraucht.'}</div></div> : null}
      <Kv rows={[['Zeitraum', fRange(t.starts_at, t.ends_at)], ['Fahrzeug', `${t.vehicle_name}, ${spec(t)}`], ['Zweck', t.purpose], ['Personen', t.persons], ['Bemerkung', t.note]]} />
      {t.files.length ? <div>{t.files.map((f) => <FileRow key={f.id} f={f} onView={setView} onDelete={can ? () => void run(() => api.post(`/api/fleet/files/${f.id}/delete`), 'Dokument entfernt') : undefined} />)}</div> : null}
      {can ? <DropZone kind="pdf" busy={busy} label={t.files.length ? 'Weiteres PDF hochladen' : 'Fahrauftrag als PDF hochladen'}
        onFiles={(files) => { setBusy(true); void run(() => upload('trip', t.id, files, 'pdf'), 'PDF hochgeladen').finally(() => setBusy(false)); }} /> : null}
      {view ? <ImageDialog file={view} onClose={() => setView(null)} /> : null}
    </FormDialog>
  );
}
