import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { Icon } from '../components/Icon';
import { EmptyState, ErrorBanner, ListSkeleton, useApi, useSaver } from '../components/ui';
import { fmtDateTime } from '../util/format';

/* ================================================================ Pilotgruppe */
interface PilotRow {
  username: string; note: string | null; added_at: string; added_by_name: string | null;
  name: string | null; email: string | null; last_seen: string | null;
}

/** Konten, die bei gesperrtem Zugang im Modus „nur Pilotgruppe“ trotzdem hineindürfen. */
export function PilotAdmin() {
  const list = useApi(() => api.get<{ items: PilotRow[] }>('/api/admin/pilot'), []);
  const lock = useApi(() => api.get<{ enabled: boolean; pilot?: boolean }>('/api/support/access-lock'), []);
  const [input, setInput] = useState('');
  const [note, setNote] = useState('');
  const s = useSaver();
  const names = [...new Set(input.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean))];
  const invalid = names.filter((n) => !/^[a-z0-9._@-]{2,64}$/.test(n));

  const add = () => s.save(async () => { await api.post('/api/admin/pilot', { usernames: names, note: note.trim() }); setInput(''); setNote(''); },
    names.length === 1 ? 'Zur Pilotgruppe hinzugefügt' : `${names.length} Konten zur Pilotgruppe hinzugefügt`, list.reload);
  const remove = (u: string) => s.save(() => api.post('/api/admin/pilot/delete', { usernames: [u] }), 'Aus der Pilotgruppe entfernt', list.reload);

  const mode = !lock.data ? null : !lock.data.enabled ? 'open' : lock.data.pilot ? 'pilot' : 'locked';
  return (
    <section className="card stack" aria-labelledby="pilot-title">
      <div className="row between wrap">
        <h2 id="pilot-title" className="title-l row"><Icon name="group" /> Pilotgruppe</h2>
        {mode ? <span className={`chip ${mode === 'pilot' ? 'tone-success' : mode === 'locked' ? 'tone-error' : 'tone-neutral'}`}>
          {mode === 'pilot' ? 'aktiv – nur Pilotgruppe' : mode === 'locked' ? 'Portal ganz gesperrt' : 'Portal für alle offen'}</span> : null}
      </div>
      <p className="body-m muted">Für den Test mit einer begrenzten Nutzerzahl: Hier eingetragene Personalnummern kommen ins Portal, obwohl der Zugang für Mitarbeitende gesperrt ist.
        Aktiv ist das nur, wenn unter <Link to="/admin#zugang">Übersicht → Zugang für Mitarbeitende</Link> „gesperrt, Pilotgruppe zugelassen“ eingestellt ist. UHD und Administration haben immer Zugang.
        Konten der Pilotgruppe registrieren sich wie gewohnt; die Personalnummer kann schon vorher eingetragen werden.</p>
      {mode && mode !== 'pilot' ? (
        <div className="banner tone-info"><Icon name="info" />
          <div>{mode === 'open' ? 'Das Portal ist derzeit für alle Mitarbeitenden offen – die Liste wirkt erst bei gesperrtem Zugang.' : 'Der Zugang ist voll gesperrt – auch die Pilotgruppe kommt nicht hinein.'}{' '}
            <Link to="/admin#zugang">Einstellung ändern</Link></div>
        </div>
      ) : null}
      <ErrorBanner error={list.error ?? s.error} />
      <div className="form-grid">
        <div className={`field span-all ${invalid.length ? 'invalid' : ''}`}>
          <label htmlFor="pilot-add">Personalnummern hinzufügen</label>
          <textarea id="pilot-add" className="textarea" rows={2} value={input} onChange={(e) => setInput(e.target.value)}
            placeholder="z. B. 10012345 10067890 – mehrere durch Leerzeichen, Komma oder Zeilenumbruch getrennt" />
          <span className="supporting">{invalid.length ? `Ungültig: ${invalid.join(', ')}` : names.length ? `${names.length} Eintrag/Einträge` : 'Benutzername = Personalnummer'}</span>
        </div>
        <div className="field"><label htmlFor="pilot-note">Notiz (optional)</label>
          <input id="pilot-note" className="input" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="z. B. Pilot Einkauf" /></div>
      </div>
      <div className="row">
        <button className="btn filled" disabled={s.busy || !names.length || invalid.length > 0 || names.length > 300} onClick={() => void add()}>
          <Icon name="person_add" size={18} /> Hinzufügen</button>
      </div>
      {list.loading ? <ListSkeleton /> : list.data && list.data.items.length > 0 ? (
        <div className="table-wrap"><table className="data">
          <thead><tr><th>Personalnummer</th><th>Person</th><th>Zuletzt im Portal</th><th>Notiz</th><th /></tr></thead>
          <tbody>{list.data.items.map((r) => (
            <tr key={r.username}>
              <td className="mono">{r.username}</td>
              <td>{r.name ? <>{r.name}<br /><span className="body-s muted">{r.email}</span></> : <span className="muted">noch nicht registriert</span>}</td>
              <td>{r.last_seen && r.name ? fmtDateTime(r.last_seen) : '–'}</td>
              <td>{r.note ?? ''}<div className="body-s muted">{r.added_by_name ? `${r.added_by_name}, ` : ''}{fmtDateTime(r.added_at)}</div></td>
              <td><button className="btn small text" disabled={s.busy} onClick={() => void remove(r.username)} aria-label={`${r.username} entfernen`}><Icon name="delete" size={16} />Entfernen</button></td>
            </tr>
          ))}</tbody>
        </table></div>
      ) : <EmptyState icon="group" title="Noch niemand in der Pilotgruppe" />}
    </section>
  );
}

