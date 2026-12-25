import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import type { Level, RightArea } from '../api/types';
import { Icon } from '../components/Icon';
import { Dialog, ErrorBanner, ListSkeleton, Segmented, useApi, useSaver, useSnackbar } from '../components/ui';

type Rights = Record<RightArea, Level>;
interface SiteRow { id: string; name: string; active: boolean; tickets: number; open_tickets: number; rights: Rights }
interface Account { sub: string; name: string; username: string; siteIds: string[] }
interface SitesInfo { items: SiteRow[]; accounts: Account[]; linksForUsers: 'none' | 'read'; openWithoutSite: number }

const LEVEL: Record<Level, string> = { none: 'Aus', read: 'Ansehen', write: 'Bearbeiten' };
/** Bereiche der UHD-Rolle; `levels` ohne „read“ = nur an oder aus. */
const AREAS: { key: RightArea; label: string; hint: string; levels: [Level, string][] }[] = [
  { key: 'accounts', label: 'Konten', hint: 'Konten finden; mit „Bearbeiten“ Passwort und Zwei-Faktor zurücksetzen.', levels: [['none', LEVEL.none], ['read', LEVEL.read], ['write', LEVEL.write]] },
  { key: 'approvers', label: 'Abteilungsleitungen', hint: 'Mit „Bearbeiten“ freischalten, ablehnen und entziehen.', levels: [['none', LEVEL.none], ['read', LEVEL.read], ['write', LEVEL.write]] },
  { key: 'stats', label: 'Support-Statistik', hint: 'Kennzahlen und Prognose des eigenen Standorts; dazu der XML-Export.', levels: [['none', LEVEL.none], ['read', LEVEL.read], ['write', 'Ansehen + Export']] },
  { key: 'stock', label: 'Lager der Werkbank', hint: 'Bestände sehen; mit „Ausbuchen“ aus dem Ticket ausgeben.', levels: [['none', LEVEL.none], ['read', LEVEL.read], ['write', 'Ausbuchen']] },
  { key: 'onbehalf', label: 'Ticket für andere anlegen', hint: 'Zum Beispiel nach einem Anruf.', levels: [['none', LEVEL.none], ['write', 'An']] },
  { key: 'transfer', label: 'Ticket weitergeben', hint: 'An einen anderen Standort, etwa bei falscher Auswahl.', levels: [['none', LEVEL.none], ['write', 'An']] },
  { key: 'links', label: 'Seite „Links“', hint: 'Mit „Bearbeiten“ Links und Kategorien pflegen.', levels: [['none', LEVEL.none], ['read', LEVEL.read], ['write', LEVEL.write]] },
];

/** Administration → Standorte & UHD-Rechte. Ein neuer Standort bringt Warteschlange und UHD-Rolle mit. */
export function SitesAdmin() {
  const info = useApi(() => api.get<SitesInfo>('/api/admin/sites'), []);
  const d = info.data;
  if (!d) return info.loading ? <ListSkeleton rows={4} /> : <ErrorBanner error={info.error} />;
  const uhd = (id: string) => d.accounts.filter((a) => a.siteIds.includes(id)).length;
  const noUhd = d.items.filter((s) => s.active && !uhd(s.id));
  const noSite = d.accounts.filter((a) => !a.siteIds.length);
  return (
    <div className="stack">
      <ErrorBanner error={info.error} />
      {noUhd.length ? (
        <div className="banner tone-warning" role="status"><Icon name="warning" />
          <div><strong>Ohne UHD: {noUhd.map((s) => s.name).join(', ')}.</strong> Tickets dorthin sieht nur die Administration, bis Sie unten ein UHD-Konto zuordnen.</div></div>
      ) : null}
      {noSite.length ? (
        <div className="banner tone-warning" role="status"><Icon name="user_off" />
          <div><strong>Ohne Standort: {noSite.map((a) => a.name).join(', ')}.</strong> Diese UHD-Konten sehen nur Tickets, die noch keinem Standort zugeordnet sind.</div></div>
      ) : null}
      {d.openWithoutSite ? (
        <div className="banner tone-info" role="status"><Icon name="info" />
          <div>{d.openWithoutSite === 1 ? '1 offenes Ticket' : `${d.openWithoutSite} offene Tickets`} aus der Zeit vor der Trennung nach Standorten {d.openWithoutSite === 1 ? 'hat' : 'haben'} noch keinen Standort. Bis zur Zuordnung im Ticket unter „Standort“ sieht jeder UHD {d.openWithoutSite === 1 ? 'es' : 'sie'}.</div></div>
      ) : null}
      <SiteList items={d.items} uhd={uhd} reload={info.reload} />
      <SiteRights items={d.items} reload={info.reload} />
      <SiteAccounts items={d.items} accounts={d.accounts} reload={info.reload} />
      <LinksForUsers value={d.linksForUsers} reload={info.reload} />
    </div>
  );
}

