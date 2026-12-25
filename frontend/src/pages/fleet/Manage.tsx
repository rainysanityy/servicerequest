import { useState, type ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../../api/client';
import { Confirm, DropZone, Photo } from '../../components/forms';
import { Icon } from '../../components/Icon';
import { Legend, Plan } from '../../components/Plan';
import { EmptyState, Segmented } from '../../components/ui';
import { addDays, dayKey, dayStart, fDay, fRange, fWhen, ms, weekday, WD } from '../../util/when';
import {
  barEnd, BLOCK_STATE, blockEnd, blockState, canEditDocs, daysTo, isLate, isOpen, isVoid, km, needsKm, todos, TRIP_STEPS, tripStart, tripStep, tripTone, tripWaiting, TYPE_OPTIONS, TYPES, VEHICLE_STATE,
  type FileInfo, type Trip, type Vehicle, type VehicleState,
} from './model';
import { BlockRow, byStart, Chip, DamageRow, DueChip, FileRow, Head, Kv, Plate, Section, TripRow, upload, useFleet, VehicleCard, VehiclePhoto, VehicleRow, type DialogKind } from './shared';

const useSearch = () => {
  const [q, setQ] = useState('');
  const match = (...parts: string[]) => parts.join(' ').toLowerCase().includes(q.trim().toLowerCase());
  const box = (label: string) => <div className="search"><Icon name="search" /><input className="input" type="search" maxLength={100} value={q} aria-label={label} placeholder={label} onChange={(e) => setQ(e.target.value)} /></div>;
  return { match, box };
};
function Btn({ d, icon, tone = 'tonal', small, children }: { d: DialogKind; icon?: string; tone?: string; small?: boolean; children: ReactNode }) {
  const { open } = useFleet();
  return <button type="button" className={`btn ${tone}${small ? ' small' : ''}`} onClick={() => open(d)}>{icon ? <Icon name={icon} size={small ? 18 : 20} /> : null} {children}</button>;
}
function Tile({ to, value, label, icon, tone = '', active }: { to: string; value: number; label: string; icon: string; tone?: string; active?: boolean }) {
  return (
    <Link to={to} className={`queue-tile ${tone}${value ? '' : ' empty'}${active ? ' active' : ''}`} aria-current={active ? 'true' : undefined}>
      <span className="queue-tile-icon" aria-hidden="true"><Icon name={icon} size={18} /></span><span className="queue-tile-value">{value}</span><span className="queue-tile-label">{label}</span>
    </Link>
  );
}
const STATE_TILES: [VehicleState, string, string, string][] = [['free', 'Verfügbar', 'key', ''], ['out', 'Unterwegs', 'steering', ''], ['late', 'Rückgabe überfällig', 'alarm', 'tone-warning'], ['blocked', 'Gesperrt', 'lock', 'tone-critical']];

export function FleetHome() {
  const { fleet, open } = useFleet();
  const [all, setAll] = useState(false);
  const count = (s: VehicleState) => fleet.active.filter((v) => fleet.state(v.id) === s).length;
  const td = todos(fleet);
  const outs = fleet.trips.filter((t) => t.status === 'out').sort((a, b) => ms(a.ends_at) - ms(b.ends_at));
  const limit = dayStart(addDays(dayKey(Date.now()), 3));
  const next = fleet.trips.filter((t) => t.status === 'planned' && ms(t.starts_at) < limit).sort(byStart);
  const blocks = fleet.blocks.filter((b) => blockState(b) !== 'done').sort(byStart);
  const damages = fleet.damages.filter((x) => x.status !== 'behoben').length;
  return (
    <>
      <Head title="Fuhrpark im Überblick" text="Was heute ansteht und wer welches Fahrzeug hat."><Btn d={{ kind: 'newDamage' }} icon="car_crash">Schaden melden</Btn><Btn d={{ kind: 'trip' }} icon="add" tone="filled">Neuer Fahrauftrag</Btn></Head>
      {!fleet.vehicles.length ? <div className="card"><EmptyState icon="garage" title="Noch keine Fahrzeuge"><p className="muted">Legen Sie zuerst den Bestand an, danach können alle buchen.</p><Btn d={{ kind: 'vehicle' }} icon="add" tone="filled">Fahrzeug anlegen</Btn></EmptyState></div> : <>
        {td.length ? (
          <div className="todo">
            {td.slice(0, all ? undefined : 3).map((x) => (
              <div key={x.title} className={`todo-card${x.crit ? ' crit' : ''}`}><Icon name={x.icon} /><div className="todo-text"><strong>{x.title}</strong><span className="body-m muted">{x.text}</span></div><Link className="btn filled small" to={x.to}>{x.label}</Link></div>
            ))}
            {td.length > 3 && !all ? <div><button type="button" className="btn text small" onClick={() => setAll(true)}>{td.length - 3} weitere anzeigen</button></div> : null}
          </div>
        ) : null}
        <div className="queue-tiles">
          {STATE_TILES.map(([s, l, icon, tone]) => <Tile key={s} to={`/fahrzeuge/bestand?stand=${s}`} value={count(s)} label={l} icon={icon} tone={tone} />)}
          <Tile to="/fahrzeuge/schaeden" value={damages} label="Offene Schäden" icon="car_crash" tone="tone-warning" />
        </div>
        <div className="fleet-grid">
          <Section title="Wer hat gerade welches Fahrzeug" count={outs.length} none="Alle Fahrzeuge sind da."><div className="list compact">{outs.map((t) => <TripRow key={t.id} t={t} />)}</div></Section>
          <Section title="Nächste Fahrten" count={next.length} none="In den nächsten drei Tagen ist nichts geplant." link={<Link className="btn text small" to="/fahrzeuge/auftraege">Alle Fahraufträge <Icon name="chevron" size={18} /></Link>}>
            <div className="list compact">{next.map((t) => <TripRow key={t.id} t={t} />)}</div></Section>
          <aside className="stack">
            <section className="card"><h2 className="title-m mt-0 mb-0">Gesperrte Fahrzeuge</h2>
              <ul className="side-list">{blocks.length ? blocks.map((b) => (
                <li key={b.id}><button type="button" className="side-link" onClick={() => open({ kind: 'block', id: b.id })}><span><strong>{fleet.vehicle(b.vehicle_id).plate}</strong> {b.reason}<small>{fRange(b.starts_at, b.ends_at)}</small></span><Chip tone={BLOCK_STATE[blockState(b)]} /></button></li>)) : <li className="muted body-m">Keine Sperren</li>}</ul></section>
            <section className="card"><h2 className="title-m mt-0 mb-0">Prüftermine in 30 Tagen</h2>
              <ul className="side-list">{fleet.dues.length ? fleet.dues.map((x) => (
                <li key={x.v.id + x.kind}><Link className="side-link" to={`/fahrzeuge/bestand/${x.v.id}`}><span><strong>{x.v.plate}</strong> {x.kind}<small>{fDay(x.day)}</small></span><DueChip n={x.n} /></Link></li>)) : <li className="muted body-m">Keine Termine</li>}</ul></section>
          </aside>
        </div>
      </>}
    </>
  );
}

export function VehiclesPage() {
  const { fleet } = useFleet();
  const [params] = useSearchParams();
  const stand = params.get('stand') ?? 'all';
  const [view, setView] = useState<'list' | 'cards'>('list');
  const [type, setType] = useState('');
  const { match, box } = useSearch();
  const inState = (v: Vehicle, s: string) => (s === 'gone' ? !v.active : v.active && (s === 'all' || fleet.state(v.id) === s));
  const list = fleet.vehicles.filter((v) => inState(v, stand) && (!type || v.type === type) && match(v.plate, v.name, v.place, fleet.outTrip(v.id)?.driver_name ?? ''));
  const gone = fleet.vehicles.length - fleet.active.length;
  return (
    <>
      <Head title="Bestand" text="Fahrzeuge, Stellplatz und aktueller Stand."><Btn d={{ kind: 'vehicle' }} icon="add" tone="filled">Fahrzeug anlegen</Btn></Head>
      <div className="queue-tiles">
        <Tile to="?" value={fleet.active.length} label="Alle" icon="garage" active={stand === 'all'} />
        {STATE_TILES.map(([s, l, icon, tone]) => <Tile key={s} to={`?stand=${s}`} value={fleet.active.filter((v) => inState(v, s)).length} label={l} icon={icon} tone={tone} active={stand === s} />)}
        {gone ? <Tile to="?stand=gone" value={gone} label="Ausgemustert" icon="history" active={stand === 'gone'} /> : null}
      </div>
      <div className="toolbar">
        <Segmented label="Ansicht" value={view} onChange={setView} options={[{ value: 'list', label: 'Liste' }, { value: 'cards', label: 'Bilder' }]} />
        {box('Kennzeichen, Fahrzeug oder Person')}
        <select className="select" aria-label="Fahrzeugart" value={type} onChange={(e) => setType(e.target.value)}><option value="">Alle Arten</option>{TYPE_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      </div>
      {!list.length ? <EmptyState icon="search" title={fleet.vehicles.length ? 'Keine Fahrzeuge für diese Filter' : 'Noch keine Fahrzeuge'} />
        : view === 'cards' ? <ul className="v-cards">{list.map((v) => <VehicleCard key={v.id} v={v} />)}</ul> : <div className="list compact two-cols">{list.map((v) => <VehicleRow key={v.id} v={v} />)}</div>}
    </>
  );
}

function Gallery({ v }: { v: Vehicle }) {
  const { open, run } = useFleet();
  const [busy, setBusy] = useState(false);
  const [drop, setDrop] = useState<FileInfo | null>(null);
  const add = (files: File[]) => { setBusy(true); void run(() => upload('vehicle', v.id, files, 'photo'), files.length === 1 ? 'Bild hochgeladen' : `${files.length} Bilder hochgeladen`).finally(() => setBusy(false)); };
  const cover = v.files[0];
  return (
    <section className="card stack"><h2 className="title-m mt-0 mb-0">Bilder</h2>
      {cover ? <button type="button" className="v-main" aria-label="Titelbild groß ansehen" onClick={() => open({ kind: 'view', file: cover })}><VehiclePhoto v={v} className="v-photo" /></button> : <VehiclePhoto v={v} className="v-photo" />}
      {v.files.length ? <ul className="v-grid">{v.files.map((p, i) => (
        <li key={p.id}><button type="button" className="v-main" aria-label={`Bild ${i + 1} groß ansehen`} onClick={() => open({ kind: 'view', file: p })}><Photo id={p.id} icon="camera" className="v-photo" /></button>
          <span className="v-tools">{i ? <button type="button" className="icon-btn" title="Als Titelbild" aria-label={`Bild ${i + 1} als Titelbild`} onClick={() => void run(() => api.post(`/api/fleet/files/${p.id}/cover`), 'Titelbild geändert')}><Icon name="star" size={18} /></button> : <span className="v-title">Titelbild</span>}
            <button type="button" className="icon-btn" title="Entfernen" aria-label={`Bild ${i + 1} entfernen`} onClick={() => setDrop(p)}><Icon name="delete" size={18} /></button></span></li>))}</ul> : null}
      {v.files.length < 8 ? <DropZone kind="photo" busy={busy} label={v.files.length ? 'Weitere Bilder hochladen' : 'Bilder hochladen'} onFiles={add} /> : null}
      {drop ? <Confirm title="Bild entfernen?" text={`Das Bild wird bei ${v.plate} gelöscht.`} label="Entfernen" onClose={() => setDrop(null)} onYes={async () => { setDrop(null); await run(() => api.post(`/api/fleet/files/${drop.id}/delete`), 'Bild entfernt'); }} /> : null}
    </section>
  );
}

export function VehiclePage() {
  const { id = '' } = useParams();
  const { fleet, open } = useFleet();
  const v = fleet.vehicles.find((x) => x.id === id);
  if (!v) return <EmptyState icon="search" title="Fahrzeug nicht gefunden"><Link className="btn tonal" to="/fahrzeuge/bestand">Zum Bestand</Link></EmptyState>;
  const t = fleet.outTrip(id), b = fleet.activeBlock(id);
  const planned = fleet.trips.filter((x) => x.vehicle_id === id && canEditDocs(x)).sort(byStart);
  const blocks = fleet.blocks.filter((x) => x.vehicle_id === id && blockState(x) !== 'done'), damages = fleet.openDamages(id);
  const due = (d: string | null) => (d ? <>{fDay(d)} {daysTo(d) <= 30 ? <DueChip n={daysTo(d)} /> : null}</> : '');
  const events: { at: number; icon: string; text: ReactNode }[] = [];
  const add = (at: string | number | null, icon: string, text: ReactNode) => { if (at !== null && Number.isFinite(ms(at))) events.push({ at: ms(at), icon, text }); };
  for (const x of fleet.trips) if (x.vehicle_id === id) {
    const link = <Link to={`/fahrzeuge/auftraege/${x.id}`}>{x.number}</Link>;
    add(x.issued_at, 'key', <>Ausgegeben an {x.driver_name} ({link})</>);
    add(x.returned_at, 'check', <>Zurück von {x.driver_name} ({link}){(x.km_in ?? 0) > (x.km_out ?? 0) ? `, ${km(x.km_in! - x.km_out!)} gefahren` : ''}</>);
  }
  for (const x of fleet.damages) if (x.vehicle_id === id) { add(x.found_at, 'car_crash', `Schaden ${x.number}: ${x.description}`); add(x.done_at, 'repair', `Schaden ${x.number} behoben`); }
  for (const x of fleet.blocks) if (x.vehicle_id === id && ms(x.starts_at) <= Date.now()) { add(x.starts_at, 'lock', `Gesperrt: ${x.reason}`); if (blockState(x) === 'done') add(blockEnd(x), 'lock_open', `Sperre ${x.number} beendet`); }
  events.sort((x, y) => y.at - x.at);
  return (
    <>
      <Head back={{ to: '/fahrzeuge/bestand', label: 'Bestand' }} text={[TYPES[v.type]?.[0], v.place].filter(Boolean).join(' · ')}
        title={<><div className="row"><Plate v={v} /><Chip tone={v.active ? VEHICLE_STATE[fleet.state(id)] : ['Ausgemustert', 'neutral']} />{t && b ? <Chip tone={VEHICLE_STATE.blocked} /> : null}</div><h1 className="headline-l">{v.name}</h1></>}>
        {v.active ? <><Btn d={{ kind: 'newBlock', vehicle: id }} icon="lock">Sperren</Btn><Btn d={{ kind: 'newDamage', vehicle: id }} icon="car_crash">Schaden melden</Btn><Btn d={{ kind: 'trip', vehicle: id }} icon="add" tone="filled">Fahrauftrag</Btn></> : null}
      </Head>
      {t ? <div className={`banner ${isLate(t) ? 'tone-error' : 'tone-primary'} mb-16`}><Icon name="steering" /><div className="todo-text"><strong>{t.driver_name} hat das Fahrzeug seit {fWhen(t.issued_at!)}</strong><span className="body-m">Ziel {t.dest}, Rückgabe {isLate(t) ? 'war fällig ' : ''}{fWhen(t.ends_at)}</span></div><Link className="btn tonal small" to={`/fahrzeuge/auftraege/${t.id}`}>{t.number}</Link></div> : null}
      {b ? <div className="banner tone-error mb-16"><Icon name="lock" /><div className="todo-text"><strong>Gesperrt: {b.reason}, {b.ends_at ? `bis ${fWhen(b.ends_at)}` : 'bis auf Weiteres'}</strong><span className="body-m">{b.note}</span></div><button type="button" className="btn tonal small" onClick={() => open({ kind: 'block', id: b.id })}>Sperre öffnen</button></div> : null}
      <div className="split"><div className="stack">
        <Section title="Geplante Fahrten" count={planned.length} none="Keine Fahrten geplant."><div className="list compact">{planned.map((x) => <TripRow key={x.id} t={x} />)}</div></Section>
        <Section title="Offene Schäden" count={damages.length} none="Keine offenen Schäden."><div className="list compact">{damages.map((x) => <DamageRow key={x.id} x={x} />)}</div></Section>
        <Section title="Sperren" count={blocks.length} none="Keine aktuellen oder geplanten Sperren."><div className="list compact">{blocks.map((x) => <BlockRow key={x.id} b={x} />)}</div></Section>
      </div>
      <aside className="stack">
        <Gallery v={v} />
        <section className="card stack"><div className="row between"><h2 className="title-m mt-0 mb-0">Fahrzeugdaten</h2><Btn d={{ kind: 'vehicle', id }} icon="edit" tone="text" small>Bearbeiten</Btn></div>
          <Kv rows={[['Kennzeichen', v.plate], ['Schlüssel', v.key_no], ['Antrieb', v.fuel], ['Sitzplätze', v.seats || ''], ['Kilometerstand', needsKm(v) ? km(v.km) : ''], ['HU bis', due(v.hu)], ['UVV bis', due(v.uvv)], ['Stellplatz', v.place], ['Für alle buchbar', v.bookable ? 'ja' : 'nein'], ['Bemerkung', v.note]]} /></section>
        <section className="card"><h2 className="title-m mt-0">Verlauf</h2>{events.length ? <ul className="hist">{events.slice(0, 20).map((e, i) => <li key={i}><span className="tile-icon small tone-secondary"><Icon name={e.icon} size={18} /></span><span>{e.text}<small>{fWhen(e.at)}</small></span></li>)}</ul> : <p className="muted mb-0">Noch keine Einträge.</p>}</section>
      </aside></div>
    </>
  );
}

const TRIP_FILTER: Record<string, [string, (t: Trip) => boolean]> = {
  open: ['Offen', isOpen], requested: ['Anfragen', (t) => t.status === 'requested'], planned: ['Geplant', (t) => t.status === 'planned'], out: ['Unterwegs', (t) => t.status === 'out'],
  closed: ['Abgeschlossen', (t) => !isOpen(t)], all: ['Alle', () => true],
};
export function TripsPage() {
  const { fleet } = useFleet();
  const [f, setF] = useState('open');
  const { match, box } = useSearch();
  const rank = (t: Trip) => ({ requested: 0, out: 1, planned: 2, done: 3, cancelled: 3, rejected: 3 })[t.status];
  const list = fleet.trips.filter((t) => { const v = fleet.vehicle(t.vehicle_id); return TRIP_FILTER[f]![1](t) && match(t.number, t.driver_name, t.unit, t.dest, t.purpose, v.plate, v.name); })
    .sort((a, b) => rank(a) - rank(b) || (rank(a) === 3 ? byStart(b, a) : byStart(a, b)));
  return (
    <>
      <Head title="Fahraufträge" text="Anlegen, PDF hinterlegen, Fahrzeug ausgeben und zurücknehmen."><Btn d={{ kind: 'trip' }} icon="add" tone="filled">Neuer Fahrauftrag</Btn></Head>
      <div className="toolbar"><Segmented label="Stand" value={f} onChange={setF} options={Object.entries(TRIP_FILTER).map(([value, [label]]) => ({ value, label }))} />{box('Nummer, Person, Ziel oder Kennzeichen')}</div>
      {list.length ? <div className="list compact two-cols">{list.map((t) => <TripRow key={t.id} t={t} />)}</div> : <EmptyState icon="ticket" title="Keine Fahraufträge für diese Filter" />}
    </>
  );
}

export function TripPage() {
  const { id = '' } = useParams();
  const { fleet, open, run } = useFleet();
  const [busy, setBusy] = useState(false);
  const [drop, setDrop] = useState<FileInfo | null>(null);
  const t = fleet.trips.find((x) => x.id === id);
  if (!t) return <EmptyState icon="search" title="Fahrauftrag nicht gefunden"><Link className="btn tonal" to="/fahrzeuge/auftraege">Zu den Fahraufträgen</Link></EmptyState>;
  const v = fleet.vehicle(t.vehicle_id), step = tripStep(t);
  const hits = canEditDocs(t) ? fleet.conflicts(v.id, ms(t.starts_at), ms(t.ends_at), id) : [];
  const damages = fleet.damages.filter((x) => x.trip_id === id);
  const add = (files: File[]) => { setBusy(true); void run(() => upload('trip', id, files, 'pdf'), files.length === 1 ? 'PDF hochgeladen' : `${files.length} PDFs hochgeladen`).finally(() => setBusy(false)); };
  return (
    <>
      <Head back={{ to: '/fahrzeuge/auftraege', label: 'Fahraufträge' }} text={`${t.purpose} · ${fRange(t.starts_at, t.ends_at)}`}
        title={<><div className="row"><span className="mono muted">{t.number}</span><Chip tone={tripTone(t)} /></div><h1 className="headline-l">{t.driver_name} nach {t.dest}</h1></>}>
        {t.status === 'requested' ? <><Btn d={{ kind: 'reject', id }} icon="close" tone="outlined">Ablehnen</Btn><Btn d={{ kind: 'trip', id }} icon="edit">Anderes Fahrzeug</Btn>
          <button type="button" className="btn filled" disabled={!!hits.length} onClick={() => void run(() => api.post(`/api/fleet/trips/${id}/approve`), `${t.number} freigegeben`)}><Icon name="check" size={20} /> Freigeben</button></> : null}
        {t.status === 'planned' ? <><Btn d={{ kind: 'cancel', id }} icon="close" tone="outlined">Stornieren</Btn><Btn d={{ kind: 'trip', id }} icon="edit">Bearbeiten</Btn>
          <button type="button" className="btn filled" disabled={!t.files.length} title={t.files.length ? undefined : 'Erst den Fahrauftrag als PDF hochladen'} onClick={() => open({ kind: 'issue', id })}><Icon name="key" size={20} /> Fahrzeug ausgeben</button></> : null}
        {t.status === 'out' ? <><Btn d={{ kind: 'extend', id }} icon="schedule">Verlängern</Btn><Btn d={{ kind: 'return', id }} icon="check" tone="filled">Rückgabe erfassen</Btn></> : null}
      </Head>
      {isVoid(t) ? null : <ol className={`t-steps${tripWaiting(t) ? ' waiting' : ''}`} aria-label="Fortschritt">{TRIP_STEPS.map((l, i) => (
        <li key={l} className={i < step - 1 ? 'done' : i === step - 1 ? 'current' : ''} aria-current={i === step - 1 ? 'step' : undefined}><span className="t-steps-bar" aria-hidden="true" /><span>{i === step - 1 && isLate(t) ? 'Rückgabe überfällig' : i === 0 && t.status === 'requested' ? 'Wartet auf Freigabe' : l}</span></li>))}</ol>}
      {hits.map((h) => <div key={h} className="banner tone-error mb-16"><Icon name="warning" /><div><strong>{v.plate} ist in dieser Zeit belegt:</strong> {h}. Bitte Fahrzeug oder Zeitraum ändern.</div></div>)}
      {t.status === 'planned' && !t.files.length ? <div className="banner tone-warning mb-16"><Icon name="pdf" /><div><strong>Der Fahrauftrag als PDF fehlt noch.</strong> Das Fahrzeug kann erst danach ausgegeben werden.</div></div> : null}
      <div className="split"><div className="stack">
        <section className="card stack"><h2 className="title-l mt-0 mb-0">Dokumente</h2>
          {t.files.length ? <div>{t.files.map((f) => <FileRow key={f.id} f={f} onView={(file) => open({ kind: 'view', file })} onDelete={canEditDocs(t) ? () => setDrop(f) : undefined} />)}</div> : isVoid(t) ? <p className="muted mt-0 mb-0">Keine Dokumente.</p> : null}
          {isVoid(t) ? null : <DropZone kind="pdf" busy={busy} label={t.files.length ? 'Weiteres PDF hochladen' : 'Fahrauftrag als PDF hochladen'} onFiles={add} />}</section>
        {t.issued_at ? <section className="card stack"><h2 className="title-l mt-0 mb-0">Ausgabe und Rückgabe</h2>
          <Kv rows={[['Ausgegeben', fWhen(t.issued_at)], ['Kilometer bei Ausgabe', needsKm(v) ? km(t.km_out) : ''], ['Tank / Ladung', t.tank_out], ['Zurück', t.returned_at ? fWhen(t.returned_at) : 'noch unterwegs'],
            ['Kilometer bei Rückgabe', t.returned_at && needsKm(v) ? `${km(t.km_in)} (${km((t.km_in ?? 0) - (t.km_out ?? 0))} gefahren)` : ''], ['Tank / Ladung bei Rückgabe', t.tank_in], ['Bemerkung', t.return_note]]} /></section> : null}
        {damages.length ? <Section title="Schäden zu dieser Fahrt" count={damages.length}><div className="list compact">{damages.map((x) => <DamageRow key={x.id} x={x} />)}</div></Section> : null}
      </div>
      <aside className="stack"><section className="card stack"><h2 className="title-m mt-0 mb-0">Übersicht</h2>
        <VehiclePhoto v={v} className="v-photo" />
        <Kv rows={[['Fahrzeug', <Link key="v" to={`/fahrzeuge/bestand/${v.id}`}>{v.plate} · {v.name}</Link>], ['Fahrer/in', t.driver_name], ['Bereich', t.unit], ['Ziel', t.dest], ['Zweck', t.purpose], ['Personen', t.persons], ['Abfahrt', fWhen(t.starts_at)], ['Rückgabe', fWhen(t.ends_at)],
          ['Schlüssel', v.key_no], [t.by_user ? 'Angefragt' : 'Angelegt', fWhen(t.created_at)], ['Grund', t.decision_note], ['Bemerkung', t.note]]} /></section></aside></div>
      {drop ? <Confirm title="Dokument entfernen?" text={`„${drop.name}“ wird aus ${t.number} entfernt.`} label="Entfernen" onClose={() => setDrop(null)} onYes={async () => { setDrop(null); await run(() => api.post(`/api/fleet/files/${drop.id}/delete`), 'Dokument entfernt'); }} /> : null}
    </>
  );
}

export function PlanPage() {
  const { fleet, open } = useFleet();
  const today = dayKey(Date.now());
  const [start, setStart] = useState(addDays(today, -2));
  const days = Array.from({ length: 14 }, (_, i) => addDays(start, i));
  const a = dayStart(start), z = dayStart(addDays(start, 14));
  const shown = fleet.vehicles.filter((v) => v.active || fleet.trips.some((t) => t.vehicle_id === v.id && !isVoid(t) && tripStart(t) < z && barEnd(t) > a));
  return (
    <>
      <Head title="Belegung" text={`${fDay(start)} bis ${fDay(days[13]!)}: Fahrten und Sperren je Fahrzeug.`}>
        <button type="button" className="btn outlined" onClick={() => setStart(addDays(start, -7))}>Woche zurück</button><button type="button" className="btn outlined" onClick={() => setStart(addDays(today, -2))}>Heute</button><button type="button" className="btn outlined" onClick={() => setStart(addDays(start, 7))}>Woche vor</button></Head>
      <Plan label="Belegungsplan der Fahrzeuge, seitlich scrollbar" corner="Fahrzeug" from={a} to={z}
        ticks={days.map((d) => ({ key: d, cls: `${[0, 6].includes(weekday(d)) ? 'we' : ''}${d === today ? ' today' : ''}`, label: <>{WD[weekday(d)]}<br />{d.slice(8)}.{d.slice(5, 7)}.</> }))}
        rows={shown.map((v) => ({ key: v.id, head: <Link className="g-name" to={`/fahrzeuge/bestand/${v.id}`}><Plate v={v} /><span>{v.name}</span></Link>, bars: [
          ...fleet.blocks.filter((b) => b.vehicle_id === v.id && blockEnd(b) > ms(b.starts_at)).map((b) => ({ key: b.id, from: ms(b.starts_at), to: blockEnd(b), cls: 'block', label: b.reason, title: `Gesperrt: ${b.reason}, ${fRange(b.starts_at, b.lifted_at ?? b.ends_at)}`, onClick: () => open({ kind: 'block', id: b.id }) })),
          ...fleet.trips.filter((t) => t.vehicle_id === v.id && !isVoid(t)).map((t) => ({ key: t.id, from: tripStart(t), to: barEnd(t), cls: isLate(t) ? 'late' : t.status, label: t.driver_name, title: `${t.number}: ${t.driver_name}, ${t.dest}, ${fRange(tripStart(t), t.returned_at ?? t.ends_at)}`, href: `/fahrzeuge/auftraege/${t.id}` })),
        ] }))} />
      <Legend items={[['requested', 'Angefragt'], ['planned', 'Geplant'], ['out', 'Unterwegs'], ['late', 'Rückgabe überfällig'], ['done', 'Abgeschlossen'], ['block', 'Gesperrt']]} />
    </>
  );
}

type OpenFilter = 'open' | 'closed' | 'all';
export function DamagesPage() {
  const { fleet } = useFleet();
  const [f, setF] = useState<OpenFilter>('open');
  const { match, box } = useSearch();
  const list = fleet.damages.filter((x) => { const v = fleet.vehicle(x.vehicle_id); return (f === 'all' || (f === 'open') === (x.status !== 'behoben')) && match(x.number, x.description, x.reported_by, x.place, v.plate, v.name); });
  return (
    <>
      <Head title="Schäden" text="Melden, mit Fotos dokumentieren und bis zur Reparatur verfolgen."><Btn d={{ kind: 'newDamage' }} icon="add" tone="filled">Schaden melden</Btn></Head>
      <div className="toolbar"><Segmented<OpenFilter> label="Stand" value={f} onChange={setF} options={[{ value: 'open', label: 'Offen' }, { value: 'closed', label: 'Behoben' }, { value: 'all', label: 'Alle' }]} />{box('Nummer, Beschreibung oder Kennzeichen')}</div>
      {list.length ? <div className="list compact two-cols">{list.map((x) => <DamageRow key={x.id} x={x} />)}</div> : <EmptyState icon="check" title="Keine Schäden für diese Filter" />}
    </>
  );
}
export function BlocksPage() {
  const { fleet } = useFleet();
  const [f, setF] = useState<OpenFilter>('open');
  const { match, box } = useSearch();
  const list = fleet.blocks.filter((b) => { const v = fleet.vehicle(b.vehicle_id); return (f === 'all' || (f === 'open') === (blockState(b) !== 'done')) && match(b.number, b.reason, b.note, v.plate, v.name); }).sort(byStart);
  return (
    <>
      <Head title="Sperren" text="Wann welches Fahrzeug nicht verfügbar ist und warum."><Btn d={{ kind: 'newBlock' }} icon="add" tone="filled">Fahrzeug sperren</Btn></Head>
      <div className="toolbar"><Segmented<OpenFilter> label="Stand" value={f} onChange={setF} options={[{ value: 'open', label: 'Aktuell und geplant' }, { value: 'closed', label: 'Beendet' }, { value: 'all', label: 'Alle' }]} />{box('Nummer, Grund oder Kennzeichen')}</div>
      {list.length ? <div className="list compact two-cols">{list.map((b) => <BlockRow key={b.id} b={b} />)}</div> : <EmptyState icon="lock_open" title="Keine Sperren für diese Filter" />}
    </>
  );
}
