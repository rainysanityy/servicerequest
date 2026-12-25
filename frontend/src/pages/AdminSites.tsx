/**
 * Administration → Dienststellen, nur für die Administration des ganzen Portals: Übersicht mit einer Karte je
 * Dienststelle, Rechte und Konten im Vergleich, dazu je Dienststelle eine Seite mit allem, was sich für sie einstellen lässt.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api/client';
import type { Level, RightArea } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { getRuntimeConfig } from '../auth/keycloak';
import { Icon } from '../components/Icon';
import { Dialog, EmptyState, ErrorBanner, ListSkeleton, Segmented, useApi, useSaver, useSnackbar } from '../components/ui';
import { AnnouncementAdmin, ReplyTemplatesAdmin, SlaAdmin, SolutionsAdmin } from './AdminSiteSettings';

type Rights = Record<RightArea, Level>;
interface SiteRow {
  id: string; name: string; active: boolean; sees_all: boolean; rights: Rights;
  tickets: number; open_tickets: number; unassigned: number; overdue: number; approvals: number; people: number;
  /** hours: Kurztext, null = keine; *_checked: für diese Dienststelle gespeichert oder bestätigt, sonst noch Startwerte */
  phone: string; hours: string | null; hours_checked: boolean; sla_checked: boolean;
  announcement: boolean; solutions: number; templates: number; links: number;
}
/** views: null = nicht beschränkt, sonst die weiteren Dienststellen, die das Konto einsieht */
interface Account { sub: string; name: string; username: string; admin: boolean; siteIds: string[]; views: string[] | null }
interface SitesInfo { items: SiteRow[]; accounts: Account[]; linksForUsers: 'none' | 'read'; openWithoutSite: number; werkbankUrl: string | null }

const BASE = '/admin/dienststellen';

const LEVEL: Record<Level, string> = { none: 'Aus', read: 'Ansehen', write: 'Bearbeiten' };
/** Bereiche der UHD-Rolle; `levels` ohne „read“ = nur an oder aus. */
const AREAS: { key: RightArea; label: string; hint: string; levels: [Level, string][] }[] = [
  { key: 'accounts', label: 'Konten', hint: 'Konten finden; mit „Bearbeiten“ Passwort und Zwei-Faktor zurücksetzen.', levels: [['none', LEVEL.none], ['read', LEVEL.read], ['write', LEVEL.write]] },
  { key: 'approvers', label: 'Abteilungsleitungen', hint: 'Mit „Bearbeiten“ freischalten, ablehnen und entziehen.', levels: [['none', LEVEL.none], ['read', LEVEL.read], ['write', LEVEL.write]] },
  { key: 'stats', label: 'Support-Statistik', hint: 'Kennzahlen und Prognose der eigenen Dienststelle; dazu der XML-Export.', levels: [['none', LEVEL.none], ['read', LEVEL.read], ['write', 'Ansehen + Export']] },
  { key: 'stock', label: 'Lager der Werkbank', hint: 'Bestände sehen; mit „Ausbuchen“ aus dem Ticket ausgeben.', levels: [['none', LEVEL.none], ['read', LEVEL.read], ['write', 'Ausbuchen']] },
  { key: 'onbehalf', label: 'Ticket für andere anlegen', hint: 'Zum Beispiel nach einem Anruf.', levels: [['none', LEVEL.none], ['write', 'An']] },
  { key: 'transfer', label: 'Ticket weitergeben', hint: 'An eine andere Dienststelle, etwa bei falscher Auswahl.', levels: [['none', LEVEL.none], ['write', 'An']] },
  { key: 'links', label: 'Seite „Links“', hint: 'Mit „Bearbeiten“ Links und Kategorien pflegen.', levels: [['none', LEVEL.none], ['read', LEVEL.read], ['write', LEVEL.write]] },
];

/* =============================================================== Einrichtung */
interface Step { key: string; title: string; done: boolean; detail: string; tab: string; action: string; confirm?: 'hours' | 'sla' }

/** Was zu einer Dienststelle gehört und ob es schon steht. */
function setupSteps(x: SiteRow, team: number): Step[] {
  const fallback = getRuntimeConfig()?.supportPhone;
  // Die Nummer aus der Installation gehört zum zentralen Service Desk; eine eigene braucht, wer nicht alle einsieht
  const phoneOk = !!x.phone || (x.sees_all && !!fallback);
  return [
    { key: 'team', title: 'Team', done: team > 0, tab: 'team', action: 'Konten zuordnen',
      detail: team ? `${team} ${team === 1 ? 'Konto' : 'Konten'} aus UHD und Administration` : 'Noch niemand zugeordnet. Tickets sieht nur, wer alle Dienststellen einsieht.' },
    { key: 'phone', title: 'Telefonnummer', done: phoneOk, tab: 'zeiten', action: 'Eintragen',
      detail: x.phone || (fallback ? `${fallback} (aus der Installation)` : 'Keine Nummer eingetragen') },
    { key: 'hours', title: 'Servicezeiten', done: !!x.hours && x.hours_checked, tab: 'zeiten', action: x.hours ? 'Ansehen' : 'Eintragen',
      detail: !x.hours ? 'Keine Servicezeiten eingetragen' : x.hours_checked ? x.hours : `Noch die Startwerte: ${x.hours}`, ...(x.hours && !x.hours_checked ? { confirm: 'hours' as const } : {}) },
    { key: 'sla', title: 'SLA-Fristen', done: x.sla_checked, tab: 'zeiten', action: 'Ansehen',
      detail: x.sla_checked ? 'Für diese Dienststelle festgelegt' : 'Noch die Startwerte der ersten Dienststelle', ...(x.sla_checked ? {} : { confirm: 'sla' as const }) },
  ];
}

