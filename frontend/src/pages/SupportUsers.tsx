import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { Paged } from '../api/types';
import { AccessDialog } from '../components/AccessDialog';
import { DeleteAccountDialog } from '../components/DeleteAccountDialog';
import { ApproverVerifications } from '../components/Approvers';
import { Icon } from '../components/Icon';
import { NO_FILTER, UserFilters, type UserFilter } from '../components/UserFilters';
import { EmptyState, ErrorBanner, ListSkeleton, Pagination, useApi } from '../components/ui';
import { useAuth } from '../auth/AuthProvider';
import { ROLE_LABEL } from '../util/format';
import { may } from '../util/rights';

type PortalRole = 'user' | 'first-level' | 'admin';
interface Row { id: string; username: string; name: string; email: string | null; enabled: boolean; role: PortalRole; homeSite: string | null }

const ROLE_TONE: Record<PortalRole, string> = { user: 'tone-neutral', 'first-level': 'tone-tertiary', admin: 'tone-primary' };

/** UHD: Konten finden, Passwort (temporär) und Zwei-Faktor-App zurücksetzen. */
export default function SupportUsers() {
  const { me, hasRole } = useAuth();
  const isAdmin = hasRole('admin');
  const canList = may(me, 'accounts'), canReset = may(me, 'accounts', 'write'), canApprovers = may(me, 'approvers');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<UserFilter>(NO_FILTER);
  const [applied, setApplied] = useState('');
  const [page, setPage] = useState(1);
  const [access, setAccess] = useState<Row | null>(null);
  const [del, setDel] = useState<Row | null>(null);
  const list = useApi(() => (canList ? api.get<Paged<Row>>('/api/support/users', { q: applied, page, pageSize: 20, role: filter.role, status: filter.status }) : Promise.resolve(null)), [applied, page, filter]);

  useEffect(() => {
    const t = window.setTimeout(() => { setPage(1); setApplied(q.trim()); }, 350);
    return () => window.clearTimeout(t);
  }, [q]);

  const blocked = (u: Row): string | null => {
    if (!canReset) return `${me.multiSite ? 'Die UHD-Rolle Ihrer Dienststelle' : 'Das UHD'} darf Konten nur ansehen`;
    if (u.id === me.sub) return 'Eigenes Passwort über Ihr Konto ändern';
    if (!isAdmin && u.role !== 'user') return 'Konten von UHD und Administration setzt nur die Administration zurück';
    return null;
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="display-s">Konten</h1>
          <p className="muted body-l">Abteilungsleitungen freischalten oder die Rolle entziehen; bei vergessenem Passwort oder neuem Handy temporäres Passwort erzeugen bzw. Zwei-Faktor-App zurücksetzen.{isAdmin ? ' Als Administration können Sie Konten hier auch endgültig löschen.' : ''}</p>
        </div>
        <button className="btn tonal" onClick={list.reload}><Icon name="refresh" /> Aktualisieren</button>
      </div>

      {canApprovers ? <ApproverVerifications /> : null}

      {canList ? <>
      <h2 className="title-l row mt-24"><Icon name="key" /> {canReset ? 'Zugang zurücksetzen' : 'Konten ansehen'}</h2>

      {canReset ? <div className="banner tone-neutral" role="note"><Icon name="info" />
        Vor jedem Zurücksetzen die Identität prüfen – z. B. Rückruf über die Nummer aus dem Telefonverzeichnis. Jeder Vorgang steht mit Begründung im Audit-Log.
      </div> : null}

      <div className="toolbar">
        <div className="search">
          <Icon name="search" />
          <label htmlFor="su-search" className="sr-only">Konto suchen</label>
          <input id="su-search" className="input" type="search" placeholder="Name, Benutzername oder E-Mail" value={q} maxLength={100} onChange={(e) => setQ(e.target.value)} />
        </div>
            <UserFilters idPrefix="su-search" value={filter} onChange={(f) => { setPage(1); setFilter(f); }} />
      </div>
      <ErrorBanner error={list.error} />
      {list.loading ? <ListSkeleton /> : list.data && list.data.items.length > 0 ? (
        <>
          <div className="table-wrap"><table className="data">
            <thead><tr><th>Person</th><th>Benutzername</th><th>Status</th><th>Rolle</th><th /></tr></thead>
            <tbody>{list.data.items.map((u) => {
              const why = blocked(u);
              return (
                <tr key={u.id}>
                  <td><strong>{u.name}</strong>{u.id === me.sub ? <span className="chip tone-secondary chip-inline">Sie</span> : null}<br />
                    <span className="body-s muted">{u.email ?? '–'}{(me.seesAllSites || me.viewSites.length > 1) && u.homeSite ? ` · ${u.homeSite}` : ''}</span></td>
                  <td className="mono">{u.username}</td>
                  <td>{u.enabled ? <span className="chip tone-success">aktiv</span> : <span className="chip tone-error">gesperrt</span>}</td>
                  <td><span className={`chip ${ROLE_TONE[u.role]}`}>{ROLE_LABEL[u.role] ?? u.role}</span></td>
                  <td><div className="row">
                    <button className="btn small tonal" disabled={!!why} title={why ?? undefined} onClick={() => setAccess(u)}>
                      <Icon name="key" size={16} />Passwort &amp; 2FA
                    </button>
                    {isAdmin ? (
                      <button className="btn small text danger-text" disabled={u.id === me.sub}
                        title={u.id === me.sub ? 'Eigenes Konto kann nicht gelöscht werden' : 'Konto endgültig löschen'}
                        aria-label={`${u.name} löschen`} onClick={() => setDel(u)}>
                        <Icon name="delete" size={16} />Löschen
                      </button>
                    ) : null}
                  </div></td>
                </tr>
              );
            })}</tbody>
          </table></div>
          <Pagination page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={setPage} />
        </>
      ) : <EmptyState icon="group" title="Keine Konten gefunden" />}
      </> : null}
      {!canList && !canApprovers ? <EmptyState icon="lock" title="Kein Zugriff"><p>{me.multiSite ? 'Die UHD-Rolle Ihrer Dienststelle' : 'Das UHD'} hat dieses Recht nicht. Die Administration kann es ändern.</p></EmptyState> : null}

      {access ? <AccessDialog user={access} onClose={() => setAccess(null)} /> : null}
      {del ? <DeleteAccountDialog user={del} onClose={() => setDel(null)} onDeleted={() => { setDel(null); list.reload(); }} /> : null}
    </>
  );
}
