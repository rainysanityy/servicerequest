/** Dienststellen und Einsicht eines UHD- oder Admin-Kontos: Regeln, Speichern, Eingabefelder und Dialog. */
import { useState, type ReactNode } from 'react';
import { api } from '../api/client';
import type { SiteRef } from '../api/types';
import { Dialog, ErrorBanner, useSaver, useSnackbar } from './ui';

/** sees_all: der Hauptstandort, nur er sieht andere ein */
export type StaffSite = SiteRef & { sees_all: boolean };
/** views: null = alle Dienststellen, sonst die weiteren, die das Konto neben den eigenen sieht */
export interface Access { siteIds: string[]; views: string[] | null }
export interface StaffAccount extends Access { sub: string; name: string; username: string; admin: boolean }

export const SELF = 'Ihre eigene Einsicht kann nur ein anderer Admin ändern.';
export const ADMIN_LIMIT = 'Ein beschränkter Admin verwaltet nur noch die eigene Dienststelle. Benutzer und Rollen, Katalog, Zertifikat, Audit-Log und die Übersicht der Dienststellen sieht er nicht mehr, denn dort steht auch, was andere Dienststellen betrifft.';

/** Nur Konten des Hauptstandorts haben eine einstellbare Einsicht; die übrigen sehen allein ihre eigenen Dienststellen. */
export const canLimit = (a: Access, items: StaffSite[]) => items.some((x) => x.sees_all && a.siteIds.includes(x.id));
export const seesAll = (a: Access, items: StaffSite[]) => canLimit(a, items) && !a.views;
export const seen = <T extends StaffSite>(a: Access, items: T[]) =>
  items.filter((x) => a.siteIds.includes(x.id) || seesAll(a, items) || (canLimit(a, items) && a.views?.includes(x.id)));

/** Speichern und melden, wenn dadurch Tickets frei werden. */
export function useStaffAccess(after: () => void) {
  const s = useSaver();
  const snack = useSnackbar();
  const put = (path: string, a: { sub: string }, body: object, msg: string) => s.save(async () => {
    const r = await api.put<{ unassigned: number }>(`/api/admin/${path}/${encodeURIComponent(a.sub)}`, body);
    if (r.unassigned) snack(r.unassigned === 1 ? '1 offenes Ticket ist jetzt nicht mehr zugewiesen' : `${r.unassigned} offene Tickets sind jetzt nicht mehr zugewiesen`);
  }, msg, after);
  return {
    ...s,
    assign: (a: { sub: string }, siteIds: string[], msg: string) => put('uhd-sites', a, { siteIds }, msg),
    setViews: (a: { sub: string }, siteIds: string[] | null, msg: string) => put('site-views', a, { siteIds }, msg),
    saveAccess: (a: { sub: string }, access: Access, msg: string) => put('uhd-sites', a, access, msg),
  };
}