const teamOf = (d: SitesInfo, id: string) => d.accounts.filter((a) => a.siteIds.includes(id));

/** Offene Arbeit an einer Dienststelle (gezählt wie in der Statistik, ohne gelöste Tickets); jede Zahl führt zur passenden Liste. */
function SiteNumbers({ x }: { x: SiteRow }) {
  const queue = (filter = '') => `/support?site=${x.id}${filter}&snoozed=all`;
  const items: { label: string; value: number; to: string; tone?: string }[] = [
    { label: 'Offen', value: x.open_tickets, to: queue() },
    { label: 'Überfällig', value: x.overdue, to: queue('&overdue=true'), tone: 'tone-error' },
    { label: 'Nicht zugewiesen', value: x.unassigned, to: queue('&assignee=unassigned'), tone: 'tone-warning' },
    { label: 'Wartende Konten', value: x.approvals, to: '/konten', tone: 'tone-warning' },
  ];
  return (
    <div className="site-numbers">
      {items.map((i) => (
        <Link key={i.label} to={i.to} className={`site-number ${i.value && i.tone ? i.tone : ''}`} aria-label={`${x.name}: ${i.value} ${i.label}`}>
          <strong>{i.value}</strong><span className="body-s">{i.label}</span></Link>
      ))}
    </div>
  );
}

function SiteChips({ x }: { x: SiteRow }) {
  return <>
    {x.sees_all ? <span className="chip tone-primary">sieht alle</span> : null}
    {x.active ? null : <span className="chip tone-neutral">nicht wählbar</span>}
    {x.announcement ? <span className="chip tone-info">Hinweis aktiv</span> : null}
  </>;
}

/* =============================================================== Rahmen */
function Tabs({ label, items }: { label: string; items: { to: string; label: string; end?: boolean; badge?: number }[] }) {
  return (
    <nav className="tabs site-tabs" aria-label={label}>
      {items.map((t) => <NavLink key={t.to} to={t.to} end={t.end} className="tab">{t.label}{t.badge ? <span className="chip tone-warning">{t.badge}<span className="sr-only"> offen</span></span> : null}</NavLink>)}
    </nav>
  );
}

export function SitesAdmin() {
  const { pathname } = useLocation();
  // Beim Wechsel der Seite neu laden: Zeiten, Fristen und Hinweis speichern ihre Seiten selbst
  const info = useApi(() => api.get<SitesInfo>('/api/admin/sites'), [pathname]);
  const d = info.data;
  if (!d) return info.loading ? <ListSkeleton rows={4} /> : <ErrorBanner error={info.error} />;
  const all = (body: ReactNode) => (
    <div className="stack">
      <Tabs label="Dienststellen" items={[{ to: BASE, label: 'Übersicht', end: true }, { to: `${BASE}/rechte`, label: 'UHD-Rechte' }, { to: `${BASE}/konten`, label: 'Konten zuordnen' }]} />
      <ErrorBanner error={info.error} />
      {body}
    </div>
  );
  return (
    <Routes>
      <Route index element={all(<SitesOverview d={d} reload={info.reload} />)} />
      <Route path="rechte" element={all(<><SiteRights items={d.items} reload={info.reload} /><LinksForUsers value={d.linksForUsers} reload={info.reload} /></>)} />
      <Route path="konten" element={all(<SiteAccounts items={d.items} accounts={d.accounts} reload={info.reload} />)} />
      <Route path=":siteId/*" element={<SiteDetail d={d} loading={info.loading} reload={info.reload} />} />
    </Routes>
  );
}