/* ================================================================ Feedback */
type Mood = 'good' | 'neutral' | 'bad';
interface FeedbackRow {
  id: string; mood: Mood; message: string; page: string | null; created_at: string; done_at: string | null;
  author_name: string | null; author_username: string | null; done_by_name: string | null;
}
const MOOD: Record<Mood, { label: string; tone: string; icon: string }> = {
  good: { label: 'Gut', tone: 'tone-success', icon: 'check' },
  neutral: { label: 'Geht so', tone: 'tone-neutral', icon: 'info' },
  bad: { label: 'Hat gestört', tone: 'tone-error', icon: 'warning' },
};

export function PortalFeedbackAdmin() {
  const [state, setState] = useState<'open' | 'done' | 'all'>('open');
  const list = useApi(() => api.get<{ items: FeedbackRow[]; counts: { open: number; good: number; neutral: number; bad: number } }>('/api/admin/portal-feedback', { state }), [state]);
  const s = useSaver();
  const mark = (id: string, done: boolean) => s.save(() => api.post(`/api/admin/portal-feedback/${id}/done`, { done }), done ? 'Als erledigt markiert' : 'Wieder offen', list.reload);
  const c = list.data?.counts;
  return (
    <section className="card stack" aria-labelledby="pf-title">
      <div className="row between wrap">
        <h2 id="pf-title" className="title-l row"><Icon name="chat" /> Feedback zum Portal</h2>
        <div className="segmented" role="group" aria-label="Filter">
          {(['open', 'done', 'all'] as const).map((v) => (
            <button key={v} type="button" aria-pressed={state === v} onClick={() => setState(v)}>{v === 'open' ? `Offen${c ? ` (${c.open})` : ''}` : v === 'done' ? 'Erledigt' : 'Alle'}</button>
          ))}
        </div>
      </div>
      <p className="body-m muted">Rückmeldungen über den Knopf <em>Feedback</em> in der Seitenleiste. Neue Einträge melden sich in der Glocke. Erledigtes wird nach 365 Tagen gelöscht.</p>
      {c ? <div className="row wrap body-m">
        <span className="chip tone-success">Gut: {c.good}</span><span className="chip tone-neutral">Geht so: {c.neutral}</span><span className="chip tone-error">Hat gestört: {c.bad}</span>
      </div> : null}
      <ErrorBanner error={list.error ?? s.error} />
      {list.loading ? <ListSkeleton /> : list.data && list.data.items.length > 0 ? (
        <ul className="plain-list stack">
          {list.data.items.map((f) => (
            <li key={f.id} className="card outlined stack gap-sm">
              <div className="row between wrap">
                <span className="row wrap"><span className={`chip ${MOOD[f.mood].tone}`}><Icon name={MOOD[f.mood].icon} size={14} />{MOOD[f.mood].label}</span>
                  <span className="body-s muted">{fmtDateTime(f.created_at)} · {f.author_name ? <>{f.author_name} (<span className="mono">{f.author_username}</span>)</> : 'ohne Namen'}{f.page ? <> · Seite <span className="mono">{f.page}</span></> : null}</span></span>
                {f.done_at
                  ? <button className="btn small text" disabled={s.busy} onClick={() => void mark(f.id, false)}><Icon name="undo" size={16} />Wieder öffnen</button>
                  : <button className="btn small tonal" disabled={s.busy} onClick={() => void mark(f.id, true)}><Icon name="check" size={16} />Erledigt</button>}
              </div>
              <p className="body-m pre">{f.message}</p>
              {f.done_at ? <span className="body-s muted">Erledigt {fmtDateTime(f.done_at)}{f.done_by_name ? ` von ${f.done_by_name}` : ''}</span> : null}
            </li>
          ))}
        </ul>
      ) : <EmptyState icon="chat" title={state === 'open' ? 'Kein offenes Feedback' : 'Kein Feedback'} />}
    </section>
  );
}