/** Häkchen für die eigenen Dienststellen und, beim Hauptstandort, was die Person darüber hinaus sieht. */
export function AccessFields({ value, onChange, items, admin, required = admin, self = false }: { value: Access; onChange: (v: Access) => void; items: StaffSite[]; admin: boolean; required?: boolean; self?: boolean }) {
  const toggle = (ids: string[], id: string, on: boolean) => (on ? [...ids, id] : ids.filter((x) => x !== id));
  const others = items.filter((x) => !value.siteIds.includes(x.id));
  return (
    <>
      <fieldset className="stack gap-xs plain-fieldset">
        <legend className="label-l">Gehört zu</legend>
        {items.map((x) => (
          <label key={x.id} className="checkbox"><input type="checkbox" checked={value.siteIds.includes(x.id)}
            onChange={(e) => onChange({ ...value, siteIds: toggle(value.siteIds, x.id, e.target.checked) })} />{x.name}</label>
        ))}
        {value.siteIds.length ? null : <span className="body-s muted">{required ? 'Bitte mindestens eine Dienststelle wählen.' : 'Ohne Dienststelle sieht die Person keine Tickets.'}</span>}
      </fieldset>
      {canLimit(value, items) && others.length ? (
        <fieldset className="stack gap-xs plain-fieldset">
          <legend className="label-l">Darf außerdem sehen</legend>
          <label className="checkbox"><input type="radio" name="views" checked={!value.views} disabled={self} onChange={() => onChange({ ...value, views: null })} />Alle Dienststellen, auch neue</label>
          <label className="checkbox"><input type="radio" name="views" checked={!!value.views} disabled={self} onChange={() => onChange({ ...value, views: [] })} />Nur ausgewählte</label>
          {value.views ? <div className="view-sites">{others.map((x) => (
            <label key={x.id} className="checkbox"><input type="checkbox" aria-label={`${x.name} sehen`} checked={!!value.views?.includes(x.id)}
              onChange={(e) => onChange({ ...value, views: toggle(value.views ?? [], x.id, e.target.checked) })} />{x.name}</label>
          ))}</div> : null}
          {self ? <span className="body-s muted">{SELF}</span>
            : value.views ? <span className="body-s muted">Neue Dienststellen und Tickets ohne Dienststelle bleiben verborgen. {admin ? ADMIN_LIMIT : ''}</span> : null}
        </fieldset>
      ) : null}
    </>
  );
}

export function AccessDialog({ a, items, self, onClose, onSaved }: { a: StaffAccount; items: StaffSite[]; self: boolean; onClose: () => void; onSaved: () => void }) {
  const s = useStaffAccess(() => { onSaved(); onClose(); });
  const [value, setValue] = useState<Access>({ siteIds: a.siteIds, views: a.views });
  return (
    <Dialog open title={`Dienststellen von ${a.name}`} onClose={onClose}
      actions={<>
        <button className="btn text" onClick={onClose}>Abbrechen</button>
        <button className="btn filled" disabled={s.busy || (a.admin && !value.siteIds.length)} onClick={() => void s.saveAccess(a, value, `Dienststellen von ${a.name} gespeichert`)}>Speichern</button>
      </>}>
      <ErrorBanner error={s.error} />
      <AccessFields value={value} onChange={setValue} items={items} admin={a.admin} self={self} />
      <p className="body-s muted">Gilt sofort. Offene Tickets, die die Person nicht mehr sieht, sind danach nicht mehr zugewiesen.</p>
    </Dialog>
  );
}

/** Zugehörigkeit in einer Tabellenzelle, dazu die Einsicht, wenn sie darüber hinausgehen kann */
export function AccessCell({ a, items, onEdit }: { a: StaffAccount; items: StaffSite[]; onEdit: () => void }) {
  const own = items.filter((x) => a.siteIds.includes(x.id));
  const more = seen(a, items).filter((x) => !own.includes(x));
  return (
    <SiteCell name={a.name} onEdit={onEdit}>
      {own.length ? own.map((x) => x.name).join(', ') : <span className="chip tone-warning">keine Dienststelle</span>}
      {canLimit(a, items) && items.length > own.length
        ? <span className="muted"> · {seesAll(a, items) ? 'sieht alle' : more.length ? `sieht auch ${more.map((x) => x.name).join(', ')}` : 'sieht keine anderen'}</span> : null}
    </SiteCell>
  );
}

/** Text und „Ändern“; ohne onEdit (Daten laden noch) ist der Knopf gesperrt, aber sichtbar */
export function SiteCell({ name, onEdit, children }: { name: string; onEdit?: (() => void) | undefined; children?: ReactNode }) {
  return (
    <div className="access-cell body-s">
      <span>{children}</span>
      <button type="button" className="btn text small" aria-label={`Dienststelle von ${name} ändern`} disabled={!onEdit} onClick={onEdit}>Ändern</button>
    </div>
  );
}