/* =============================================================== Übersicht */
function SitesOverview({ d, reload }: { d: SitesInfo; reload: () => void }) {
  const s = useSaver();
  const navigate = useNavigate();
  const [name, setName] = useState<string | null>(null);
  const noSite = d.accounts.filter((a) => !a.siteIds.length);
  const move = (i: number, by: number) => {
    const ids = d.items.map((x) => x.id);
    [ids[i], ids[i + by]] = [ids[i + by]!, ids[i]!];
    void s.save(() => api.put('/api/admin/sites/order', { ids }), 'Reihenfolge gespeichert', reload);
  };
  const create = () => {
    const n = name?.trim();
    if (!n) return;
    void s.save(async () => {
      const r = await api.post<{ id: string }>('/api/admin/sites', { name: n });
      navigate(`${BASE}/${r.id}`);
    }, `Dienststelle „${n}“ angelegt`);
  };
  return (
    <>
      {noSite.length ? (
        <div className="banner tone-warning" role="status"><Icon name="user_off" />
          <div><strong>Ohne Dienststelle: {noSite.map((a) => a.name).join(', ')}.</strong> Diese Konten sehen keine Tickets, Admin-Konten unter ihnen auch keinen Admin-Bereich. <Link to={`${BASE}/konten`}>Konten zuordnen</Link></div></div>
      ) : null}
      {d.openWithoutSite ? (
        <div className="banner tone-info" role="status"><Icon name="info" />
          <div>{d.openWithoutSite === 1 ? '1 offenes Ticket' : `${d.openWithoutSite} offene Tickets`} aus der Zeit vor der Trennung nach Dienststellen {d.openWithoutSite === 1 ? 'hat' : 'haben'} noch keine Dienststelle. Bis zur Zuordnung im Ticket unter „Dienststelle“ {d.openWithoutSite === 1 ? 'sieht es' : 'sehen sie'} nur, wer alle Dienststellen einsieht.</div></div>
      ) : null}
      {name === null ? <ErrorBanner error={s.error} /> : null}
      <div className="row between wrap">
        <span className="body-m muted">{d.items.length} {d.items.length === 1 ? 'Dienststelle' : 'Dienststellen'}
          {d.werkbankUrl ? <> · Lager und Dienststellen ohne Ticketsystem: <a href={d.werkbankUrl} target="_blank" rel="noopener noreferrer">in der Werkbank verwalten</a></> : null}</span>
        <button className="btn filled small" onClick={() => { s.setError(null); setName(''); }}><Icon name="add" size={18} /> Dienststelle hinzufügen</button>
      </div>
      <div className="site-cards">
        {d.items.map((x, i) => (
          <SiteCard key={x.id} x={x} team={teamOf(d, x.id)} actions={d.items.length > 1 ? <span className="row site-actions">
            <button className="icon-btn" disabled={s.busy || i === 0} onClick={() => move(i, -1)} aria-label={`${x.name} nach vorn`} title="Nach vorn"><Icon name="arrow_up" size={18} /></button>
            <button className="icon-btn" disabled={s.busy || i === d.items.length - 1} onClick={() => move(i, 1)} aria-label={`${x.name} nach hinten`} title="Nach hinten"><Icon name="arrow_down" size={18} /></button>
          </span> : null} />
        ))}
      </div>
      <Dialog open={name !== null} title="Dienststelle hinzufügen" onClose={() => setName(null)}
        actions={<>
          <button className="btn text" onClick={() => setName(null)}>Abbrechen</button>
          <button className="btn filled" disabled={s.busy || !name?.trim()} onClick={create}>Anlegen</button>
        </>}>
        <ErrorBanner error={s.error} />
        <div className="field">
          <label htmlFor="site-new">Name</label>
          <input id="site-new" className="input" maxLength={60} value={name ?? ''} onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !s.busy) { e.preventDefault(); create(); } }} />
        </div>
        <p className="body-m muted">Mit der Dienststelle entstehen Ticket-Warteschlange, UHD-Rolle, Servicezeiten und SLA-Fristen (Startwerte der ersten Dienststelle). Danach öffnet sich ihre Seite und zeigt, was noch einzurichten ist. Die neue Dienststelle sieht nur sich selbst.</p>
      </Dialog>
    </>
  );
}

function SiteCard({ x, team, actions }: { x: SiteRow; team: Account[]; actions: ReactNode }) {
  const steps = setupSteps(x, team.length);
  const open = steps.filter((t) => !t.done);
  const fact = (key: string) => steps.find((t) => t.key === key)!.detail;
  return (
    <section className="card stack site-card" aria-labelledby={`site-${x.id}`}>
      <div className="row between">
        <span className="row wrap gap-sm"><h3 id={`site-${x.id}`} className="title-l"><Link to={`${BASE}/${x.id}`}>{x.name}</Link></h3><SiteChips x={x} /></span>
        {actions}
      </div>
      <SiteNumbers x={x} />
      <dl className="kv">
        <div className="kv-row"><dt>Team</dt><dd>{team.length ? team.slice(0, 4).map((a) => a.name).join(', ') + (team.length > 4 ? ` und ${team.length - 4} weitere` : '') : 'niemand'}</dd></div>
        <div className="kv-row"><dt>Mitarbeitende</dt><dd>{x.people}</dd></div>
        <div className="kv-row"><dt>Telefon</dt><dd>{fact('phone')}</dd></div>
        <div className="kv-row"><dt>Servicezeiten</dt><dd>{x.hours ?? 'keine'}</dd></div>
      </dl>
      {open.length ? (
        <div className="stack gap-xs">
          <span className="label-l">Noch einzurichten</span>
          <span className="row wrap gap-sm">{open.map((t) => <Link key={t.key} className="chip tone-warning" to={`${BASE}/${x.id}/${t.tab}`} aria-label={`${t.title} für ${x.name} einrichten`}><Icon name="warning" size={16} />{t.title}</Link>)}</span>
        </div>
      ) : <span className="row gap-sm body-m muted"><Icon name="check" size={18} /> Vollständig eingerichtet</span>}
      <div className="row site-card-foot"><Link className="btn tonal small" to={`${BASE}/${x.id}`} aria-label={`${x.name} verwalten`}><Icon name="settings" size={18} /> Verwalten</Link></div>
    </section>
  );
}

