import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import type { ModuleId } from '../api/types';
import { Confirm } from '../components/forms';
import { Icon } from '../components/Icon';
import { useModules } from '../components/Modules';
import type { Person } from '../components/PeoplePicker';
import { ErrorBanner, ListSkeleton, useApi, useSaver } from '../components/ui';
import { AREAS } from '../util/modules';

interface Area { enabled: boolean; sidebar: boolean; managers?: Person[] }
type State = Record<ModuleId, Area>;

/** Schalter der Buchungsbereiche; bleibt für die Administration erreichbar, auch wenn ein Bereich aus ist. */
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
  const menu = (sidebar: boolean) => s.save(async () => { onChange(await api.put<State>(url, { sidebar })); refresh(); }, `${area.title} ${sidebar ? 'in der Seitenleiste eingeblendet' : 'aus der Seitenleiste ausgeblendet'}`);
  return (
    <section className="card stack" aria-labelledby={`mod-${area.id}`}>
      <div className="row between">
        <h3 id={`mod-${area.id}`} className="title-l row mt-0 mb-0"><Icon name={area.icon} /> {area.title}</h3>
        <span className={`chip ${state.enabled ? 'tone-success' : 'tone-neutral'}`}>{state.enabled ? 'eingeschaltet' : 'ausgeschaltet'}</span>
      </div>
      <p className="body-m muted mt-0 mb-0">{area.desc}</p>
      <ErrorBanner error={s.error} />
      <label className="notif-switch">
        <span className="body-m"><strong>Eingeschaltet</strong><br />
          <span className="muted">{state.enabled ? <>Alle können die <Link to={area.to}>{area.title}</Link> nutzen.</> : 'Niemand sieht den Bereich, auch Sie selbst nicht. Die Daten bleiben gespeichert.'}</span></span>
        <input type="checkbox" role="switch" className="switch" aria-label={`${area.title} einschalten`} checked={state.enabled} disabled={s.busy}
          onChange={(e) => (e.target.checked ? void turn(true) : setAsk(true))} />
      </label>
      {state.enabled ? <>
        <label className="notif-switch">
          <span className="body-m"><strong>In der Seitenleiste zeigen</strong><br />
            <span className="muted">{state.sidebar ? 'Der Menüpunkt ist bei allen da.' : 'Kein Menüpunkt, der Bereich steht nur im Katalog unter „Buchungen“.'}</span></span>
          <input type="checkbox" role="switch" className="switch" aria-label={`${area.title} in der Seitenleiste zeigen`} checked={state.sidebar} disabled={s.busy}
            onChange={(e) => void menu(e.target.checked)} />
        </label>
        <hr />
        <div className="row between">
          <h4 className="title-m mt-0 mb-0">{area.role ? `Rolle ${area.role.name}` : 'Verwaltung'}</h4>
          {area.role ? <Link className="btn tonal small" to="/admin/rollen" aria-label={`Rolle ${area.role.name} vergeben`}>Rolle vergeben</Link> : null}
          {area.managed ? <Link className="btn tonal small" to={area.managed.to}>{area.managed.label}</Link> : null}
        </div>
        {area.managed ? <p className="body-m mt-0 mb-0">{area.managed.text}</p> : null}
        {!area.role ? null : state.managers?.length ? (
          <ul className="side-list">{state.managers.map((p) => <li key={p.sub}><strong>{p.name}</strong> <span className="body-s muted">{p.username}</span></li>)}</ul>
        ) : <p className="body-m mt-0 mb-0">Noch niemand hat diese Rolle, Anfragen gehen an die Administration.</p>}
      </> : null}
      {ask ? (
        <Confirm title={`${area.title} ausschalten?`} label="Ausschalten" onClose={() => setAsk(false)}
          text="Menüpunkt, Katalogeintrag, Seiten und Meldungen verschwinden sofort bei allen, auch bei der Administration. Alle Daten bleiben gespeichert und sind nach dem Einschalten wieder da."
          onYes={async () => { await turn(false); setAsk(false); }} />
      ) : null}
    </section>
  );
}