function SiteList({ items, uhd, reload }: { items: SiteRow[]; uhd: (id: string) => number; reload: () => void }) {
  const s = useSaver();
  const [edit, setEdit] = useState<{ site: SiteRow | null; name: string } | null>(null);
  const [del, setDel] = useState<SiteRow | null>(null);
  const activeCount = items.filter((x) => x.active).length;
  const move = (i: number, by: number) => {
    const ids = items.map((x) => x.id);
    [ids[i], ids[i + by]] = [ids[i + by]!, ids[i]!];
    void s.save(() => api.put('/api/admin/sites/order', { ids }), 'Reihenfolge gespeichert', reload);
  };
  const saveEdit = () => {
    if (!edit) return;
    const name = edit.name.trim();
    void s.save(
      () => (edit.site ? api.put(`/api/admin/sites/${edit.site.id}`, { name, active: edit.site.active }) : api.post('/api/admin/sites', { name })),
      edit.site ? 'Standort umbenannt' : `Standort „${name}“ angelegt`, () => { setEdit(null); reload(); });
  };
  const lastActive = (x: SiteRow) => x.active && activeCount === 1;
  return (
    <section className="card stack" aria-labelledby="sites-title">
      <div className="row between wrap">
        <h3 id="sites-title" className="title-l row gap-sm"><Icon name="building" /> Standorte</h3>
        <button className="btn filled small" onClick={() => { s.setError(null); setEdit({ site: null, name: '' }); }}><Icon name="add" size={18} /> Standort hinzufügen</button>
      </div>
      <p className="body-m muted">Mitarbeitende wählen den Standort beim Antrag. Das Ticket sieht dann nur der UHD dieses Standorts und die Administration.</p>
      {!edit && !del ? <ErrorBanner error={s.error} /> : null}
      <div className="table-wrap"><table className="data">
        <thead><tr><th>Standort</th><th>Offene Tickets</th><th>UHD-Konten</th><th>Beim Antrag wählbar</th><th><span className="sr-only">Aktionen</span></th></tr></thead>
        <tbody>{items.map((x, i) => (
          <tr key={x.id}>
            <td><strong>{x.name}</strong></td>
            <td><Link to={`/support?site=${x.id}`} aria-label={`Warteschlange ${x.name}: ${x.open_tickets} offen`}>{x.open_tickets}</Link></td>
            <td>{uhd(x.id) || <span className="chip tone-warning">keine</span>}</td>
            <td><input type="checkbox" className="switch" role="switch" checked={x.active} disabled={s.busy || lastActive(x)} aria-label={`${x.name} beim Antrag wählbar`}
              title={lastActive(x) ? 'Mindestens ein Standort muss wählbar bleiben' : undefined}
              onChange={(e) => { const active = e.target.checked; void s.save(() => api.put(`/api/admin/sites/${x.id}`, { name: x.name, active }), active ? `${x.name} ist wieder wählbar` : `${x.name} ist nicht mehr wählbar`, reload); }} /></td>
            <td><div className="row site-actions">
              <button className="icon-btn" disabled={s.busy || i === 0} onClick={() => move(i, -1)} aria-label={`${x.name} nach oben`} title="Nach oben"><Icon name="arrow_up" size={18} /></button>
              <button className="icon-btn" disabled={s.busy || i === items.length - 1} onClick={() => move(i, 1)} aria-label={`${x.name} nach unten`} title="Nach unten"><Icon name="arrow_down" size={18} /></button>
              <button className="icon-btn" disabled={s.busy} onClick={() => { s.setError(null); setEdit({ site: x, name: x.name }); }} aria-label={`${x.name} umbenennen`} title="Umbenennen"><Icon name="edit" size={18} /></button>
              <button className="icon-btn danger-text" disabled={s.busy || x.tickets > 0 || lastActive(x)} onClick={() => { s.setError(null); setDel(x); }} aria-label={`${x.name} löschen`}
                title={x.tickets > 0 ? 'Hat Tickets. Nehmen Sie den Standort stattdessen aus der Auswahl.' : lastActive(x) ? 'Mindestens ein Standort muss wählbar bleiben' : 'Löschen'}><Icon name="delete" size={18} /></button>
            </div></td>
          </tr>
        ))}</tbody>
      </table></div>

      <Dialog open={!!edit} title={edit?.site ? 'Standort umbenennen' : 'Standort hinzufügen'} onClose={() => setEdit(null)}
        actions={<>
          <button className="btn text" onClick={() => setEdit(null)}>Abbrechen</button>
          <button className="btn filled" disabled={s.busy || !edit?.name.trim() || edit.name.trim() === edit.site?.name} onClick={saveEdit}>{edit?.site ? 'Speichern' : 'Anlegen'}</button>
        </>}>
        <ErrorBanner error={s.error} />
        <div className="field">
          <label htmlFor="site-name">Name</label>
          <input id="site-name" className="input" maxLength={60} value={edit?.name ?? ''} onChange={(e) => setEdit((c) => c && { ...c, name: e.target.value })}
            onKeyDown={(e) => { if (e.key === 'Enter' && edit?.name.trim() && !s.busy) { e.preventDefault(); saveEdit(); } }} />
        </div>
        <p className="body-m muted">{edit?.site ? 'Der neue Name gilt sofort auch für vorhandene Tickets.'
          : 'Mit dem Standort entstehen die eigene Ticket-Warteschlange und die UHD-Rolle mit allen Rechten. Ordnen Sie danach UHD-Konten zu und passen Sie die Rechte an.'}</p>
      </Dialog>
      <Dialog open={!!del} title="Standort löschen?" onClose={() => setDel(null)}
        actions={<>
          <button className="btn text" onClick={() => setDel(null)}>Abbrechen</button>
          <button className="btn danger" disabled={s.busy} onClick={() => del && void s.save(() => api.post(`/api/admin/sites/${del.id}/delete`, {}), 'Standort gelöscht', () => { setDel(null); reload(); })}>Endgültig löschen</button>
        </>}>
        <ErrorBanner error={s.error} />
        <p><strong>{del?.name}</strong> hat keine Tickets. Die UHD-Rolle mit ihren Rechten und die Zuordnung der Konten werden mit gelöscht.</p>
      </Dialog>
    </section>
  );
}