/* =============================================================== Eine Dienststelle */
function SiteDetail({ d, loading, reload }: { d: SitesInfo; loading: boolean; reload: () => void }) {
  const { siteId, '*': tab = '' } = useParams();
  const navigate = useNavigate();
  const x = d.items.find((i) => i.id === siteId);
  // Gerade angelegt: Die Liste lädt noch
  if (!x) return loading ? <ListSkeleton rows={4} /> : <EmptyState title="Diese Dienststelle gibt es nicht (mehr)"><Link className="btn tonal" to={BASE}>Zur Übersicht</Link></EmptyState>;
  const team = teamOf(d, x.id);
  const base = `${BASE}/${x.id}`;
  const open = setupSteps(x, team.length).filter((t) => !t.done).length;
  return (
    <div className="stack">
      <div className="row between wrap site-head">
        <span className="row wrap gap-sm">
          <Link className="btn text small" to={BASE}><Icon name="back" size={18} /> Alle Dienststellen</Link>
          <h3 className="headline-s">{x.name}</h3><SiteChips x={x} />
        </span>
        {d.items.length > 1 ? (
          <select className="select" aria-label="Andere Dienststelle öffnen" value={x.id} onChange={(e) => navigate(`${BASE}/${e.target.value}${tab ? `/${tab}` : ''}`)}>
            {d.items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
        ) : null}
      </div>
      <Tabs label={`Einstellungen ${x.name}`} items={[
        { to: base, label: 'Überblick', end: true, badge: open }, { to: `${base}/team`, label: 'Team' }, { to: `${base}/rechte`, label: 'UHD-Rechte' },
        { to: `${base}/zeiten`, label: 'Zeiten & Fristen' }, { to: `${base}/hinweis`, label: 'Hinweis' }, { to: `${base}/inhalte`, label: 'Lösungen & Vorlagen' },
      ]} />
      <Routes>
        <Route index element={<SiteSummary x={x} team={team.length} reload={reload} activeCount={d.items.filter((i) => i.active).length} werkbankUrl={d.werkbankUrl} />} />
        <Route path="team" element={<div className={d.items.some((i) => i.sees_all && i.id !== x.id) ? 'admin-cols' : 'stack'} key={x.id}><SiteTeam x={x} accounts={d.accounts} reload={reload} /><SiteViewers x={x} d={d} reload={reload} /></div>} />
        <Route path="rechte" element={<SiteRights items={[x]} reload={reload} />} />
        <Route path="zeiten" element={<SlaAdmin key={x.id} site={x} />} />
        <Route path="hinweis" element={<AnnouncementAdmin key={x.id} site={x} />} />
        <Route path="inhalte" element={<div className="stack" key={x.id}><SolutionsAdmin site={x} /><ReplyTemplatesAdmin site={x} /></div>} />
        <Route path="*" element={<Navigate to={base} replace />} />
      </Routes>
    </div>
  );
}

function SiteSummary({ x, team, activeCount, werkbankUrl, reload }: { x: SiteRow; team: number; activeCount: number; werkbankUrl: string | null; reload: () => void }) {
  const s = useSaver();
  const base = `${BASE}/${x.id}`;
  return (
    <div className="stack">
      <SiteNumbers x={x} />
      <ErrorBanner error={s.error} />
      <div className="admin-cols">
        <div className="stack">
          <section className="card stack" aria-labelledby="setup-title">
            <h4 id="setup-title" className="title-l row gap-sm"><Icon name="check" /> Einrichtung</h4>
            <ul className="site-steps">
              {setupSteps(x, team).map((t) => (
                <li key={t.key}>
                  <span className={t.done ? 'ok' : 'todo'}><Icon name={t.done ? 'check' : 'warning'} size={20} title={t.done ? 'erledigt' : 'offen'} /></span>
                  <span><strong>{t.title}</strong><span className="body-s muted">{t.detail}</span></span>
                  <span className="row gap-sm">
                    {t.confirm ? <button className="btn text small" disabled={s.busy} aria-label={`${t.title}: Startwerte passen`}
                      onClick={() => void s.save(() => api.post(`/api/admin/sites/${x.id}/confirm`, { part: t.confirm }), `${t.title} übernommen`, reload)}>Passt so</button> : null}
                    <Link className="btn tonal small" to={`${base}/${t.tab}`} aria-label={`${t.title}: ${t.done ? 'Ändern' : t.action}`}>{t.done ? 'Ändern' : t.action}</Link>
                  </span>
                </li>
              ))}
            </ul>
          </section>
          <section className="card stack" aria-labelledby="own-title">
            <h4 id="own-title" className="title-l row gap-sm"><Icon name="lightbulb" /> Nur für {x.name}</h4>
            <dl className="kv">
              <div className="kv-row"><dt>Mitarbeitende</dt><dd>{x.people}</dd></div>
              <div className="kv-row"><dt>Lösungen und Vorlagen</dt><dd><Link to={`${base}/inhalte`}>{x.solutions} {x.solutions === 1 ? 'Lösung' : 'Lösungen'}, {x.templates} {x.templates === 1 ? 'Vorlage' : 'Vorlagen'}</Link></dd></div>
              <div className="kv-row"><dt>Links</dt><dd><Link to="/links">{x.links}</Link></dd></div>
              <div className="kv-row"><dt>Statistik</dt><dd><Link to={`/statistik?site=${x.id}`}>Auswertung öffnen</Link></dd></div>
              {werkbankUrl ? <div className="kv-row"><dt>Lager</dt><dd><a href={werkbankUrl} target="_blank" rel="noopener noreferrer">In der Werkbank verwalten</a></dd></div> : null}
            </dl>
            <p className="body-s muted">Dazu kommen die Lösungen, Vorlagen und Links, die für alle Dienststellen gelten.</p>
          </section>
        </div>
        <SiteBasics key={x.id} x={x} lastActive={x.active && activeCount === 1} reload={reload} />
      </div>
    </div>
  );
}

/** Name, Auswahl beim Antrag, Einsicht in die übrigen, Löschen */
function SiteBasics({ x, lastActive, reload }: { x: SiteRow; lastActive: boolean; reload: () => void }) {
  const s = useSaver();
  const navigate = useNavigate();
  const [name, setName] = useState(x.name);
  const [ask, setAsk] = useState<'seesAll' | 'delete' | null>(null);
  const put = (patch: { name?: string; active?: boolean; seesAll?: boolean }, msg: string) =>
    void s.save(() => api.put(`/api/admin/sites/${x.id}`, { name: x.name, active: x.active, seesAll: x.sees_all, ...patch }), msg, () => { setAsk(null); reload(); });
  const renamed = name.trim() !== x.name && !!name.trim();
  const rename = () => { if (renamed && !s.busy) put({ name: name.trim() }, 'Dienststelle umbenannt'); };
  return (
    <section className="card stack" aria-labelledby="basics-title">
      <h4 id="basics-title" className="title-l row gap-sm"><Icon name="building" /> Grunddaten</h4>
      {ask ? null : <ErrorBanner error={s.error} />}
      <div className="field"><label htmlFor="site-name">Name</label>
        <div className="row nowrap">
          <input id="site-name" className="input" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); rename(); } }} />
          <button className="btn tonal" disabled={s.busy || !renamed} onClick={rename}>Umbenennen</button>
        </div>
        <span className="supporting">Der neue Name gilt sofort auch für vorhandene Tickets.</span></div>
      <label className="site-switch">
        <span><strong>Beim Antrag wählbar</strong><span className="body-s muted">{lastActive ? 'Mindestens eine Dienststelle muss wählbar bleiben.' : 'Aus: keine neuen Tickets, die vorhandenen bleiben sichtbar.'}</span></span>
        <input type="checkbox" className="switch" role="switch" aria-label="Beim Antrag wählbar" checked={x.active} disabled={s.busy || lastActive}
          onChange={(e) => put({ active: e.target.checked }, e.target.checked ? `${x.name} ist wieder wählbar` : `${x.name} ist nicht mehr wählbar`)} />
      </label>
      <label className="site-switch">
        <span><strong>Sieht alle anderen Dienststellen</strong><span className="body-s muted">UHD und Admins sehen und verwalten dann auch die übrigen. Einzelne Konten beschränken Sie unter Konten zuordnen. Aus: nur sich selbst.</span></span>
        <input type="checkbox" className="switch" role="switch" aria-label="Sieht alle anderen Dienststellen" checked={x.sees_all} disabled={s.busy}
          onChange={(e) => { s.setError(null); if (e.target.checked) setAsk('seesAll'); else put({ seesAll: false }, `${x.name} sieht nur noch sich selbst`); }} />
      </label>
      <div className="row between wrap">
        <span className="body-s muted">{x.tickets ? `Löschen geht nur ohne Tickets (${x.tickets} vorhanden). Schalten Sie stattdessen „Beim Antrag wählbar“ aus.` : lastActive ? 'Die letzte wählbare Dienststelle lässt sich nicht löschen.' : 'Hat keine Tickets und lässt sich löschen.'}</span>
        <button className="btn text danger-text" disabled={s.busy || x.tickets > 0 || lastActive} onClick={() => { s.setError(null); setAsk('delete'); }}><Icon name="delete" size={18} /> Dienststelle löschen</button>
      </div>
      <Dialog open={ask === 'delete'} title="Dienststelle löschen?" onClose={() => setAsk(null)}
        actions={<>
          <button className="btn text" onClick={() => setAsk(null)}>Abbrechen</button>
          <button className="btn danger" disabled={s.busy} onClick={() => void s.save(() => api.post(`/api/admin/sites/${x.id}/delete`, {}), 'Dienststelle gelöscht', () => navigate(BASE))}>Endgültig löschen</button>
        </>}>
        <ErrorBanner error={s.error} />
        <p><strong>{x.name}</strong> hat keine Tickets. Mit gelöscht werden die UHD-Rolle, die Zuordnung der Konten, Servicezeiten, Fristen und Hinweis sowie Lösungen, Vorlagen und Links, die nur für diese Dienststelle gelten.{x.people ? ` ${x.people === 1 ? 'Eine Person wählt' : `${x.people} Personen wählen`} beim nächsten Aufruf eine neue Dienststelle.` : ''}</p>
      </Dialog>
      <Dialog open={ask === 'seesAll'} title={`${x.name}: alle Dienststellen einsehen?`} onClose={() => setAsk(null)}
        actions={<>
          <button className="btn text" onClick={() => setAsk(null)}>Abbrechen</button>
          <button className="btn filled" disabled={s.busy} onClick={() => put({ seesAll: true }, `${x.name} sieht jetzt alle Dienststellen ein`)}>Einsicht geben</button>
        </>}>
        <ErrorBanner error={s.error} />
        <p>Der UHD von <strong>{x.name}</strong> sieht und bearbeitet dann die Tickets und Konten aller Dienststellen. Admins dort verwalten das ganze Portal.</p>
      </Dialog>
    </section>
  );
}

