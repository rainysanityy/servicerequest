import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import type { AreaId, NavId, Role } from '../api/types';
import { Confirm } from '../components/forms';
import { Icon } from '../components/Icon';
import { useModules } from '../components/Modules';
import type { Person } from '../components/PeoplePicker';
import { ErrorBanner, ListSkeleton, useApi, useSaver } from '../components/ui';
import { NAV, SWITCHABLE } from '../util/modules';

interface AreaState {
  enabled: boolean; roles: Record<Role, boolean>;
  /** nur Links: bearbeitet der UHD die Liste? */ uhdEdits?: boolean;
  /** nur Buchungen: wirkt die Verwalterrolle, und wer hat sie? */ manager?: boolean; managers?: Person[];
  /** nur Fahrzeuge/Räume: Höchstzahl offener Buchungen je Person, 0 = unbegrenzt */ maxOpen?: number;
}
type State = Record<AreaId, AreaState> & { /** ausgeblendete Menüpunkte */ hiddenNav: Record<Role, NavId[]> };
type Switchable = (typeof SWITCHABLE)[number];
const ROLES: Role[] = ['user', 'first-level', 'admin'];
/** Kurz, damit die Spalten schmal bleiben */
const LABEL: Record<Role, string> = { user: 'Mitarbeitende', 'first-level': 'UHD', admin: 'Administration' };

/** Was nach dem Umschalten liegen bliebe, weil es niemand mehr sieht */
function gap(id: AreaId, s: AreaState): string | null {
  const named = !!s.manager && !!s.managers?.length;
  const others = s.roles.user || s.roles['first-level'];
  if (!s.enabled) return null;
  if (id === 'appointments' && s.roles.user && !s.roles['first-level'] && !named) return 'Mitarbeitende können Termine buchen, weder UHD noch Terminverwalter sehen sie aber.';
  if (id === 'fleet' && others && !s.roles.admin && !named) return `Anfragen sieht zurzeit niemand: ${s.manager ? 'Vergeben Sie die Rolle Fahrzeugverwalter' : 'Schalten Sie Verwalter ein'} oder schalten Sie den Bereich für die Administration ein.`;
  if (id === 'rooms' && others && !s.roles.admin) return s.manager ? 'Anfragen für Räume ohne zugewiesene Person sieht zurzeit niemand.' : 'Anfragen sieht zurzeit niemand.';
  return null;
}

/**
 * Bereiche mal Rollen. Die Seite hängt nur an der Rolle Administration und bleibt erreichbar, auch wenn dort alles aus ist.
 */