function SiteRights({ items, reload }: { items: SiteRow[]; reload: () => void }) {
  const s = useSaver();
  const saved = useMemo(() => Object.fromEntries(items.map((x) => [x.id, x.rights])), [items]);
  const [draft, setDraft] = useState<Record<string, Rights>>(saved);
  useEffect(() => setDraft(saved), [saved]);
  const changed = items.filter((x) => AREAS.some((a) => draft[x.id] && draft[x.id]![a.key] !== x.rights[a.key]));
  return (
    <section className="card stack" aria-labelledby="rights-title">
      <h3 id="rights-title" className="title-l row gap-sm"><Icon name="shield_lock" /> Rechte je UHD-Rolle</h3>
      <p className="body-m muted">Jeder Standort hat eine eigene UHD-Rolle. Rechte gelten sofort, der Menüpunkt ändert sich bei den Betroffenen nach dem Neuladen. Gehört ein Konto zu mehreren Standorten, zählt das höchste Recht, im Ticket das des Ticket-Standorts.</p>
      <ErrorBanner error={s.error} />
      <div className="table-wrap"><table className="data rights-table">
        <thead><tr><th scope="col">Bereich</th>{items.map((x) => <th key={x.id} scope="col">UHD {x.name}</th>)}</tr></thead>
        <tbody>{AREAS.map((a) => (
          <tr key={a.key}>
            <th scope="row">{a.label}<span className="body-s muted">{a.hint}</span></th>
            {items.map((x) => {
              const v = (draft[x.id] ?? x.rights)[a.key];
              return (
                <td key={x.id}>
                  <select className={`select small${v === 'none' ? ' off' : ''}`} aria-label={`${a.label}: UHD ${x.name}`} value={v} disabled={s.busy}
                    onChange={(e) => setDraft((c) => ({ ...c, [x.id]: { ...(c[x.id] ?? x.rights), [a.key]: e.target.value as Level } }))}>
                    {a.levels.map(([l, label]) => <option key={l} value={l}>{label}</option>)}
                  </select>
                </td>
              );
            })}
          </tr>
        ))}</tbody>
      </table></div>
      <div className="row">
        <button className="btn filled" disabled={s.busy || !changed.length}
          onClick={() => void s.save(async () => { for (const x of changed) await api.put(`/api/admin/sites/${x.id}/rights`, draft[x.id]); }, 'Rechte gespeichert', reload)}>Rechte speichern</button>
        {changed.length ? <button className="btn text" disabled={s.busy} onClick={() => setDraft(saved)}>Verwerfen</button> : null}
      </div>
    </section>
  );
}