/** Dienststellen (assign) oder Einsicht (setViews) eines Kontos speichern und melden, wenn dadurch Tickets frei werden. */
function useAssign(reload: () => void) {
  const s = useSaver();
  const snack = useSnackbar();
  const put = (path: string, a: Account, siteIds: string[] | null, msg: string) => s.save(async () => {
    const r = await api.put<{ unassigned: number }>(`/api/admin/${path}/${encodeURIComponent(a.sub)}`, { siteIds });
    if (r.unassigned) snack(r.unassigned === 1 ? '1 offenes Ticket ist jetzt nicht mehr zugewiesen' : `${r.unassigned} offene Tickets sind jetzt nicht mehr zugewiesen`);
  }, msg, reload);
  return {
    ...s,
    assign: (a: Account, siteIds: string[], msg: string) => put('uhd-sites', a, siteIds, msg),
    setViews: (a: Account, siteIds: string[] | null, msg: string) => put('site-views', a, siteIds, msg),
  };
}

/* ---------------------------------------------------------------- Einsicht je Person */
const SELF = 'Ihre eigene Einsicht kann nur ein anderer Admin ändern.';
/** Nur Konten einer Dienststelle, die alle einsieht, lassen sich beschränken; die übrigen sehen ohnehin nur ihre eigenen. */
const canLimit = (a: Account, items: SiteRow[]) => items.some((x) => x.sees_all && a.siteIds.includes(x.id));
const seesAll = (a: Account, items: SiteRow[]) => canLimit(a, items) && !a.views;
const seen = (a: Account, items: SiteRow[]) => items.filter((x) => a.siteIds.includes(x.id) || seesAll(a, items) || (canLimit(a, items) && a.views?.includes(x.id)));
const viewLabel = (a: Account, items: SiteRow[]) => (seesAll(a, items) ? 'Alle' : seen(a, items).map((x) => x.name).join(', ') || 'nichts');

