import { createContext, useContext, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '../../api/client';
import { Photo, prepareFiles, type FileKind, type ReadyFile } from '../../components/forms';
import { Icon } from '../../components/Icon';
import type { Win } from '../../components/Success';
import { Dialog, useSnackbar } from '../../components/ui';
import { fRange, fSpan, fWhen, ms } from '../../util/when';
import {
  BLOCK_STATE, blockState, DAMAGE_STATE, dueText, fSize, isLate, isVoid, SEVERITY, spec, TRIP_STEPS, tripStep, tripTone, tripWaiting, TYPES, VEHICLE_STATE,
  type Block, type Damage, type FileInfo, type Fleet, type Tone, type Trip, type Vehicle,
} from './model';

export type DialogKind =
  | { kind: 'trip'; id?: string; vehicle?: string } | { kind: 'issue' | 'return' | 'extend' | 'reject' | 'cancel'; id: string }
  | { kind: 'vehicle'; id?: string } | { kind: 'newDamage'; vehicle?: string; trip?: string } | { kind: 'damage'; id: string }
  | { kind: 'newBlock'; vehicle?: string } | { kind: 'editBlock' | 'block'; id: string } | { kind: 'view'; file: FileInfo };
interface Ctx {
  fleet: Fleet; reload: () => void; open: (d: DialogKind | null) => void;
  /** Aktion ohne eigenes Fenster: ausführen, neu laden, Ergebnis melden */
  run: (fn: () => Promise<unknown>, done: string, win?: Win) => Promise<boolean>;
}
export const FleetCtx = createContext<Ctx | null>(null);
export const useFleet = () => useContext(FleetCtx)!;

export function useRun(reload: () => void) {
  const snack = useSnackbar();
  return async (fn: () => Promise<unknown>, done: string, win?: Win) => {
    try { await fn(); snack(done, win); return true; } catch (e) { snack(e instanceof ApiError ? e.message : 'Das hat nicht geklappt. Bitte erneut versuchen.', true); return false; } finally { reload(); }
  };
}
export async function sendFiles(owner: 'vehicle' | 'trip' | 'damage', id: string, files: ReadyFile[]): Promise<void> {
  for (const f of files) await api.post('/api/fleet/files', { owner, id, ...f });
}
export const upload = async (owner: 'vehicle' | 'trip' | 'damage', id: string, files: File[], kind: FileKind) => sendFiles(owner, id, await prepareFiles(files, kind));

export const Chip = ({ tone: [label, tone] }: { tone: Tone }) => <span className={`chip status tone-${tone}`}>{label}</span>;
export const Plate = ({ v }: { v: Vehicle }) => <span className="plate">{v.plate}</span>;
export const VehiclePhoto = ({ v, className }: { v: Vehicle; className: string }) => <Photo id={v.files[0]?.id} icon={TYPES[v.type]?.[1] ?? 'car'} className={className} />;
export function Progress({ steps, step, waiting }: { steps: string[]; step: number; waiting: boolean }) {
  return (
    <span className={`t-progress${waiting ? ' waiting' : ''}`} role="img" aria-label={`Schritt ${step} von ${steps.length}: ${steps[step - 1]}`}>
      {steps.map((l, i) => <span key={l} className={i < step - 1 ? 'done' : i === step - 1 ? 'done current' : ''} />)}
    </span>
  );
}
export function Head({ title, text, children, back }: { title: ReactNode; text: ReactNode; children?: ReactNode; back?: { to: string; label: string } }) {
  return (
    <>
      {back ? <nav className="breadcrumb" aria-label="Zurück"><Link className="btn text small" to={back.to}><Icon name="back" size={18} /> {back.label}</Link></nav> : null}
      <div className="page-head compact"><div>{typeof title === 'string' ? <h1 className="headline-l">{title}</h1> : title}<p className="muted body-m">{text}</p></div>
        {children ? <div className="row">{children}</div> : null}</div>
    </>
  );
}
export function Kv({ rows }: { rows: [string, ReactNode][] }) {
  return <dl className="kv">{rows.filter(([, v]) => v !== '' && v !== null && v !== undefined && v !== false).map(([k, v]) => <div key={k} className="kv-row"><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}
export function Section({ title, count, link, children, none }: { title: string; count?: number; link?: ReactNode; children?: ReactNode; none?: string }) {
  return (
    <section>
      <div className="section-title compact"><h2 className="title-l">{title}{count === undefined ? null : <span className="count">{count}</span>}</h2>{link}</div>
      {count === 0 && none ? <div className="card muted body-m">{none}</div> : children}
    </section>
  );
}
export const DueChip = ({ kind, n }: { kind?: string; n: number }) => <span className={`sla-chip ${n < 0 ? 'sla-late' : 'sla-warn'}`}>{kind ? <Icon name="calendar" size={14} /> : null}{kind ? `${kind} ` : ''}{dueText(n)}</span>;

export function TripRow({ t }: { t: Trip }) {
  const { fleet } = useFleet();
  const v = fleet.vehicle(t.vehicle_id);
  return (
    <Link className="list-item" to={`/fahrzeuge/auftraege/${t.id}`}>
      <VehiclePhoto v={v} className="v-thumb" />
      <span className="stack"><span className="title-m">{t.driver_name} · {t.dest}</span>
        <span className="meta"><span className="mono">{t.number}</span><Plate v={v} /><span>{v.name}</span>
          {isLate(t) ? <span className="overdue">fällig seit {fSpan(t.ends_at, Date.now())}</span> : <span>{t.status === 'out' ? `zurück ${fWhen(t.ends_at)}` : fRange(t.starts_at, t.ends_at)}</span>}</span>
        {isVoid(t) ? null : <Progress steps={TRIP_STEPS} step={tripStep(t)} waiting={tripWaiting(t)} />}</span>
      <span className="row"><Chip tone={tripTone(t)} /><Icon name="chevron" /></span>
    </Link>
  );
}
export function vehicleNote(fleet: Fleet, v: Vehicle): string {
  const t = fleet.outTrip(v.id), b = fleet.activeBlock(v.id), n = fleet.nextTrip(v.id);
  return t ? `bei ${t.driver_name}, zurück ${fWhen(t.ends_at)}` : b ? `${b.reason}, ${b.ends_at ? `bis ${fWhen(b.ends_at)}` : 'bis auf Weiteres'}` : n ? `nächste Fahrt ${fWhen(n.starts_at)}` : v.place;
}
export function VehicleRow({ v }: { v: Vehicle }) {
  const { fleet } = useFleet();
  const damages = fleet.openDamages(v.id).length, due = fleet.dues.find((x) => x.v.id === v.id);
  return (
    <Link className="list-item" to={`/fahrzeuge/bestand/${v.id}`}>
      <VehiclePhoto v={v} className="v-thumb" />
      <span className="stack"><span className="title-m">{v.name}</span>
        <span className="meta"><Plate v={v} /><span>{TYPES[v.type]?.[0]}</span><span>{vehicleNote(fleet, v)}</span>
          {damages ? <span className="sla-chip sla-warn"><Icon name="car_crash" size={14} />{damages} {damages === 1 ? 'Schaden' : 'Schäden'}</span> : null}
          {fleet.outTrip(v.id) && fleet.activeBlock(v.id) ? <span className="sla-chip sla-late"><Icon name="lock" size={14} />gesperrt</span> : null}
          {due ? <DueChip kind={due.kind} n={due.n} /> : null}
          {v.bookable || !v.active ? null : <span>nicht frei buchbar</span>}</span></span>
      <span className="row"><Chip tone={v.active ? VEHICLE_STATE[fleet.state(v.id)] : ['Ausgemustert', 'neutral']} /><Icon name="chevron" /></span>
    </Link>
  );
}
export function VehicleCard({ v }: { v: Vehicle }) {
  const { fleet } = useFleet();
  return (
    <li><Link className="card v-card" to={`/fahrzeuge/bestand/${v.id}`}><VehiclePhoto v={v} className="v-photo" />
      <span className="v-card-body"><span className="row between"><strong>{v.name}</strong><Plate v={v} /></span><span className="body-m muted">{spec(v)}</span>
        <span className="row between"><Chip tone={v.active ? VEHICLE_STATE[fleet.state(v.id)] : ['Ausgemustert', 'neutral']} /><span className="body-s muted">{vehicleNote(fleet, v)}</span></span></span></Link></li>
  );
}
export function DamageRow({ x }: { x: Damage }) {
  const { fleet, open } = useFleet();
  const v = fleet.vehicle(x.vehicle_id), pic = x.files.find((f) => f.mime !== 'application/pdf');
  return (
    <button type="button" className="list-item" onClick={() => open({ kind: 'damage', id: x.id })}>
      <Photo id={pic?.id} icon="car_crash" className="v-thumb" />
      <span className="stack"><span className="title-m">{x.description}</span>
        <span className="meta"><span className="mono">{x.number}</span><Plate v={v} /><span>{x.place}</span><span>{fWhen(x.found_at)}</span><span>gemeldet von {x.reported_by}</span></span></span>
      <span className="row"><span className={`prio ${SEVERITY[x.severity][1]}`}>{SEVERITY[x.severity][0]}</span><Chip tone={DAMAGE_STATE[x.status]} /><Icon name="chevron" /></span>
    </button>
  );
}
export function BlockRow({ b }: { b: Block }) {
  const { fleet, open } = useFleet();
  const v = fleet.vehicle(b.vehicle_id), s = blockState(b);
  return (
    <button type="button" className="list-item" onClick={() => open({ kind: 'block', id: b.id })}>
      <span className={`avatar ${s === 'active' ? 'tone-error' : 'tone-secondary'}`} aria-hidden="true"><Icon name="lock" size={20} /></span>
      <span className="stack"><span className="title-m">{v.name} · {b.reason}</span>
        <span className="meta"><span className="mono">{b.number}</span><Plate v={v} /><span>{b.lifted_at ? `aufgehoben ${fWhen(b.lifted_at)}` : fRange(b.starts_at, b.ends_at)}</span>{b.note ? <span>{b.note}</span> : null}</span></span>
      <span className="row"><Chip tone={BLOCK_STATE[s]} /><Icon name="chevron" /></span>
    </button>
  );
}

/** Dateizeile: ansehen, herunterladen und – solange erlaubt – entfernen. */
export function FileRow({ f, onDelete, onView }: { f: FileInfo; onDelete?: () => void; onView: (f: FileInfo) => void }) {
  const snack = useSnackbar();
  const path = `/api/fleet/files/${f.id}`;
  const guard = (p: Promise<unknown>) => { p.catch((e: unknown) => snack(e instanceof ApiError ? e.message : 'Die Datei konnte nicht geladen werden.', true)); };
  return (
    <div className="doc">
      <Icon name={f.mime === 'application/pdf' ? 'pdf' : 'camera'} />
      <span className="doc-name">{f.name}<small>{fSize(f.size)} · {fWhen(f.created_at)}</small></span>
      <button type="button" className="icon-btn" title="Ansehen" aria-label={`${f.name} ansehen`} onClick={() => (f.mime === 'application/pdf' ? guard(api.openInTab(path)) : onView(f))}><Icon name="visibility" size={20} /></button>
      <button type="button" className="icon-btn" title="Herunterladen" aria-label={`${f.name} herunterladen`} onClick={() => guard(api.download(path, undefined, f.name))}><Icon name="download" size={20} /></button>
      {onDelete ? <button type="button" className="icon-btn" title="Entfernen" aria-label={`${f.name} entfernen`} onClick={onDelete}><Icon name="delete" size={20} /></button> : null}
    </div>
  );
}
export function ImageDialog({ file, onClose }: { file: FileInfo; onClose: () => void }) {
  return (
    <Dialog open title={file.name} onClose={onClose} closeOnBackdrop actions={<button type="button" className="btn text" onClick={onClose}>Schließen</button>}>
      <div className="dialog-wide"><Photo id={file.id} icon="camera" className="viewer-img" alt={file.name} /></div>
    </Dialog>
  );
}
/** Fotos einer Meldung oder eines Fahrzeugs als Kacheln */
export function Shots({ files, onView }: { files: FileInfo[]; onView: (f: FileInfo) => void }) {
  const pics = files.filter((f) => f.mime !== 'application/pdf');
  return pics.length ? <div className="v-shots">{pics.map((f) => <button key={f.id} type="button" className="v-main" aria-label={`${f.name} groß ansehen`} onClick={() => onView(f)}><Photo id={f.id} icon="camera" className="v-shot" /></button>)}</div> : null;
}
export const byStart = (a: { starts_at: string }, b: { starts_at: string }) => ms(a.starts_at) - ms(b.starts_at);
