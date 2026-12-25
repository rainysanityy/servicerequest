import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import type { LinkLevel } from '../api/types';
import { ErrorBanner, ListSkeleton, useApi, useSaver } from '../components/ui';
import { ROLE_LABEL } from '../util/format';

interface Access { user: 'none' | 'read'; 'first-level': LinkLevel }
const LEVEL_LABEL: Record<LinkLevel, string> = { none: 'Aus', read: 'Ansehen', write: 'Bearbeiten' };
const ROWS: { role: keyof Access; levels: LinkLevel[]; hint: string }[] = [
  { role: 'user', levels: ['none', 'read'], hint: 'Können die Liste nur ansehen, nie ändern.' },
  { role: 'first-level', levels: ['none', 'read', 'write'], hint: 'Mit „Bearbeiten“: Links und Kategorien anlegen, ändern und löschen.' },
];

/** Rechte auf die Seite „Links“ je Rolle (Administration darf immer bearbeiten). */
export function LinksAccessAdmin() {
  const cur = useApi(() => api.get<Access>('/api/admin/links-access'), []);
  const [v, setV] = useState<Access | null>(null);
  const s = useSaver();
  useEffect(() => { if (cur.data) setV(cur.data); }, [cur.data]);
  const dirty = !!v && !!cur.data && (v.user !== cur.data.user || v['first-level'] !== cur.data['first-level']);
  return (
    <section className="card stack admin-narrow" aria-label="Rechte auf die Seite Links">
      <p className="body-m muted mt-0">Gilt für die Seite <Link to="/links">Links</Link>. Änderungen wirken sofort und stehen im Audit-Log; der Menüpunkt erscheint oder verschwindet bei den Betroffenen nach dem Neuladen.</p>
      <ErrorBanner error={cur.error ?? s.error} />
      {cur.loading && !v ? <ListSkeleton rows={2} /> : null}
      {v ? (
        <div className="table-wrap"><table className="data">
          <thead><tr><th>Rolle</th><th>Recht</th></tr></thead>
          <tbody>
            {ROWS.map((r) => (
              <tr key={r.role}>
                <td>{ROLE_LABEL[r.role]}<div className="body-s muted">{r.hint}</div></td>
                <td><div className="segmented small" role="group" aria-label={`Links: ${ROLE_LABEL[r.role]}`}>
                  {r.levels.map((l) => <button key={l} type="button" aria-pressed={v[r.role] === l} onClick={() => setV({ ...v, [r.role]: l })}>{LEVEL_LABEL[l]}</button>)}
                </div></td>
              </tr>
            ))}
            <tr><td>{ROLE_LABEL['admin']}</td><td><span className="chip tone-neutral">immer Bearbeiten</span></td></tr>
          </tbody>
        </table></div>
      ) : null}
      <div className="row">
        <button className="btn filled" disabled={s.busy || !dirty} onClick={() => v && void s.save(() => api.put('/api/admin/links-access', v), 'Rechte gespeichert', cur.reload)}>Speichern</button>
      </div>
    </section>
  );
}
