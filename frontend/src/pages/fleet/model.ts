/** Fuhrpark: Datentypen und die Regeln für die Anzeige (dieselben wie im Backend, das jede Änderung selbst prüft). */
import { addDays, DAY, dayKey, dayStart, fRange, fSpan, ms } from '../../util/when';

export interface FileInfo { id: string; name: string; mime: string; size: number; created_at: string }
export interface Vehicle {
  id: string; plate: string; name: string; type: string; fuel: string; seats: number; km: number; place: string; key_no: string;
  hu: string | null; uvv: string | null; note: string; bookable: boolean; active: boolean; files: FileInfo[];
}
export type TripStatus = 'requested' | 'planned' | 'out' | 'done' | 'rejected' | 'cancelled';
export interface Trip {
  id: string; number: string; vehicle_id: string; by_user: boolean; driver_name: string; unit: string; dest: string; purpose: string; persons: number | null;
  note: string; starts_at: string; ends_at: string; status: TripStatus; decision_note: string; issued_at: string | null; returned_at: string | null;
  km_out: number | null; km_in: number | null; tank_out: string | null; tank_in: string | null; return_note: string; created_at: string; files: FileInfo[];
}
export interface Damage {
  id: string; number: string; vehicle_id: string; trip_id: string | null; found_at: string; reported_by: string; place: string;
  severity: 'gering' | 'mittel' | 'unsicher'; description: string; status: 'offen' | 'reparatur' | 'behoben'; note: string; done_at: string | null; files: FileInfo[];
}
export interface Block { id: string; number: string; vehicle_id: string; damage_id: string | null; reason: string; note: string; starts_at: string; ends_at: string | null; lifted_at: string | null }
export interface FleetData { vehicles: Vehicle[]; trips: Trip[]; damages: Damage[]; blocks: Block[] }
/** Eigene Buchung bzw. buchbares Fahrzeug, wie Mitarbeitende sie sehen */
export interface MyTrip extends Pick<Trip, 'id' | 'number' | 'vehicle_id' | 'dest' | 'purpose' | 'persons' | 'note' | 'starts_at' | 'ends_at' | 'status' | 'decision_note' | 'issued_at' | 'returned_at' | 'files'> {
  vehicle_name: string; type: string; seats: number; fuel: string; photo: string | null;
}
export interface FreeVehicle { id: string; name: string; type: string; fuel: string; seats: number; photos: string[]; free: boolean; free_from: string | null }

export type Tone = readonly [label: string, tone: string];
export const TYPES: Record<string, readonly [label: string, icon: string]> = {
  pkw: ['PKW', 'car'], kombi: ['Kombi', 'car'], bus: ['Kleinbus', 'bus'], van: ['Transporter', 'truck'], lkw: ['LKW', 'truck'], anh: ['Anhänger', 'caravan'],
};
export const TYPE_OPTIONS = Object.entries(TYPES).map(([k, [l]]) => [k, l] as const);
export const FUEL = ['Diesel', 'Benzin', 'Elektro', 'Hybrid', 'Ohne Antrieb'];
export const TANK = ['voll', '3/4', '1/2', '1/4', 'Reserve'];
export const REASONS = ['Werkstatt', 'Schaden', 'HU / AU', 'UVV-Prüfung', 'Reifenwechsel', 'Reserviert', 'Außer Dienst', 'Sonstiges'];
export const PLACES = ['Front', 'Heck', 'Links', 'Rechts', 'Dach', 'Scheiben', 'Reifen / Felgen', 'Innenraum', 'Technik'];
export const SEVERITY = { gering: ['Gering', 'low'], mittel: ['Mittel', 'high'], unsicher: ['Nicht verkehrssicher', 'critical'] } as const;
export const DAMAGE_STATE = { offen: ['Gemeldet', 'warning'], reparatur: ['In Reparatur', 'tertiary'], behoben: ['Behoben', 'success'] } as const;
export const VEHICLE_STATE = { free: ['Verfügbar', 'success'], out: ['Unterwegs', 'primary'], late: ['Rückgabe überfällig', 'warning'], blocked: ['Gesperrt', 'error'] } as const;
export const BLOCK_STATE = { active: ['Gesperrt', 'error'], planned: ['Geplant', 'primary'], done: ['Beendet', 'neutral'] } as const;
export type VehicleState = keyof typeof VEHICLE_STATE;