/** Wer sieht diese Dienststelle, ohne dazuzugehören? Ein Schalter je Konto. */
function SiteViewers({ x, d, reload }: { x: SiteRow; d: SitesInfo; reload: () => void }) {
  const s = useAssign(reload);
  const { me } = useAuth();
  const [ask, setAsk] = useState<Account | null>(null);
  const from = d.items.filter((i) => i.sees_all && i.id !== x.id);
  const list = d.accounts.filter((a) => !a.siteIds.includes(x.id) && canLimit(a, d.items));
  if (!from.length) return null;
  const others = (a: Account) => d.items.filter((i) => !a.siteIds.includes(i.id)).map((i) => i.id);
  const set = (a: Account, on: boolean) => {
    const next = on ? [...(a.views ?? []), x.id] : (a.views ?? others(a)).filter((id) => id !== x.id);
    // Wieder alle freigegeben: Beschränkung ganz aufheben, sonst fehlten künftige Dienststellen und Admin-Rechte
    void s.setViews(a, others(a).every((id) => next.includes(id)) ? null : next, on ? `${a.name} sieht ${x.name}` : `${a.name} sieht ${x.name} nicht mehr`).then((ok) => { if (ok) setAsk(null); });
  };
  return (
    <section className="card stack" aria-labelledby="viewers-title">
      <h4 id="viewers-title" className="title-l row gap-sm"><Icon name="visibility" /> Wer sieht {x.name} noch?</h4>
      <p className="body-m muted">Konten von {from.map((i) => i.name).join(', ')}. Eingeschaltet: sieht und bearbeitet Tickets, Konten, Statistik und Lager von {x.name}.</p>
      {ask ? null : <ErrorBanner error={s.error} />}
      {list.length ? <div>{list.map((a) => {
        const on = seen(a, d.items).includes(x);
        return (
          <label key={a.sub} className="site-switch">
            <span><strong>{a.name}</strong><span className="body-s muted">{a.admin ? 'Admin' : 'UHD'}{a.sub === me.sub ? ` · ${SELF}` : ''}</span></span>
            <input type="checkbox" className="switch" role="switch" aria-label={`${a.name} sieht ${x.name}`} checked={on} disabled={s.busy || a.sub === me.sub}
              onChange={() => { s.setError(null); if (on && a.admin && !a.views) setAsk(a); else set(a, !on); }} />
          </label>
        );
      })}</div> : <p className="body-m">Niemand, der nicht schon zum Team gehört.</p>}
      <p className="body-s muted">Wer hier ausgeschaltet ist, sieht auch künftige Dienststellen erst nach Freigabe.</p>
      <Dialog open={!!ask} title={`${ask?.name}: Einsicht beschränken?`} onClose={() => setAsk(null)}
        actions={<>
          <button className="btn text" onClick={() => setAsk(null)}>Abbrechen</button>
          <button className="btn filled" disabled={s.busy} onClick={() => ask && set(ask, false)}>Beschränken</button>
        </>}>
        <ErrorBanner error={s.error} />
        <p>{ADMIN_LIMIT}</p>
      </Dialog>
    </section>
  );
}