export function ModulesAdmin() {
  const cur = useApi(() => api.get<State>('/api/admin/modules'), []);
  const s = useSaver();
  const { refresh } = useModules();
  const [ask, setAsk] = useState<Switchable | null>(null);
  const put = (a: Switchable, body: object, done: string) =>
    s.save(async () => { cur.setData(await api.put<State>(`/api/admin/modules/${a.id}`, body)); refresh(); }, `${a.title}: ${done}`);
  const putNav = (n: (typeof NAV)[number], role: Role, on: boolean) =>
    s.save(async () => { cur.setData(await api.put<State>(`/api/admin/navigation/${n.id}`, { role, on })); refresh(); },
      `${n.title}: Menüpunkt für ${LABEL[role]} ${on ? 'eingeblendet' : 'ausgeblendet'}`);
  return (
    <div className="stack">
      <ErrorBanner error={cur.error ?? s.error} />
      {cur.loading && !cur.data ? <ListSkeleton rows={4} /> : null}
      {cur.data ? (
        <div className="table-wrap area-matrix"><table className="data">
          <thead><tr>
            <th scope="col">Bereich</th><th scope="col">Für alle</th>
            {ROLES.map((r) => <th key={r} scope="col">{LABEL[r]}</th>)}
            <th scope="col">Verwalter</th><th scope="col">Weitere Einstellungen</th>
          </tr></thead>
          <tbody>
            {SWITCHABLE.map((a) => {
              const st = cur.data![a.id];
              const warn = gap(a.id, st);
              return (
                <tr key={a.id} className={st.enabled ? undefined : 'area-off'}>
                  <td role="rowheader"><div className="area-name">
                    <span className={`tile-icon small ${a.tone}`} data-hue={a.hue}><Icon name={a.icon} size={18} /></span>
                    <span><span className="title-m">{a.title}</span><span className="body-s muted">{a.desc}</span></span>
                  </div></td>
                  <td data-label="Für alle">
                    <input type="checkbox" role="switch" className="switch" aria-label={`${a.title} einschalten`} checked={st.enabled} disabled={s.busy}
                      onChange={(e) => (e.target.checked ? void put(a, { enabled: true }, 'eingeschaltet') : setAsk(a))} />
                  </td>
                  {ROLES.map((r) => (
                    <td key={r} data-label={LABEL[r]}>
                      <input type="checkbox" role="switch" className="switch" aria-label={`${a.title} für ${LABEL[r]}`} checked={st.roles[r]} disabled={s.busy || !st.enabled}
                        onChange={(e) => void put(a, { role: r, on: e.target.checked }, `für ${LABEL[r]} ${e.target.checked ? 'eingeschaltet' : 'ausgeschaltet'}`)} />
                    </td>
                  ))}
                  {a.booking ? (
                    <td data-label="Verwalter">
                      <input type="checkbox" role="switch" className="switch" aria-label={`${a.title} für Verwalter`} checked={!!st.manager} disabled={s.busy || !st.enabled}
                        onChange={(e) => void put(a, { role: 'manager', on: e.target.checked }, `für Verwalter ${e.target.checked ? 'eingeschaltet' : 'ausgeschaltet'}`)} />
                    </td>
                  ) : <td />}
                  <td className="area-more">
                    {st.enabled ? <Details a={a} st={st} busy={s.busy} put={put} /> : <span className="body-s muted">Für alle aus. Daten und Einstellungen je Rolle bleiben gespeichert.</span>}
                    {warn ? <p className="body-s area-warn" role="status"><Icon name="warning" size={16} /><span>{warn}</span></p> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
      ) : null}
      {cur.data ? (
        <section className="stack gap-sm" aria-labelledby="areas-nav">
          <div>
            <h3 id="areas-nav" className="title-m mt-0 mb-0">Menüpunkte links</h3>
            <p className="body-m muted mt-0 mb-0">Blendet nur den Menüpunkt aus. Die Seite selbst bleibt erreichbar, über das Kontomenü oben rechts oder bei Buchungen über den Katalog.</p>
          </div>
          <div className="table-wrap area-matrix nav-matrix"><table className="data">
            <thead><tr>
              <th scope="col">Menüpunkt</th>
              {ROLES.map((r) => <th key={r} scope="col">{LABEL[r]}</th>)}
              <th scope="col">Ausgeblendet erreichbar über</th>
            </tr></thead>
            <tbody>
              {NAV.map((n) => (
                <tr key={n.id}>
                  <td role="rowheader"><div className="area-name"><Icon name={n.icon} size={20} /><span className="title-m">{n.title}</span></div></td>
                  {ROLES.map((r) => {
                    if (n.staff && r === 'user') return <td key={r} data-label={LABEL[r]}><span className="muted" title="Diese Rolle hat die Seite nicht">–</span></td>;
                    // Ist der ganze Bereich oben aus, gibt es auch keinen Menüpunkt
                    const id = SWITCHABLE.find((a) => a.id === n.id)?.id;
                    const area = id ? cur.data![id] : null;
                    const gone = !!area && !(area.enabled && area.roles[r]);
                    return (
                      <td key={r} data-label={LABEL[r]}>
                        <input type="checkbox" role="switch" className="switch" aria-label={`Menüpunkt ${n.title} für ${LABEL[r]}`} title={gone ? 'Der Bereich ist oben ausgeschaltet' : undefined}
                          checked={!cur.data!.hiddenNav[r].includes(n.id)} disabled={s.busy || gone} onChange={(e) => void putNav(n, r, e.target.checked)} />
                      </td>
                    );
                  })}
                  <td className="nav-way body-s muted">{n.way}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </section>
      ) : null}
      <section className="card stack" aria-labelledby="areas-how">
        <h3 id="areas-how" className="title-m mt-0 mb-0">So wirken die Schalter</h3>
        <ul className="area-notes body-m">
          <li>Ausgeschaltet ist der Bereich für diese Rolle weg: Menüpunkt, Katalog, Startseite, Meldungen und auch die direkte Adresse. Änderungen gelten sofort.</li>
          <li>Es zählt die höchste Rolle einer Person: Für UHD-Mitarbeitende gilt nur die Spalte UHD, für Admins nur die Spalte Administration.</li>
          <li>Fahrzeug-, Raum- und Terminverwalter sind zusätzliche Rollen aus <Link to="/admin/rollen">Benutzer &amp; Rollen</Link>. Für sie zählt in ihrem Bereich die Spalte Verwalter, und ihr Menüpunkt ist immer da.</li>
          <li>Soll ein Bereich nur für Verwalter da sein, schalten Sie Mitarbeitende und UHD aus und lassen Verwalter an.</li>
          <li>Design wählen: Rollen ohne diesen Schalter sehen immer das Design Standard, auch wenn jemand vorher Apple gewählt hatte.</li>
          <li>Der Menüpunkt Admin bleibt für die Administration immer da. Sie können sich hier also nicht aussperren.</li>
        </ul>
      </section>
      {ask ? (
        <Confirm title={`${ask.title} ausschalten?`} label="Ausschalten" onClose={() => setAsk(null)}
          text={ask.id === 'design' ? 'Alle sehen sofort das Design Standard, auch die Administration. Nach dem Einschalten gilt wieder die eigene Wahl.'
            : 'Der Bereich verschwindet sofort bei allen, auch bei der Administration. Alle Daten bleiben gespeichert und sind nach dem Einschalten wieder da.'}
          onYes={async () => { await put(ask, { enabled: false }, 'ausgeschaltet'); setAsk(null); }} />
      ) : null}
    </div>
  );
}

function Details({ a, st, busy, put }: { a: Switchable; st: AreaState; busy: boolean; put: (a: Switchable, body: object, done: string) => Promise<unknown> }) {
  // Links in den Bereich nur, wenn er für die eigene Rolle an ist
  const visible = useModules().level(a.id) !== 'off';
  const b = a.booking;
  return (
    <>
      {a.id === 'links' ? (
        <label className="checkbox"><input type="checkbox" checked={!!st.uhdEdits} disabled={busy || !st.roles['first-level']}
          onChange={(e) => void put(a, { uhdEdits: e.target.checked }, e.target.checked ? 'UHD darf bearbeiten' : 'UHD darf nur ansehen')} />
          <span>UHD darf Links bearbeiten <span className="muted">(Admins immer)</span></span></label>
      ) : null}
      {b ? (
        <span className="body-s"><span className="muted">{b.role.name}: {st.managers?.length ? st.managers.map((p) => p.name).join(', ') : 'noch niemand'}.</span>{' '}
          <Link to="/admin/rollen">Rolle vergeben</Link>{b.settings && visible ? <> · <Link to={b.settings.to}>{b.settings.label}</Link></> : null}</span>
      ) : null}
      {st.maxOpen !== undefined ? (
        <label className="body-s cap-setting">Offene Buchungen je Person:{' '}
          <CapInput value={st.maxOpen} busy={busy}
            onSave={(n) => void put(a, { maxOpen: n }, n === 0 ? 'ohne Obergrenze' : `höchstens ${n} offene je Person`)} />
          {' '}<span className="muted">(0 = unbegrenzt)</span></label>
      ) : null}
    </>
  );
}

/** Zahlfeld für die Obergrenze; speichert beim Verlassen oder mit Enter, erst wenn der Wert sich ändert. */
function CapInput({ value, busy, onSave }: { value: number; busy: boolean; onSave: (n: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const n = Math.round(Number(text));
    if (Number.isFinite(n) && n >= 0 && n <= 50 && n !== value) onSave(n);
    else setText(String(value));
  };
  return (
    <input type="number" className="input input-cap" inputMode="numeric" min={0} max={50} step={1} value={text} disabled={busy}
      aria-label="Höchstzahl offener Buchungen je Person, 0 ist unbegrenzt"
      onChange={(e) => setText(e.target.value)} onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
  );
}
