import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import type { ModuleId } from '../api/types';
import { Confirm } from '../components/forms';
import { Icon } from '../components/Icon';
import { useModules } from '../components/Modules';
import { ErrorBanner, ListSkeleton, useApi, useSaver } from '../components/ui';

interface Person { sub: string; name: string; username: string }
interface Area { enabled: boolean; managers: Person[] }
type State = Record<ModuleId, Area>;
const AREAS: { id: ModuleId; title: string; icon: string; to: string; text: string; team: string; teamText: string }[] = [
  { id: 'fleet', title: 'Fahrzeugbuchung', icon: 'car', to: '/fahrzeuge', text: 'Fahrzeuge buchen, freigeben, ausgeben und zurücknehmen.',
    team: 'KFZ-Stelle', teamText: 'gibt Buchungen frei und verwaltet Fahrzeuge, Fahraufträge, Schäden und Sperren' },
  { id: 'rooms', title: 'Raumbuchung', icon: 'door', to: '/raeume', text: 'Belegung ansehen und Räume buchen.',
    team: 'Raumverwaltung', teamText: 'legt Räume an, bestätigt Anfragen und sieht, wer gebucht hat' },
];

/** Schalter und Zuständige; bleibt für die Administration erreichbar, auch wenn ein Bereich aus ist. */
export function ModulesAdmin() {
  const cur = useApi(() => api.get<State>('/api/admin/modules'), []);
  return (
    <>
      <ErrorBanner error={cur.error} />
      {cur.loading && !cur.data ? <ListSkeleton rows={2} /> : null}
      {cur.data ? <div className="grid cols-2">{AREAS.map((a) => <AreaCard key={a.id} area={a} state={cur.data![a.id]} onChange={cur.setData} />)}</div> : null}
    </>
  );
}

function AreaCard({ area, state, onChange }: { area: (typeof AREAS)[number]; state: Area; onChange: (s: State) => void }) {
  const s = useSaver();
  const { refresh } = useModules();
  const [ask, setAsk] = useState(false);
  const url = `/api/admin/modules/${area.id}`;
  const turn = (enabled: boolean) => s.save(async () => { onChange(await api.put<State>(url, { enabled })); refresh(); }, `${area.title} ${enabled ? 'eingeschaltet' : 'ausgeschaltet'}`);
  return (
    <section className="card stack" aria-labelledby={`mod-${area.id}`}>
      <div className="row between">
        <h3 id={`mod-${area.id}`} className="title-l row mt-0 mb-0"><Icon name={area.icon} /> {area.title}</h3>
        <span className={`chip ${state.enabled ? 'tone-success' : 'tone-neutral'}`}>{state.enabled ? 'eingeschaltet' : 'ausgeschaltet'}</span>
      </div>
      <p className="body-m muted mt-0 mb-0">{area.text}</p>
      <ErrorBanner error={s.error} />
      <label className="notif-switch">
        <span className="body-m"><strong>Für alle sichtbar</strong><br />
          <span className="muted">{state.enabled ? <>Menüpunkt und Seite <Link to={area.to}>{area.title}</Link> sind da.</> : 'Niemand sieht den Bereich, auch Sie selbst nicht. Die Daten bleiben gespeichert.'}</span></span>
        <input type="checkbox" role="switch" className="switch" aria-label={`${area.title} für alle sichtbar`} checked={state.enabled} disabled={s.busy}
          onChange={(e) => (e.target.checked ? void turn(true) : setAsk(true))} />
      </label>
      <hr />
      <h4 className="title-m mt-0 mb-0">{area.team}</h4>
      <p className="body-m muted mt-0 mb-0">Wer hier steht, {area.teamText}. Die Administration darf das immer.</p>
      {state.managers.length ? (
        <ul className="side-list">
          {state.managers.map((p) => (
            <li key={p.sub} className="row between">
              <span><strong>{p.name}</strong> <span className="body-s muted">{p.username}</span></span>
              <button type="button" className="icon-btn" disabled={s.busy} title="Entfernen" aria-label={`${p.name} aus ${area.team} entfernen`}
                onClick={() => void s.save(async () => onChange(await api.post<State>(`${url}/managers/delete`, { sub: p.sub })), `${p.name} entfernt`)}><Icon name="close" size={18} /></button>
            </li>
          ))}
        </ul>
      ) : <p className="body-m mt-0 mb-0">Noch niemand eingetragen, Anfragen gehen an die Administration.</p>}
      <PersonSearch team={area.team} taken={state.managers} busy={s.busy}
        onPick={(p) => s.save(async () => onChange(await api.post<State>(`${url}/managers`, { sub: p.sub })), `${p.name} hinzugefügt`)} />
      {ask ? (
        <Confirm title={`${area.title} ausschalten?`} label="Ausschalten" onClose={() => setAsk(false)}
          text="Menüpunkt, Seiten und Meldungen verschwinden sofort bei allen, auch bei der Administration. Alle Daten bleiben gespeichert und sind nach dem Einschalten wieder da."
          onYes={async () => { await turn(false); setAsk(false); }} />
      ) : null}
    </section>
  );
}

function PersonSearch({ team, taken, busy, onPick }: { team: string; taken: Person[]; busy: boolean; onPick: (p: Person) => Promise<boolean> }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Person[] | null>(null);
  useEffect(() => {
    const term = q.trim();
    setHits(null);
    if (term.length < 2) return;
    let alive = true;
    const t = window.setTimeout(() => {
      api.get<{ items: Person[] }>('/api/admin/modules/people', { q: term }).then((r) => { if (alive) setHits(r.items); }).catch(() => { if (alive) setHits([]); });
    }, 250);
    return () => { alive = false; window.clearTimeout(t); };
  }, [q]);
  const free = hits?.filter((h) => !taken.some((p) => p.sub === h.sub));
  return (
    <div className="stack gap-sm">
      <div className="search">
        <Icon name="search" />
        <input className="input" type="search" maxLength={100} value={q} onChange={(e) => setQ(e.target.value)} aria-label={`Person für ${team} suchen`} placeholder="Person hinzufügen: Name oder Benutzername" />
      </div>
      {free?.length ? (
        <ul className="side-list">
          {free.map((p) => (
            <li key={p.sub} className="row between">
              <span><strong>{p.name}</strong> <span className="body-s muted">{p.username}</span></span>
              <button type="button" className="btn tonal small" disabled={busy} aria-label={`${p.name} hinzufügen`} onClick={() => void onPick(p).then((ok) => { if (ok) setQ(''); })}>Hinzufügen</button>
            </li>
          ))}
        </ul>
      ) : null}
      {hits && !free?.length ? <span className="body-s muted" role="status">{hits.length ? 'Schon eingetragen.' : 'Niemand gefunden. Die Person muss sich einmal am Portal angemeldet haben.'}</span> : null}
    </div>
  );
}