const ADMIN_LIMIT = 'Ein beschränkter Admin verwaltet nur noch die eigene Dienststelle. Benutzer und Rollen, Katalog, Zertifikat, Audit-Log und die Übersicht der Dienststellen sieht er nicht mehr, denn dort steht auch, was andere Dienststellen betrifft.';

function ViewDialog({ a, items, onClose, reload }: { a: Account; items: SiteRow[]; onClose: () => void; reload: () => void }) {
  const s = useAssign(() => { reload(); onClose(); });
  const [limited, setLimited] = useState(!!a.views);
  const others = items.filter((x) => !a.siteIds.includes(x.id));
  const [ids, setIds] = useState(others.filter((x) => a.views?.includes(x.id)).map((x) => x.id));
  return (
    <Dialog open title={`Was sieht ${a.name}?`} onClose={onClose}
      actions={<>
        <button className="btn text" onClick={onClose}>Abbrechen</button>
        <button className="btn filled" disabled={s.busy} onClick={() => void s.setViews(a, limited ? ids : null, `Einsicht von ${a.name} gespeichert`)}>Speichern</button>
      </>}>
      <ErrorBanner error={s.error} />
      <fieldset className="plain-fieldset">
        <legend className="sr-only">Einsicht</legend>
        <label className="checkbox"><input type="radio" name="views" checked={!limited} onChange={() => setLimited(false)} />Alle Dienststellen, auch neue</label>
        <label className="checkbox"><input type="radio" name="views" checked={limited} onChange={() => setLimited(true)} />Nur ausgewählte</label>
      </fieldset>
      {limited ? <>
        <fieldset className="plain-fieldset view-sites">
          <legend className="sr-only">Sichtbare Dienststellen</legend>
          {items.filter((x) => a.siteIds.includes(x.id)).map((x) => <label key={x.id} className="checkbox"><input type="checkbox" checked disabled />{x.name} (eigene)</label>)}
          {others.map((x) => <label key={x.id} className="checkbox"><input type="checkbox" checked={ids.includes(x.id)} onChange={(e) => setIds((c) => (e.target.checked ? [...c, x.id] : c.filter((id) => id !== x.id)))} />{x.name}</label>)}
        </fieldset>
        <p className="body-s muted">Neue Dienststellen und Tickets ohne Dienststelle bleiben verborgen. {a.admin ? ADMIN_LIMIT : ''}</p>
      </> : null}
    </Dialog>
  );
}

function SiteTeam({ x, accounts, reload }: { x: SiteRow; accounts: Account[]; reload: () => void }) {
  const s = useAssign(reload);
  const [pick, setPick] = useState('');
  const team = accounts.filter((a) => a.siteIds.includes(x.id)), others = accounts.filter((a) => !a.siteIds.includes(x.id));
  const chosen = others.find((a) => a.sub === pick);
  return (
    <section className="card stack" aria-labelledby="team-title">
      <h4 id="team-title" className="title-l row gap-sm"><Icon name="users_group" /> Team</h4>
      <p className="body-m muted">UHD und Administration von {x.name}. Wer herausgenommen wird, verliert die Zuweisung an offenen Tickets dieser Dienststelle.</p>
      <ErrorBanner error={s.error} />
      {team.length ? (
        <ul className="site-steps">{team.map((a) => (
          <li key={a.sub}>
            <Icon name={a.admin ? 'shield_lock' : 'person'} size={20} />
            <span><strong>{a.name}</strong><span className="body-s muted">{a.admin ? 'Admin' : 'UHD'} · <span className="mono">{a.username}</span>{a.siteIds.length > 1 ? ` · auch an ${a.siteIds.length === 2 ? 'einer weiteren' : `${a.siteIds.length - 1} weiteren`}` : ''}</span></span>
            <button className="btn text small" disabled={s.busy} aria-label={`${a.name} herausnehmen`} onClick={() => void s.assign(a, a.siteIds.filter((id) => id !== x.id), `${a.name} gehört nicht mehr zu ${x.name}`)}>Herausnehmen</button>
          </li>
        ))}</ul>
      ) : <p className="body-m">Noch niemand zugeordnet.</p>}
      <div className="row wrap site-pick">
        <select className="select" aria-label="Konto hinzufügen" value={chosen ? pick : ''} disabled={!others.length} onChange={(e) => setPick(e.target.value)}>
          <option value="">{others.length ? 'Konto auswählen …' : 'Alle Konten gehören schon dazu'}</option>
          {others.map((a) => <option key={a.sub} value={a.sub}>{a.name} ({a.admin ? 'Admin' : 'UHD'})</option>)}
        </select>
        <button className="btn filled" disabled={s.busy || !chosen} onClick={() => chosen && void s.assign(chosen, [...chosen.siteIds, x.id], `${chosen.name} gehört jetzt zu ${x.name}`)}><Icon name="add" size={18} /> Hinzufügen</button>
      </div>
      <p className="body-s muted">Zur Auswahl stehen Konten mit der Rolle UHD oder Admin. Rollen vergeben Sie unter <Link to="/admin/rollen">Benutzer &amp; Rollen</Link>.</p>
    </section>
  );
}