function SiteAccounts({ items, accounts, reload }: { items: SiteRow[]; accounts: Account[]; reload: () => void }) {
  const s = useSaver();
  const snack = useSnackbar();
  const toggle = (a: Account, id: string) => {
    const siteIds = a.siteIds.includes(id) ? a.siteIds.filter((x) => x !== id) : [...a.siteIds, id];
    void s.save(async () => {
      const r = await api.put<{ unassigned: number }>(`/api/admin/uhd-sites/${encodeURIComponent(a.sub)}`, { siteIds });
      if (r.unassigned) snack(r.unassigned === 1 ? '1 offenes Ticket ist jetzt nicht mehr zugewiesen' : `${r.unassigned} offene Tickets sind jetzt nicht mehr zugewiesen`);
    }, `Standorte von ${a.name} gespeichert`, reload);
  };
  return (
    <section className="card stack" aria-labelledby="acc-title">
      <h3 id="acc-title" className="title-l row gap-sm"><Icon name="users_group" /> Welches UHD-Konto gehört wohin?</h3>
      <p className="body-m muted">Ein Klick ordnet zu oder nimmt heraus. Wer herausgenommen wird, verliert die Zuweisung an offenen Tickets dieses Standorts. Neue UHD-Konten vergeben Sie unter <Link to="/admin/rollen">Benutzer &amp; Rollen</Link>.</p>
      <ErrorBanner error={s.error} />
      {accounts.length ? (
        <div className="table-wrap"><table className="data">
          <thead><tr><th>Person</th><th>Standorte</th></tr></thead>
          <tbody>{accounts.map((a) => (
            <tr key={a.sub}>
              <td><strong>{a.name}</strong><br /><span className="mono body-s muted">{a.username}</span></td>
              <td><div className="row wrap gap-sm" role="group" aria-label={`Standorte von ${a.name}`}>
                {items.map((x) => <button key={x.id} type="button" className="chip filter" aria-pressed={a.siteIds.includes(x.id)} disabled={s.busy} onClick={() => toggle(a, x.id)}>
                  {a.siteIds.includes(x.id) ? <Icon name="check" size={16} /> : null}{x.name}</button>)}
              </div></td>
            </tr>
          ))}</tbody>
        </table></div>
      ) : <p className="body-m">Es gibt noch kein Konto mit der Rolle UHD.</p>}
    </section>
  );
}

function LinksForUsers({ value, reload }: { value: 'none' | 'read'; reload: () => void }) {
  const s = useSaver();
  return (
    <section className="card stack" aria-labelledby="links-title">
      <div className="row between wrap">
        <div className="stack gap-xs">
          <h3 id="links-title" className="title-m row gap-sm"><Icon name="bookmark" /> Seite „Links“ für Mitarbeitende</h3>
          <span className="body-m muted">Mitarbeitende können die <Link to="/links">Links</Link> ansehen, aber nie ändern.</span>
        </div>
        <Segmented<'none' | 'read'> label="Links für Mitarbeitende" value={value} options={[{ value: 'none', label: 'Aus' }, { value: 'read', label: 'Ansehen' }]}
          onChange={(user) => { if (user !== value && !s.busy) void s.save(() => api.put('/api/admin/links-access', { user }), 'Recht gespeichert', reload); }} />
      </div>
      <ErrorBanner error={s.error} />
    </section>
  );
}