export const km = (n: number | null) => `${Number(n ?? 0).toLocaleString('de-DE')} km`;
export const fSize = (n: number) => (n > 1_048_576 ? `${(n / 1_048_576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
export const spec = (v: { type: string; seats: number; fuel: string }) => `${TYPES[v.type]?.[0] ?? v.type}${v.seats ? ` · ${v.seats} ${v.seats === 1 ? 'Sitz' : 'Sitze'}` : ''} · ${v.fuel}`;
export const needsKm = (v: Vehicle) => v.type !== 'anh';
export const isOpen = (t: { status: TripStatus }) => t.status === 'requested' || t.status === 'planned' || t.status === 'out';
export const isVoid = (t: { status: TripStatus }) => t.status === 'cancelled' || t.status === 'rejected';
export const isLate = (t: { status: TripStatus; ends_at: string }) => t.status === 'out' && ms(t.ends_at) < Date.now();
export const canEditDocs = (t: { status: TripStatus }) => t.status === 'requested' || t.status === 'planned';
export const tripStart = (t: Trip) => Math.min(ms(t.starts_at), t.issued_at ? ms(t.issued_at) : Infinity);
/** Überfällige Fahrzeuge gelten bis zum Ende des Tages als unterwegs. */
const tripEnd = (t: Trip) => (t.status === 'done' && t.returned_at ? ms(t.returned_at) : isLate(t) ? dayStart(addDays(dayKey(Date.now()), 1)) : ms(t.ends_at));
export const barEnd = (t: Trip) => (isLate(t) ? Date.now() : tripEnd(t));
export const blockEnd = (b: Block) => (b.lifted_at ? ms(b.lifted_at) : b.ends_at ? ms(b.ends_at) : Infinity);
export const blockState = (b: Block): keyof typeof BLOCK_STATE => (b.lifted_at || blockEnd(b) <= Date.now() ? 'done' : ms(b.starts_at) <= Date.now() ? 'active' : 'planned');

export const tripTone = (t: Trip): Tone => (t.status === 'requested' ? ['Angefragt', 'primary'] : t.status === 'rejected' ? ['Abgelehnt', 'neutral']
  : t.status === 'out' ? (isLate(t) ? ['Überfällig', 'warning'] : ['Unterwegs', 'primary']) : t.status === 'done' ? ['Zurück', 'success']
    : t.status === 'cancelled' ? ['Storniert', 'neutral'] : t.files.length ? ['Bereit', 'tertiary'] : ['PDF fehlt', 'warning']);
export const TRIP_STEPS = ['Angelegt', 'PDF liegt vor', 'Fahrzeug ausgegeben', 'Zurück'];
export const tripStep = (t: Trip) => (t.status === 'done' ? 4 : t.status === 'out' ? 3 : t.status === 'planned' && t.files.length ? 2 : 1);
export const tripWaiting = (t: Trip) => isLate(t) || t.status === 'requested' || (t.status === 'planned' && !t.files.length);

export const myTone = (t: MyTrip): Tone => (isLate(t) ? ['Rückgabe überfällig', 'warning'] : ({
  requested: ['Wartet auf Freigabe', 'warning'], planned: ['Freigegeben', 'success'], out: ['Unterwegs', 'primary'],
  done: ['Abgeschlossen', 'neutral'], rejected: ['Abgelehnt', 'error'], cancelled: ['Storniert', 'neutral'],
} as const)[t.status]);
export const MY_STEPS = ['Angefragt', 'Freigegeben', 'Abgeholt', 'Zurück'];
export const myStep = (t: MyTrip) => ({ requested: 1, planned: 2, out: 3, done: 4, rejected: 1, cancelled: 1 })[t.status];

export const daysTo = (day: string) => Math.round((ms(`${day}T12:00`) - ms(`${dayKey(Date.now())}T12:00`)) / DAY);
export const dueText = (n: number) => (n < 0 ? `seit ${-n} ${n === -1 ? 'Tag' : 'Tagen'} abgelaufen` : n === 0 ? 'heute fällig' : `in ${n} ${n === 1 ? 'Tag' : 'Tagen'}`);

/** Auskünfte über den geladenen Gesamtbestand (nur KFZ-Stelle). */
export function fleetOf(d: FleetData) {
  const vehicle = (id: string) => d.vehicles.find((v) => v.id === id)!;
  const outTrip = (id: string) => d.trips.find((t) => t.vehicle_id === id && t.status === 'out');
  const activeBlock = (id: string) => d.blocks.find((b) => b.vehicle_id === id && blockState(b) === 'active');
  const conflicts = (id: string, from: number, to: number, exceptTrip?: string): string[] => [
    ...d.blocks.filter((b) => b.vehicle_id === id && !b.lifted_at && ms(b.starts_at) < to && blockEnd(b) > from)
      .map((b) => `gesperrt (${b.reason}), ${fRange(b.starts_at, b.ends_at)}`),
    ...d.trips.filter((t) => t.vehicle_id === id && t.id !== exceptTrip && isOpen(t) && tripStart(t) < to && tripEnd(t) > from)
      .map((t) => (isLate(t) ? `noch nicht zurück von ${t.number} (${t.driver_name})`
        : `${{ out: 'unterwegs', planned: 'verplant', requested: 'angefragt' }[t.status as 'out' | 'planned' | 'requested']} mit ${t.number} (${t.driver_name}), ${fRange(tripStart(t), t.ends_at)}`)),
  ];
  const plannedIn = (id: string, from: number, to: number) => d.trips.filter((t) => t.vehicle_id === id && canEditDocs(t) && ms(t.starts_at) < to && ms(t.ends_at) > from);
  const active = d.vehicles.filter((v) => v.active);
  return {
    ...d, active, vehicle, outTrip, activeBlock, conflicts, plannedIn,
    nextTrip: (id: string) => d.trips.filter((t) => t.vehicle_id === id && t.status === 'planned').sort((a, b) => ms(a.starts_at) - ms(b.starts_at))[0],
    openDamages: (id: string) => d.damages.filter((x) => x.vehicle_id === id && x.status !== 'behoben'),
    state: (id: string): VehicleState => { const t = outTrip(id); return t ? (isLate(t) ? 'late' : 'out') : activeBlock(id) ? 'blocked' : 'free'; },
    /** HU und UVV, die in 30 Tagen ablaufen oder abgelaufen sind */
    dues: active.flatMap((v) => ([['HU', v.hu], ['UVV', v.uvv]] as const).flatMap(([kind, day]) => (day && daysTo(day) <= 30 ? [{ v, kind, day, n: daysTo(day) }] : []))).sort((a, b) => a.n - b.n),
  };
}
export type Fleet = ReturnType<typeof fleetOf>;

export interface Todo { crit?: boolean; icon: string; title: string; text: string; to: string; label: string }
export function todos(f: Fleet): Todo[] {
  const soon = Date.now() + DAY;
  const label = (t: Trip) => { const v = f.vehicle(t.vehicle_id); return `${v.plate} · ${v.name}`; };
  const hit = (t: Trip) => f.conflicts(t.vehicle_id, ms(t.starts_at), ms(t.ends_at), t.id);
  const at = (t: Trip) => `/fahrzeuge/auftraege/${t.id}`;
  return [
    ...f.trips.filter(isLate).map((t) => ({ crit: true, icon: 'alarm', title: `Rückgabe überfällig: ${label(t)}`, text: `${t.driver_name} sollte seit ${fSpan(t.ends_at, Date.now())} zurück sein.`, to: at(t), label: 'Öffnen' })),
    ...f.trips.filter((t) => t.status === 'planned' && ms(t.starts_at) < soon && hit(t).length).map((t) => ({ crit: true, icon: 'warning', title: `${t.number} braucht ein anderes Fahrzeug`, text: `${label(t)} ist ${hit(t)[0]}.`, to: at(t), label: 'Öffnen' })),
    ...f.trips.filter((t) => t.status === 'requested').map((t) => ({ icon: 'user_check', title: `Buchungsanfrage: ${t.driver_name}`, text: `${label(t)}, ${fRange(t.starts_at, t.ends_at)}.`, to: at(t), label: 'Prüfen' })),
    ...f.trips.filter((t) => t.status === 'planned' && !t.files.length && ms(t.starts_at) < soon).map((t) => ({ icon: 'pdf', title: `PDF fehlt: ${t.number} · ${t.driver_name}`, text: `Abfahrt ${fRange(t.starts_at, t.ends_at)} mit ${label(t)}.`, to: at(t), label: 'Hochladen' })),
    ...f.dues.filter((x) => x.n < 0).map((x) => ({ icon: 'calendar', title: `${x.kind} abgelaufen: ${x.v.plate} · ${x.v.name}`, text: `${dueText(x.n)[0]!.toUpperCase()}${dueText(x.n).slice(1)}.`, to: `/fahrzeuge/bestand/${x.v.id}`, label: 'Öffnen' })),
  ];
}