/* =============================================================== Rechte und Konten */
function SiteRights({ items, reload }: { items: SiteRow[]; reload: () => void }) {
  const s = useSaver();
  const saved = useMemo(() => Object.fromEntries(items.map((x) => [x.id, x.rights])), [items]);
  const [draft, setDraft] = useState<Record<string, Rights>>(saved);
  useEffect(() => setDraft(saved), [saved]);
  const changed = items.filter((x) => AREAS.some((a) => draft[x.id] && draft[x.id]![a.key] !== x.rights[a.key]));
  return (
    <section className="card stack" aria-labelledby="rights-title">
      <h3 id="rights-title" className="title-l row gap-sm"><Icon name="shield_lock" /> Rechte je UHD-Rolle</h3>
      <p className="body-m muted">Jede Dienststelle hat eine eigene UHD-Rolle. Rechte gelten sofort, der Menüpunkt ändert sich bei den Betroffenen nach dem Neuladen. Gehört ein Konto zu mehreren Dienststellen, zählt das höchste Recht, im Ticket das der Ticket-Dienststelle. Admins haben an ihren Dienststellen immer alle Rechte.</p>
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
  const s = useAssign(reload);
  const { me } = useAuth();
  const [edit, setEdit] = useState<Account | null>(null);
  const toggle = (a: Account, id: string) => void s.assign(a, a.siteIds.includes(id) ? a.siteIds.filter((x) => x !== id) : [...a.siteIds, id], `Dienststellen von ${a.name} gespeichert`);
  return (
    <section className="card stack" aria-labelledby="acc-title">
      <h3 id="acc-title" className="title-l row gap-sm"><Icon name="users_group" /> Welches Konto gehört wohin?</h3>
      <p className="body-m muted">Gilt für UHD und Administration. Ein Klick ordnet zu oder nimmt heraus. Wer herausgenommen wird, verliert die Zuweisung an offenen Tickets dieser Dienststelle. Rollen vergeben Sie unter <Link to="/admin/rollen">Benutzer &amp; Rollen</Link>.{items.length > 1 ? ' „Sieht“ zeigt, welche Dienststellen das Konto insgesamt einsieht.' : ''}</p>
      <ErrorBanner error={s.error} />
      {accounts.length ? (
        <div className="table-wrap"><table className="data">
          <thead><tr><th>Person</th><th>Dienststellen</th>{items.length > 1 ? <th>Sieht</th> : null}</tr></thead>
          <tbody>{accounts.map((a) => (
            <tr key={a.sub}>
              <td><strong>{a.name}</strong>{a.admin ? <span className="chip chip-inline tone-primary">Admin</span> : null}<br /><span className="mono body-s muted">{a.username}</span></td>
              <td><div className="row wrap gap-sm" role="group" aria-label={`Dienststellen von ${a.name}`}>
                {items.map((x) => <button key={x.id} type="button" className="chip filter" aria-pressed={a.siteIds.includes(x.id)} disabled={s.busy} onClick={() => toggle(a, x.id)}>
                  {a.siteIds.includes(x.id) ? <Icon name="check" size={16} /> : null}{x.name}</button>)}
              </div></td>
              {items.length > 1 ? <td><span className="row gap-sm"><span className="body-m">{viewLabel(a, items)}</span>
                {canLimit(a, items) ? <button className="btn text small" aria-label={`Einsicht von ${a.name} ändern`} disabled={a.sub === me.sub} title={a.sub === me.sub ? SELF : undefined} onClick={() => setEdit(a)}>Ändern</button> : null}</span></td> : null}
            </tr>
          ))}</tbody>
        </table></div>
      ) : <p className="body-m">Es gibt noch kein Konto mit der Rolle UHD oder Admin.</p>}
      {edit ? <ViewDialog a={edit} items={items} onClose={() => setEdit(null)} reload={reload} /> : null}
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
