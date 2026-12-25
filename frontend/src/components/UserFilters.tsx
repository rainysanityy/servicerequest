import type { ModuleId } from '../api/types';
import { AREAS } from '../util/modules';

/** Filter der Konten-Übersicht (Administration → Benutzer & Rollen, Menü „Konten“). */
export interface UserFilter { role: 'all' | 'user' | 'first-level' | 'admin' | ModuleId; status: 'all' | 'active' | 'locked' | 'inactive' }
export const NO_FILTER: UserFilter = { role: 'all', status: 'all' };

export function UserFilters({ value, onChange, idPrefix, modules = [] }: { modules?: ModuleId[]; value: UserFilter; onChange: (f: UserFilter) => void; idPrefix: string }) {
  return (
    <>
      <label className="sr-only" htmlFor={`${idPrefix}-role`}>Rolle</label>
      <select id={`${idPrefix}-role`} className="select" value={value.role} onChange={(e) => onChange({ ...value, role: e.target.value as UserFilter['role'] })}>
        <option value="all">Alle Rollen</option>
        <option value="user">Mitarbeitende</option>
        <option value="first-level">UHD</option>
        <option value="admin">Administration</option>
        {AREAS.map((a) => (a.role && modules.includes(a.id) ? <option key={a.id} value={a.id}>{a.role.name}</option> : null))}
      </select>
      <label className="sr-only" htmlFor={`${idPrefix}-status`}>Status</label>
      <select id={`${idPrefix}-status`} className="select" value={value.status} onChange={(e) => onChange({ ...value, status: e.target.value as UserFilter['status'] })}>
        <option value="all">Alle Status</option>
        <option value="active">Aktiv</option>
        <option value="locked">Gesperrt</option>
        <option value="inactive">Inaktiv gesperrt</option>
      </select>
      {value.role !== 'all' || value.status !== 'all'
        ? <button type="button" className="btn text small" onClick={() => onChange(NO_FILTER)}>Filter zurücksetzen</button> : null}
    </>
  );
}
