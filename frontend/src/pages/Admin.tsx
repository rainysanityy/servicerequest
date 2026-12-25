import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import type { CatalogItemDetail, ColorRole, FieldDef, FormSchema, Paged, Priority, SiteRef, Solution } from '../api/types';
import { Icon } from '../components/Icon';
import { NO_FILTER, UserFilters, type UserFilter } from '../components/UserFilters';
import { Dialog, EmptyState, ErrorBanner, ListSkeleton, Pagination, StatusChip, useApi, useSaver } from '../components/ui';
import { fmtDate, fmtDateTime, fmtRelative, PRIORITY_LABEL, ROLE_LABEL } from '../util/format';
import { useAuth } from '../auth/AuthProvider';
import { getRuntimeConfig } from '../auth/keycloak';
import { CertificateAdmin } from './AdminCertificate';
import { SecurityAdmin } from './AdminSecurity';
import { SitesAdmin } from './AdminSites';
import { PilotAdmin, PortalFeedbackAdmin } from './AdminPilot';
import { GoLiveAdmin, GoLiveHint } from './AdminGoLive';
import { RequestFormBody } from './RequestForm';
import { PLACEHOLDER_HELP } from '../util/placeholders';
import { AccessDialog } from '../components/AccessDialog';
import { DeleteAccountDialog } from '../components/DeleteAccountDialog';
import { PrivacyAdmin } from '../components/Privacy';
import { AnnouncementView, LEVEL_LABEL, type AccessLock, type Announcement } from '../components/Announcement';
import { DynamicForm, validateAll, type FormValues } from '../components/DynamicForm';

/* =============================================================== Hilfen */
/** Erklärtext eingeklappt – die Seite bleibt ruhig, Details bei Bedarf. */
function Help({ children }: { children: React.ReactNode }) {
  return <details className="help"><summary><Icon name="info" size={16} /> Mehr dazu</summary><div className="body-s">{children}</div></details>;
}

/* =============================================================== Übersicht */
interface SystemInfo {
  version: string; node: string; uptimeSeconds: number; database: string;
  migrations: { name: string; applied_at: string }[];
  counts: Record<string, string>;
  retention: { ticketDays: number; auditDays: number; ipDays: number };
}
function Overview() {
  const { data, error, loading } = useApi(() => api.get<SystemInfo>('/api/admin/system'), []);
  if (loading) return <ListSkeleton rows={3} />;
  if (error || !data) return <ErrorBanner error={error} />;
  const c = data.counts;
  return (
    <div className="stack">
      <div className="kpi-row">
        <div className="stat tone-primary"><span className="label-l">Tickets gesamt</span><span className="value">{c['tickets']}</span></div>
        <div className="stat tone-tertiary"><span className="label-l">Offen</span><span className="value">{c['open_tickets']}</span></div>
        <div className="stat tone-secondary"><span className="label-l">Benutzer (gesehen)</span><span className="value">{c['users']}</span></div>
        <div className="stat tone-success"><span className="label-l">Aktive Katalogeinträge</span><span className="value">{c['active_items']}</span></div>
        <div className="stat tone-neutral"><span className="label-l">Audit-Einträge</span><span className="value">{c['audit_entries']}</span></div>
      </div>
      <div className="grid cols-2">
        <section className="card stack">
          <h2 className="title-l row"><Icon name="dns" /> System</h2>
          <dl className="kv">
            <div className="kv-row"><dt>Portal-Version</dt><dd>{data.version}</dd></div>
            <div className="kv-row"><dt>Node.js</dt><dd>{data.node}</dd></div>
            <div className="kv-row"><dt>Datenbank</dt><dd>{data.database}</dd></div>
            <div className="kv-row"><dt>Laufzeit</dt><dd>{Math.round(data.uptimeSeconds / 3600)} h</dd></div>
            <div className="kv-row"><dt>Datenbank-Stand</dt><dd>{data.migrations.length} Migrationen{data.migrations.length ? <> · zuletzt <span className="mono">{data.migrations[data.migrations.length - 1]!.name}</span></> : null}</dd></div>
          </dl>
        </section>
        <section className="card stack">
          <h2 className="title-l row"><Icon name="lock" /> Aufbewahrung (DSGVO)</h2>
          <dl className="kv">
            <div className="kv-row"><dt>Tickets anonymisieren nach</dt><dd>{data.retention.ticketDays} Tagen</dd></div>
            <div className="kv-row"><dt>Audit-Log löschen nach</dt><dd>{data.retention.auditDays} Tagen</dd></div>
            <div className="kv-row"><dt>IP-Adressen entfernen nach</dt><dd>{data.retention.ipDays} Tagen</dd></div>
          </dl>
          <Help>Konfiguration über die Umgebungsvariablen RETENTION_* (siehe Betriebs- und Datenschutzkonzept).</Help>
        </section>
      </div>
      <GoLiveHint />
    </div>
  );
}

/* ---------------------------------------------------------------- Zugangssperre für Mitarbeitende */
function AccessLockAdmin() {
  const cur = useApi(() => api.get<AccessLock>('/api/support/access-lock'), []);
  const [message, setMessage] = useState('');
  const [confirm, setConfirm] = useState<'lock' | 'unlock' | null>(null);
  const [pilot, setPilot] = useState(false);
  const s = useSaver();
  const l = cur.data;
  useEffect(() => { if (cur.data) { setMessage(cur.data.message); setPilot(!!cur.data.pilot); } }, [cur.data]);
  useEffect(() => {
    if (window.location.hash === '#zugang') document.getElementById('zugang')?.scrollIntoView({ block: 'start' });
  }, [cur.data]);
  const apply = (enabled: boolean) => s.save(async () => {
    const r = await api.put<AccessLock>('/api/admin/access-lock', { enabled, message: message.trim(), pilot: enabled && pilot });
    window.dispatchEvent(new CustomEvent('srp:access-lock', { detail: r }));
    setConfirm(null);
  }, enabled ? (l?.enabled ? 'Hinweistext gespeichert' : 'Portal für Mitarbeitende gesperrt') : 'Portal für Mitarbeitende freigegeben', cur.reload);
  return (
    <section id="zugang" className={`card stack ${l?.enabled ? 'outlined-error' : ''}`} aria-labelledby="lock-title">
      <div className="row between wrap">
        <h2 id="lock-title" className="title-l row"><Icon name="lock" /> Zugang für Mitarbeitende</h2>
        {l ? <span className={`chip ${l.enabled ? (l.pilot ? 'tone-warning' : 'tone-error') : 'tone-success'}`}>{l.enabled ? (l.pilot ? 'nur Pilotgruppe' : 'gesperrt') : 'freigegeben'}</span> : null}
      </div>
      <p className="body-m muted">Sperrt das Portal für Mitarbeitende – UHD und Administration arbeiten weiter.</p>
      <Help>Gedacht z. B. vor dem Go-live, bei Wartung oder einem Sicherheitsvorfall. Gesperrte Personen sehen den Hinweistext; Tickets und Konten bleiben unverändert. Während der Sperre werden keine Konten wegen Inaktivität gesperrt; nach der Freigabe beginnt die Frist neu.</Help>
      <ErrorBanner error={cur.error ?? s.error} />
      {l?.enabled ? (
        <div className="banner tone-error"><Icon name="lock" />
          <div>Gesperrt{l.since ? ` seit ${fmtDateTime(l.since)}` : ''}{l.byName ? ` durch ${l.byName}` : ''}.</div>
        </div>
      ) : null}
      <label className="checkbox"><input type="checkbox" checked={pilot} onChange={(e) => setPilot(e.target.checked)} />
        <span>Pilotgruppe trotz Sperre zulassen (<Link to="/admin/pilot">Pilotgruppe verwalten</Link>)</span></label>
      <div className="field">
        <label htmlFor="lock-msg">Hinweis für Mitarbeitende (optional)</label>
        <textarea id="lock-msg" className="textarea" rows={2} maxLength={500} value={message} placeholder={l?.defaultMessage}
          onChange={(e) => setMessage(e.target.value)} />
        <span className="supporting">Leer = Standardtext. {message.length}/500</span>
      </div>
      <div className="row between wrap">
        {l?.enabled ? (
          <>
            <button className="btn text" disabled={s.busy || (message.trim() === (l.message ?? '') && pilot === !!l.pilot)} onClick={() => void apply(true)}>Änderungen speichern</button>
            <button className="btn filled" disabled={s.busy} onClick={() => setConfirm('unlock')}><Icon name="check" size={18} /> Zugang freigeben</button>
          </>
        ) : (
          <>
            <span />
            <button className="btn filled danger" disabled={s.busy || !l} onClick={() => setConfirm('lock')}><Icon name="lock" size={18} /> Zugang sperren</button>
          </>
        )}
      </div>
      <Dialog open={!!confirm} title={confirm === 'lock' ? 'Portal für Mitarbeitende sperren?' : 'Zugang wieder freigeben?'} onClose={() => setConfirm(null)}
        actions={<>
          <button className="btn text" onClick={() => setConfirm(null)}>Abbrechen</button>
          <button className={`btn filled ${confirm === 'lock' ? 'danger' : ''}`} disabled={s.busy} onClick={() => void apply(confirm === 'lock')}>
            {confirm === 'lock' ? 'Jetzt sperren' : 'Freigeben'}
          </button>
        </>}>
        <ErrorBanner error={s.error} />
        {confirm === 'lock' ? (
          <p className="body-m">Alle Mitarbeitenden{pilot ? ' außer der Pilotgruppe' : ''} verlieren sofort den Zugriff (auch wer gerade angemeldet ist) und sehen:<br />
            <em>„{message.trim() || l?.defaultMessage}“</em><br />UHD und Administration{pilot ? ' sowie die Pilotgruppe' : ''} sind nicht betroffen.</p>
        ) : <p className="body-m">Alle Mitarbeitenden können das Portal sofort wieder nutzen.</p>}
      </Dialog>
    </section>
  );
}

/* ---------------------------------------------------------------- Wartung planen */
interface MWindow {
  id: string; starts_at: string; ends_at: string; message: string; announce_days: number; lock_access: boolean;
  state: 'planned' | 'active' | 'done' | 'cancelled'; locked_by_window: boolean; created_by: string | null;
}
const M_STATE: Record<MWindow['state'], { label: string; tone: string }> = {
  planned: { label: 'geplant', tone: 'tone-info' }, active: { label: 'läuft', tone: 'tone-error' },
  done: { label: 'beendet', tone: 'tone-neutral' }, cancelled: { label: 'abgesagt', tone: 'tone-neutral' },
};
function MaintenanceAdmin() {
  const list = useApi(() => api.get<{ items: MWindow[] }>('/api/admin/maintenance'), []);
  const [form, setForm] = useState<{ start: string; end: string; message: string; announce: number; lock: boolean } | null>(null);
  const [cancel, setCancel] = useState<MWindow | null>(null);
  const s = useSaver();
  const items = list.data?.items ?? [];
  const fmt = (iso: string) => new Date(iso).toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const startForm = () => {
    const d = new Date(); d.setDate(d.getDate() + 7); d.setHours(17, 0, 0, 0);
    const e = new Date(d); e.setHours(18);
    setForm({ start: toLocalInput(d.toISOString()), end: toLocalInput(e.toISOString()), message: 'Wartungsarbeiten am Portal.', announce: 3, lock: true });
    s.setError(null);
  };
  return (
    <section className="card stack" aria-labelledby="mw-title">
      <div className="row between wrap">
        <h2 id="mw-title" className="title-l row"><Icon name="schedule" /> Wartung planen</h2>
        {!form ? <button className="btn tonal small" onClick={startForm}><Icon name="add" size={16} /> Wartungsfenster</button> : null}
      </div>
      <p className="body-m muted">Kündigt eine Wartung an und sperrt auf Wunsch den Zugang für diese Zeit.</p>
      <Help>Das Banner erscheint ab der eingestellten Vorlaufzeit. Zu Beginn wird der Zugang für Mitarbeitende gesperrt (falls gewählt) und zum Ende automatisch freigegeben. UHD und Administration arbeiten weiter; ein manuell gesperrter Zugang bleibt unverändert.</Help>
      <ErrorBanner error={list.error ?? s.error} />
      {form ? (
        <div className="stack">
          <div className="form-grid">
            <div className="field"><label htmlFor="mw-s">Beginn</label><input id="mw-s" type="datetime-local" className="input" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} /></div>
            <div className="field"><label htmlFor="mw-e">Ende</label><input id="mw-e" type="datetime-local" className="input" value={form.end} min={form.start} onChange={(e) => setForm({ ...form, end: e.target.value })} /></div>
            <div className="field span-all"><label htmlFor="mw-m">Hinweis für Mitarbeitende</label>
              <textarea id="mw-m" className="textarea" rows={2} maxLength={500} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} /></div>
            <div className="field"><label htmlFor="mw-a">Ankündigen ab … Tagen vorher</label>
              <input id="mw-a" type="number" className="input" min={0} max={30} value={form.announce} onChange={(e) => setForm({ ...form, announce: Math.max(0, Math.min(30, Number(e.target.value) || 0)) })} /></div>
            <label className="checkbox"><input type="checkbox" checked={form.lock} onChange={(e) => setForm({ ...form, lock: e.target.checked })} /> Zugang für Mitarbeitende während der Wartung sperren</label>
          </div>
          <div className="row">
            <button className="btn text" onClick={() => setForm(null)}>Abbrechen</button>
            <button className="btn filled" disabled={s.busy || !form.start || !form.end || !form.message.trim()} onClick={() => void s.save(
              () => api.post('/api/admin/maintenance', { startsAt: new Date(form.start).toISOString(), endsAt: new Date(form.end).toISOString(), message: form.message.trim(), announceDays: form.announce, lockAccess: form.lock }),
              'Wartungsfenster geplant', () => { setForm(null); list.reload(); })}>Planen</button>
          </div>
        </div>
      ) : null}
      {items.length ? (
        <ul className="closure-list">
          {items.map((w) => (
            <li key={w.id}>
              <span className={`chip ${M_STATE[w.state].tone}`}>{M_STATE[w.state].label}</span>
              <span><strong>{fmt(w.starts_at)} – {fmt(w.ends_at)}</strong> · {w.message}{w.lock_access ? ' · Zugang gesperrt' : ''}</span>
              {w.state === 'planned' || w.state === 'active' ? (
                <button className="btn text small" onClick={() => { s.setError(null); setCancel(w); }}>{w.state === 'active' ? 'Vorzeitig beenden' : 'Absagen'}</button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : !form ? <span className="body-s muted">Keine Wartungsfenster geplant.</span> : null}
      <Dialog open={!!cancel} title={cancel?.state === 'active' ? 'Wartung vorzeitig beenden?' : 'Wartung absagen?'} onClose={() => setCancel(null)}
        actions={<>
          <button className="btn text" onClick={() => setCancel(null)}>Zurück</button>
          <button className="btn filled" disabled={s.busy} onClick={() => cancel && void s.save(() => api.post(`/api/admin/maintenance/${cancel.id}/cancel`),
            cancel.state === 'active' ? 'Wartung beendet' : 'Wartung abgesagt', () => { setCancel(null); list.reload(); })}>
            {cancel?.state === 'active' ? 'Beenden und Zugang freigeben' : 'Absagen'}
          </button>
        </>}>
        <p className="body-m">{cancel?.state === 'active' ? 'Die Wartungssperre wird sofort aufgehoben.' : 'Die Ankündigung verschwindet, es wird nichts gesperrt.'}</p>
      </Dialog>
    </section>
  );
}

/* ---------------------------------------------------------------- Hinweisbanner */
type BannerLevel = Announcement['level'];
function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
/** Wie lange Einträge unter „Neuigkeiten“ sichtbar bleiben. */
function ChangelogAdmin() {
  const cur = useApi(() => api.get<{ changelogDays?: number }>('/api/announcement'), []);
  const [days, setDays] = useState('60');
  const s = useSaver();
  useEffect(() => { if (cur.data?.changelogDays !== undefined) setDays(String(cur.data.changelogDays)); }, [cur.data]);
  const n = Number(days);
  const valid = days.trim() !== '' && Number.isInteger(n) && n >= 0 && n <= 3650;
  return (
    <section className="card stack" aria-labelledby="cl-title">
      <h2 id="cl-title" className="title-l row"><Icon name="history" /> Neuigkeiten</h2>
      <p className="body-m muted">Wie lange Einträge unter „Neuigkeiten“ sichtbar bleiben (0 = alle).</p>
      <ErrorBanner error={cur.error ?? s.error} />
      <div className="row wrap">
        <div className={`field ${valid ? '' : 'invalid'}`}><label htmlFor="cl-days">Neuigkeiten anzeigen für die letzten … Tage</label>
          <input id="cl-days" className="input" type="number" min={0} max={3650} step={1} value={days} onChange={(e) => setDays(e.target.value)} /></div>
        <span className="row">
          {[14, 30, 60, 0].map((d) => <button key={d} type="button" className="btn text small" onClick={() => setDays(String(d))}>{d === 0 ? 'alle' : `${d} Tage`}</button>)}
        </span>
      </div>
      <div className="row">
        <button className="btn filled" disabled={s.busy || !valid || n === cur.data?.changelogDays}
          onClick={() => void s.save(() => api.put('/api/admin/changelog', { days: n }), 'Zeitraum für Neuigkeiten gespeichert', cur.reload)}>Speichern</button>
      </div>
    </section>
  );
}

/** Dienststellen, die das Konto verwaltet: die Administration des Portals alle, sonst die eigenen. */
function useManagedSites() {
  const { me, hasRole } = useAuth();
  const all = hasRole('admin');
  const list = useApi(() => (all ? api.get<{ items: SiteRef[] }>('/api/admin/sites') : Promise.resolve({ items: me.sites })), [all, me.sites]);
  return { all, sites: list.data?.items ?? [], error: list.error, nameOf: (id: string | null) => (id ? list.data?.items.find((x) => x.id === id)?.name ?? 'andere Dienststelle' : 'alle Dienststellen') };
}

/** Auswahl der Dienststelle über einer Admin-Seite; bei nur einer genügt ihr Name. */
function SiteTabs({ label, children }: { label: string; children: (site: SiteRef) => ReactNode }) {
  const { me } = useAuth();
  const { sites, error } = useManagedSites();
  const [id, setId] = useState('');
  const cur = sites.find((x) => x.id === id) ?? sites.find((x) => x.id === me.homeSite?.id) ?? sites[0];
  if (!cur) return error ? <ErrorBanner error={error} /> : <ListSkeleton />;
  return (
    <div className="stack">
      {sites.length > 1 ? (
        <div className="row wrap site-pick">
          <label htmlFor="site-pick" className="label-l">{label}</label>
          <select id="site-pick" className="select" value={cur.id} onChange={(e) => setId(e.target.value)}>
            {sites.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </div>
      ) : null}
      {children(cur)}
    </div>
  );
}

/** Für welche Dienststelle gilt ein Eintrag? Für alle nur durch die Administration des Portals. */
function SiteScopeField({ id, value, onChange }: { id: string; value: string | null; onChange: (v: string | null) => void }) {
  const { all, sites } = useManagedSites();
  if (all && sites.length < 2) return null;
  return (
    <div className="field"><label htmlFor={id}>Gilt für</label>
      <select id={id} className="select" value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
        {all ? <option value="">Alle Dienststellen</option> : null}
        {sites.map((x) => <option key={x.id} value={x.id}>{all ? `Nur ${x.name}` : x.name}</option>)}
      </select></div>
  );
}

function AnnouncementAdmin() {
  const { all, sites } = useManagedSites();
  const [picked, setPicked] = useState<string | null>(null);
  // Portal-Administration: zuerst der Hinweis für alle; sonst nur die eigenen Dienststellen
  const siteId = picked ?? (all ? '' : sites[0]?.id ?? '');
  const cur = useApi(() => (all || siteId ? api.get<{ announcement: Announcement | null; active: boolean }>('/api/admin/announcement', { siteId: siteId || undefined }) : Promise.resolve(null)), [all, siteId]);
  const [text, setText] = useState('');
  const [level, setLevel] = useState<BannerLevel>('info');
  const [until, setUntil] = useState('');
  const s = useSaver();
  useEffect(() => {
    const a = cur.data?.announcement;
    setText(a?.text ?? ''); setLevel(a?.level ?? 'info'); setUntil(toLocalInput(a?.until ?? null));
  }, [cur.data]);
  const untilIso = until ? new Date(until).toISOString() : null;
  const pastUntil = !!untilIso && new Date(untilIso).getTime() <= Date.now();
  const save = (clear = false) => s.save(
    () => api.put('/api/admin/announcement', { siteId: siteId || null, ...(clear ? { text: '', level: 'info', until: null } : { text: text.trim(), level, until: untilIso }) }),
    clear ? 'Hinweisbanner entfernt' : 'Hinweisbanner veröffentlicht', cur.reload);
  return (
    <section className="card stack" aria-labelledby="ann-title">
      <div className="row between wrap">
        <h2 id="ann-title" className="title-l row"><Icon name="notifications" /> Hinweisbanner</h2>
        {cur.data ? <span className={`chip ${cur.data.active ? 'tone-success' : 'tone-neutral'}`}>{cur.data.active ? 'wird angezeigt' : 'aus'}</span> : null}
      </div>
      <p className="body-m muted">Banner über jeder Seite, z. B. bei einer Störung. Ein Hinweis einer Dienststelle erscheint nur bei deren Mitarbeitenden, zusätzlich zum Hinweis für alle.</p>
      {sites.length > 1 ? (
        <div className="field"><label htmlFor="ann-site">Für wen?</label>
          <select id="ann-site" className="select" value={siteId} onChange={(e) => setPicked(e.target.value)}>
            {all ? <option value="">Alle Dienststellen</option> : null}
            {sites.map((x) => <option key={x.id} value={x.id}>{all ? `Nur ${x.name}` : x.name}</option>)}
          </select></div>
      ) : null}
      <Help>„Information“ und „Warnung“ können Nutzende ausblenden, bis der Text geändert wird; „Störung“ bleibt immer sichtbar.</Help>
      <ErrorBanner error={cur.error ?? s.error} />
      <div className="field">
        <label htmlFor="ann-text">Text</label>
        <textarea id="ann-text" className="textarea" maxLength={500} rows={2} value={text}
          placeholder="z. B. Am Freitag ab 16:00 Uhr Wartungsarbeiten – das Portal ist ca. 30 Minuten nicht erreichbar."
          onChange={(e) => setText(e.target.value)} />
        <span className="supporting">{text.length}/500</span>
      </div>
      <div className="form-grid">
        <div className="field"><label htmlFor="ann-level">Art</label>
          <select id="ann-level" className="select" value={level} onChange={(e) => setLevel(e.target.value as BannerLevel)}>
            {(Object.keys(LEVEL_LABEL) as BannerLevel[]).map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
          </select></div>
        <div className={`field ${pastUntil ? 'invalid' : ''}`}><label htmlFor="ann-until">Automatisch ausblenden ab (optional)</label>
          <input id="ann-until" type="datetime-local" className="input" value={until} onChange={(e) => setUntil(e.target.value)} />
          {pastUntil ? <span className="supporting">Zeitpunkt liegt in der Vergangenheit – das Banner wäre sofort aus.</span> : null}</div>
      </div>
      {text.trim() ? <AnnouncementView a={{ text: text.trim(), level, until: untilIso, ...(siteId ? { site: sites.find((x) => x.id === siteId)?.name ?? '' } : {}) }} /> : null}
      <div className="row between wrap">
        <button className="btn text" disabled={s.busy || !cur.data?.announcement} onClick={() => void save(true)}><Icon name="delete" size={18} /> Entfernen</button>
        <button className="btn filled" disabled={s.busy || !text.trim() || pastUntil} onClick={() => void save()}><Icon name="send" size={18} /> Veröffentlichen</button>
      </div>
    </section>
  );
}

/* =============================================================== Katalog */
interface AdminItem {
  id: string; category_id: string; name: string; description: string; form_schema: FormSchema;
  default_priority: Priority; requires_approval: boolean; allow_group: boolean; popular: boolean; sort_order: number; active: boolean;
  keywords: string;
}
interface AdminCategory { id: string; name: string; description: string; icon: string; sort_order: number; active: boolean }

const EMPTY_ITEM: Omit<AdminItem, 'id'> = {
  category_id: 'general', name: '', description: '', form_schema: { fields: [] }, default_priority: 'medium',
  requires_approval: false, allow_group: false, popular: false, sort_order: 0, active: true, keywords: '',
};

function CatalogAdmin() {
  const items = useApi(() => api.get<AdminItem[]>('/api/admin/catalog-items'), []);
  const cats = useApi(() => api.get<AdminCategory[]>('/api/admin/categories'), []);
  const [edit, setEdit] = useState<(Omit<AdminItem, 'id'> & { id?: string }) | null>(null);
  const [schemaText, setSchemaText] = useState('');
  const [catEdit, setCatEdit] = useState<AdminCategory | null>(null);
  const [preview, setPreview] = useState<CatalogItemDetail | null>(null);
  const [del, setDel] = useState<
    | { kind: 'item'; id: string; name: string; usage: { tickets: number; anonymized: number } | null }
    | { kind: 'category'; id: string; name: string; usage: { tickets: number; items: number; solutions: number; protected: boolean } | null }
    | null>(null);
  const [delConfirm, setDelConfirm] = useState('');
  const s = useSaver();
  const askDelete = async (kind: 'item' | 'category', id: string, name: string) => {
    s.setError(null); setDelConfirm('');
    setDel({ kind, id, name, usage: null } as typeof del);
    try {
      const usage = kind === 'item'
        ? await api.get<{ tickets: number; anonymized: number }>(`/api/admin/catalog-items/${id}/usage`)
        : await api.get<{ tickets: number; items: number; solutions: number; protected: boolean }>(`/api/admin/categories/${encodeURIComponent(id)}/usage`);
      setDel({ kind, id, name, usage } as typeof del);
    } catch (e) { s.setError(e); }
  };
  const blocked = (() => {
    if (!del || !del.usage) return true;
    if (del.kind === 'item') return del.usage!.tickets > 0;
    return del.usage!.tickets > 0 || del.usage!.protected;
  })();

  const open = (it: (Omit<AdminItem, 'id'> & { id?: string })) => { setEdit(it); setSchemaText(JSON.stringify(it.form_schema, null, 2)); s.setError(null); };
  /** Kopie als neuer, zunächst inaktiver Eintrag – erst „Speichern“ legt ihn an. */
  const duplicate = (it: Omit<AdminItem, 'id'> & { id?: string }, schema = it.form_schema) => {
    const rest: Omit<AdminItem, 'id'> & { id?: string } = { ...it };
    delete rest.id;
    open({ ...rest, form_schema: schema, name: `Kopie von ${it.name}`.slice(0, 120), active: false, popular: false });
  };
  const showPreview = (it: Omit<AdminItem, 'id'> & { id?: string }, text?: string) => {
    let schema = it.form_schema;
    if (text !== undefined) {
      try { schema = JSON.parse(text) as FormSchema; } catch { s.setError(new Error('Formulardefinition ist kein gültiges JSON')); return; }
    }
    if (!schema || !Array.isArray(schema.fields)) { s.setError(new Error('Formulardefinition: es fehlt die Liste "fields".')); return; }
    setPreview({
      id: it.id ?? 'vorschau', category_id: it.category_id, category_name: cats.data?.find((c) => c.id === it.category_id)?.name ?? it.category_id,
      name: it.name || '(ohne Namen)', description: it.description, requires_approval: it.requires_approval, allow_group: it.allow_group,
      popular: it.popular, form_schema: schema, default_priority: it.default_priority,
    });
  };

  const saveItem = async () => {
    if (!edit) return;
    let schema: FormSchema;
    try { schema = JSON.parse(schemaText) as FormSchema; } catch { s.setError(new Error('Formulardefinition ist kein gültiges JSON')); return; }
    const body = {
      categoryId: edit.category_id, name: edit.name, description: edit.description, formSchema: schema,
      defaultPriority: edit.default_priority, requiresApproval: edit.requires_approval, allowGroup: edit.allow_group, popular: edit.popular,
      sortOrder: edit.sort_order, active: edit.active, keywords: edit.keywords ?? '',
    };
    await s.save(() => (edit.id ? api.put(`/api/admin/catalog-items/${edit.id}`, body) : api.post('/api/admin/catalog-items', body)),
      'Katalogeintrag gespeichert', () => { setEdit(null); items.reload(); });
  };

  const saveCat = async () => {
    if (!catEdit) return;
    await s.save(() => api.put(`/api/admin/categories/${encodeURIComponent(catEdit.id)}`, {
      id: catEdit.id, name: catEdit.name, description: catEdit.description, icon: catEdit.icon, sortOrder: catEdit.sort_order, active: catEdit.active,
    }), 'Kategorie gespeichert', () => { setCatEdit(null); cats.reload(); });
  };

  return (
    <div className="stack">
      <div className="row between">
        <h2 className="headline-s">Kategorien</h2>
        <button className="btn tonal" onClick={() => setCatEdit({ id: '', name: '', description: '', icon: 'help', sort_order: 100, active: true })}><Icon name="add" /> Kategorie</button>
      </div>
      <div className="table-wrap"><table className="data">
        <thead><tr><th>ID</th><th>Name</th><th>Beschreibung</th><th>Reihenfolge</th><th>Aktiv</th><th /></tr></thead>
        <tbody>{cats.data?.map((c) => (
          <tr key={c.id}><td className="mono">{c.id}</td><td><span className="row"><Icon name={c.icon} size={18} />{c.name}</span></td><td>{c.description}</td><td>{c.sort_order}</td>
            <td>{c.active ? 'Ja' : 'Nein'}</td><td><span className="row nowrap">
              <button className="icon-btn" aria-label={`${c.name} bearbeiten`} title="Bearbeiten" onClick={() => setCatEdit(c)}><Icon name="edit" /></button>
              {c.id !== 'general' ? <button className="icon-btn danger-text" aria-label={`${c.name} löschen`} title="Endgültig löschen" onClick={() => void askDelete('category', c.id, c.name)}><Icon name="delete" /></button> : null}
            </span></td></tr>
        ))}</tbody>
      </table></div>

      <div className="row between">
        <h2 className="headline-s">Katalogeinträge & Formulare</h2>
        <button className="btn filled" onClick={() => open({ ...EMPTY_ITEM })}><Icon name="add" /> Neuer Eintrag</button>
      </div>
      <ErrorBanner error={items.error} />
      {items.loading ? <ListSkeleton /> : (
        <div className="table-wrap"><table className="data">
          <thead><tr><th>Name</th><th>Kategorie</th><th>Felder</th><th>Priorität</th><th>Freigabe</th><th>Status</th><th /></tr></thead>
          <tbody>{items.data?.map((i) => (
            <tr key={i.id}>
              <td><strong>{i.name}</strong><br /><span className="body-s muted">{i.description}</span></td>
              <td>{i.category_id}</td><td>{i.form_schema.fields.length}</td><td>{PRIORITY_LABEL[i.default_priority]}</td>
              <td>{i.requires_approval ? 'Ja' : 'Nein'}{i.allow_group ? ' · Gruppe' : ''}</td>
              <td>{i.active ? <span className="chip tone-success">aktiv</span> : <span className="chip tone-neutral">inaktiv</span>}</td>
              <td><span className="row nowrap">
                <button className="icon-btn" aria-label={`${i.name} in der Vorschau ansehen`} title="Vorschau: so sehen Mitarbeitende den Antrag" onClick={() => showPreview(i)}><Icon name="visibility" /></button>
                <button className="icon-btn" aria-label={`${i.name} duplizieren`} title="Duplizieren (Kopie anlegen)" onClick={() => duplicate(i)}><Icon name="copy" /></button>
                <button className="icon-btn" aria-label={`${i.name} bearbeiten`} title="Bearbeiten" onClick={() => open(i)}><Icon name="edit" /></button>
                <button className="icon-btn danger-text" aria-label={`${i.name} löschen`} title="Endgültig löschen" onClick={() => void askDelete('item', i.id, i.name)}><Icon name="delete" /></button>
              </span></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}

      <Dialog open={!!edit} title={edit?.id ? 'Katalogeintrag bearbeiten' : 'Neuer Katalogeintrag'} onClose={() => setEdit(null)}
        actions={<>
          {edit ? <button className="btn text" onClick={() => showPreview(edit, schemaText)}><Icon name="visibility" size={18} /> Vorschau wie Mitarbeitende</button> : null}
          {edit?.id ? <button className="btn text" title="Neuen Eintrag mit diesen Angaben anlegen" onClick={() => {
            let schema: FormSchema;
            try { schema = JSON.parse(schemaText) as FormSchema; } catch { s.setError(new Error('Formulardefinition ist kein gültiges JSON')); return; }
            duplicate(edit, schema);
          }}><Icon name="copy" size={18} /> Duplizieren</button> : null}
          <span className="grow" />
          <button className="btn text" onClick={() => setEdit(null)}>Abbrechen</button><button className="btn filled" disabled={s.busy} onClick={() => void saveItem()}>Speichern</button></>}>
        {edit ? (
          <>
            <ErrorBanner error={s.error} />
            {!edit.id && edit.name.startsWith('Kopie von ') ? <div className="banner tone-info"><Icon name="info" /><div>Kopie – wird erst mit „Speichern“ als neuer, inaktiver Eintrag angelegt. Namen anpassen und bei Bedarf aktivieren.</div></div> : null}
            <div className="field"><label htmlFor="i-name">Name</label><input id="i-name" className="input" maxLength={120} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></div>
            <div className="field"><label htmlFor="i-desc">Beschreibung</label><input id="i-desc" className="input" maxLength={1000} value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></div>
            <div className="field"><label htmlFor="i-kw">Suchbegriffe für Katalogsuche und Assistent (optional)</label>
              <input id="i-kw" className="input" maxLength={500} value={edit.keywords ?? ''} placeholder="z. B. maus tastatur headset dockingstation"
                onChange={(e) => setEdit({ ...edit, keywords: e.target.value })} />
              <span className="supporting">Wörter, mit denen Mitarbeitende das Anliegen beschreiben würden – durch Leerzeichen getrennt.</span></div>
            <div className="form-grid">
              <div className="field"><label htmlFor="i-cat">Kategorie</label>
                <select id="i-cat" className="select" value={edit.category_id} onChange={(e) => setEdit({ ...edit, category_id: e.target.value })}>
                  {cats.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select></div>
              <div className="field"><label htmlFor="i-prio">Standardpriorität</label>
                <select id="i-prio" className="select" value={edit.default_priority} onChange={(e) => setEdit({ ...edit, default_priority: e.target.value as Priority })}>
                  {(['low', 'medium', 'high', 'critical'] as const).map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
                </select></div>
              <div className="field"><label htmlFor="i-sort">Reihenfolge</label><input id="i-sort" type="number" className="input" value={edit.sort_order} onChange={(e) => setEdit({ ...edit, sort_order: Number(e.target.value) || 0 })} /></div>
            </div>
            <div className="row">
              <label className="checkbox"><input type="checkbox" checked={edit.requires_approval} onChange={(e) => setEdit({ ...edit, requires_approval: e.target.checked })} /> Freigabe erforderlich</label>
              <label className="checkbox" title="Antrag für mehrere Personen oder eine ganze Abteilung"><input type="checkbox" checked={edit.allow_group} onChange={(e) => setEdit({ ...edit, allow_group: e.target.checked })} /> Gruppenantrag möglich</label>
              <label className="checkbox"><input type="checkbox" checked={edit.popular} onChange={(e) => setEdit({ ...edit, popular: e.target.checked })} /> Schnellzugriff</label>
              <label className="checkbox"><input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> Aktiv</label>
            </div>
            <div className="field">
              <label htmlFor="i-schema">Formulardefinition (JSON)</label>
              <FieldPalette text={schemaText} onChange={setSchemaText} onError={(m) => s.setError(new Error(m))} />
              <div className="schema-editor">
                <textarea id="i-schema" className="textarea code-edit" spellCheck={false} value={schemaText} onChange={(e) => setSchemaText(e.target.value)} />
                <SchemaPreview text={schemaText} />
              </div>
              <span className="supporting">Feldtypen: text, textarea, email, number, date, checkbox, select. Attribute: name, label, required, help, maxLength, pattern, min, max, options[], when {`{field, equals}`} oder {`{anyOf: [...]}`} (ODER) bzw. {`{allOf: [...]}`} (UND) (bedingtes Feld), prefill (email, name, personnelNo), requiredIfAny [Feldnamen] (Pflicht, sobald eines davon ausgefüllt/angehakt ist). Formularebene: requireOneOf [Feldnamen] (mind. eines ausgefüllt, z. B. Bundles). Die Definition wird serverseitig validiert (u. a. ReDoS-Schutz für Muster).</span>
            </div>
          </>
        ) : null}
      </Dialog>

      <Dialog open={!!del} title={del?.kind === 'category' ? 'Kategorie endgültig löschen?' : 'Katalogeintrag endgültig löschen?'} onClose={() => setDel(null)}
        actions={<>
          <button className="btn text" onClick={() => setDel(null)}>Abbrechen</button>
          <button className="btn filled danger" disabled={s.busy || blocked || delConfirm.trim() !== del?.name}
            onClick={() => del && void s.save(
              () => api.post(del.kind === 'item' ? `/api/admin/catalog-items/${del.id}/delete` : `/api/admin/categories/${encodeURIComponent(del.id)}/delete`),
              `„${del.name}“ gelöscht`, () => { setDel(null); items.reload(); cats.reload(); })}>
            <Icon name="delete" size={18} /> Endgültig löschen
          </button>
        </>}>
        {del ? (
          <div className="stack">
            <ErrorBanner error={s.error} />
            {!del.usage ? <span className="body-m muted">Prüfe Verwendung …</span> : del.kind === 'item' ? (
              del.usage!.tickets > 0 ? (
                <div className="banner tone-warning"><Icon name="warning" /><div>Es gibt noch <strong>{del.usage!.tickets} {del.usage!.tickets === 1 ? 'Ticket' : 'Tickets'}</strong> zu „{del.name}“. Ohne das Formular wären deren Angaben nicht mehr lesbar – <strong>deaktivieren</strong> Sie den Eintrag stattdessen. Löschen geht, sobald keine Tickets mehr darauf verweisen (z. B. nach dem Werkszustand).</div></div>
              ) : (
                <p className="body-m">„{del.name}“ und sein Formular werden <strong>endgültig gelöscht</strong>. Das lässt sich nicht rückgängig machen – zum vorübergehenden Ausblenden genügt „Aktiv“ abwählen.
                  {del.usage!.anonymized ? ` ${del.usage!.anonymized} anonymisierte Altickets verlieren den Verweis (sie enthalten keine Formularangaben mehr).` : ''}</p>
              )
            ) : del.usage!.protected ? (
              <div className="banner tone-info"><Icon name="info" /><div>Die Kategorie „general“ ist der Standard für neue Einträge und kann nicht gelöscht werden.</div></div>
            ) : del.usage!.tickets > 0 ? (
              <div className="banner tone-warning"><Icon name="warning" /><div>Es gibt noch <strong>{del.usage!.tickets} {del.usage!.tickets === 1 ? 'Ticket' : 'Tickets'}</strong> in „{del.name}“ – <strong>deaktivieren</strong> Sie die Kategorie stattdessen. Löschen geht, sobald keine Tickets mehr darauf verweisen (z. B. nach dem Werkszustand).</div></div>
            ) : (
              <p className="body-m">Die Kategorie „{del.name}“ wird <strong>endgültig gelöscht</strong>
                {del.usage!.items ? <>, zusammen mit <strong>{del.usage!.items} {del.usage!.items === 1 ? 'Katalogeintrag' : 'Katalogeinträgen'}</strong> samt Formularen</> : ''}.
                {del.usage!.solutions ? ` ${del.usage!.solutions} Standardlösung(en) gelten danach für alle Kategorien.` : ''} Das lässt sich nicht rückgängig machen.</p>
            )}
            {del.usage && !blocked ? (
              <div className="field"><label htmlFor="del-confirm">Zur Bestätigung den Namen eingeben: <strong>{del.name}</strong></label>
                <input id="del-confirm" className="input" autoComplete="off" value={delConfirm} onChange={(e) => setDelConfirm(e.target.value)} /></div>
            ) : null}
          </div>
        ) : null}
      </Dialog>

      <Dialog open={!!preview} title="Vorschau: Antrag aus Sicht der Mitarbeitenden" onClose={() => setPreview(null)}
        actions={<button className="btn filled" onClick={() => setPreview(null)}>Schließen</button>}>
        {preview ? <RequestFormBody key={JSON.stringify(preview)} item={preview} preview onClose={() => setPreview(null)} /> : null}
      </Dialog>

      <Dialog open={!!catEdit} title="Kategorie" onClose={() => setCatEdit(null)}
        actions={<><button className="btn text" onClick={() => setCatEdit(null)}>Abbrechen</button><button className="btn filled" disabled={s.busy} onClick={() => void saveCat()}>Speichern</button></>}>
        {catEdit ? (
          <>
            <ErrorBanner error={s.error} />
            <div className="field"><label htmlFor="c-id">ID (a–z, 0–9, -)</label><input id="c-id" className="input" pattern="[a-z0-9-]{2,40}" value={catEdit.id} onChange={(e) => setCatEdit({ ...catEdit, id: e.target.value })} /></div>
            <div className="field"><label htmlFor="c-name">Name</label><input id="c-name" className="input" value={catEdit.name} onChange={(e) => setCatEdit({ ...catEdit, name: e.target.value })} /></div>
            <div className="field"><label htmlFor="c-desc">Beschreibung</label><input id="c-desc" className="input" value={catEdit.description} onChange={(e) => setCatEdit({ ...catEdit, description: e.target.value })} /></div>
            <div className="form-grid">
              <div className="field"><label htmlFor="c-icon">Icon</label>
                <select id="c-icon" className="select" value={catEdit.icon} onChange={(e) => setCatEdit({ ...catEdit, icon: e.target.value })}>
                  {['laptop', 'apps', 'call', 'key', 'person_add', 'dns', 'verified', 'help', 'support', 'lock', 'group', 'chat', 'bolt'].map((i) => <option key={i} value={i}>{i}</option>)}
                </select></div>
              <div className="field"><label htmlFor="c-sort">Reihenfolge</label><input id="c-sort" type="number" className="input" value={catEdit.sort_order} onChange={(e) => setCatEdit({ ...catEdit, sort_order: Number(e.target.value) || 0 })} /></div>
            </div>
            <label className="checkbox"><input type="checkbox" checked={catEdit.active} onChange={(e) => setCatEdit({ ...catEdit, active: e.target.checked })} /> Aktiv</label>
          </>
        ) : null}
      </Dialog>
    </div>
  );
}

/* =============================================================== Workflow */
interface WfStatus { code: string; label: string; description: string; color_role: ColorRole; is_final: boolean }
interface WfTransition { from: string; to: string; role: 'user' | 'first-level' | 'admin' }
const COLOR_ROLES: ColorRole[] = ['neutral', 'primary', 'secondary', 'tertiary', 'success', 'warning', 'error'];

function WorkflowAdmin() {
  const wf = useApi(() => api.get<{ statuses: WfStatus[]; transitions: WfTransition[] }>('/api/admin/workflow'), []);
  const [role, setRole] = useState<WfTransition['role']>('first-level');
  const [set, setSet] = useState<Set<string>>(new Set());
  const [statusEdit, setStatusEdit] = useState<WfStatus | null>(null);
  const s = useSaver();

  useEffect(() => {
    if (wf.data) setSet(new Set(wf.data.transitions.map((t) => `${t.from}|${t.to}|${t.role}`)));
  }, [wf.data]);

  if (wf.loading) return <ListSkeleton />;
  if (wf.error || !wf.data) return <ErrorBanner error={wf.error} />;
  const st = wf.data.statuses;
  const toggle = (k: string) => setSet((p) => { const n = new Set(p); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const saveTransitions = () => s.save(() => api.put('/api/admin/transitions', {
    transitions: [...set].map((k) => { const [from, to, r] = k.split('|'); return { from, to, role: r }; }),
  }), 'Workflow gespeichert', wf.reload);

  return (
    <div className="stack">
      <ErrorBanner error={s.error} />
      <h2 className="headline-s">Status</h2>
      <div className="table-wrap"><table className="data">
        <thead><tr><th>Code</th><th>Anzeige</th><th>Beschreibung</th><th>Endstatus</th><th /></tr></thead>
        <tbody>{st.map((x) => (
          <tr key={x.code}><td className="mono">{x.code}</td><td><StatusChip label={x.label} color={x.color_role} /></td><td>{x.description}</td><td>{x.is_final ? 'Ja' : 'Nein'}</td>
            <td><button className="icon-btn" aria-label={`Status ${x.label} bearbeiten`} onClick={() => setStatusEdit(x)}><Icon name="edit" /></button></td></tr>
        ))}</tbody>
      </table></div>

      <div className="row between">
        <h2 className="headline-s">Statusübergänge</h2>
        <div className="segmented" role="group" aria-label="Rolle">
          {(['user', 'first-level', 'admin'] as const).map((r) => (
            <button key={r} type="button" aria-pressed={role === r} onClick={() => setRole(r)}>{ROLE_LABEL[r]}</button>
          ))}
        </div>
      </div>
      <p className="body-m muted">Wer darf ein Ticket von welchem Status in welchen setzen? Zeile = von, Spalte = nach.</p>
      <Help>Die Rolle „Mitarbeitende“ gilt nur für eigene Tickets. Alle Übergänge werden serverseitig erzwungen und im Audit-Log protokolliert.</Help>
      <div className="table-wrap"><table className="data">
        <thead><tr><th>von \ nach</th>{st.map((x) => <th key={x.code}>{x.label}</th>)}</tr></thead>
        <tbody>{st.map((from) => (
          <tr key={from.code}><th scope="row">{from.label}</th>
            {st.map((to) => (
              <td key={to.code}>{from.code === to.code ? '—' : (
                <input type="checkbox" aria-label={`${from.label} nach ${to.label} für ${ROLE_LABEL[role]}`}
                  checked={set.has(`${from.code}|${to.code}|${role}`)} onChange={() => toggle(`${from.code}|${to.code}|${role}`)} />
              )}</td>
            ))}
          </tr>
        ))}</tbody>
      </table></div>
      <div className="row"><button className="btn filled" disabled={s.busy} onClick={() => void saveTransitions()}><Icon name="check" /> Workflow speichern</button></div>

      <Dialog open={!!statusEdit} title="Status bearbeiten" onClose={() => setStatusEdit(null)}
        actions={<><button className="btn text" onClick={() => setStatusEdit(null)}>Abbrechen</button>
          <button className="btn filled" disabled={s.busy} onClick={() => statusEdit && void s.save(() => api.put(`/api/admin/statuses/${statusEdit.code}`, {
            label: statusEdit.label, description: statusEdit.description, colorRole: statusEdit.color_role,
          }), 'Status gespeichert', () => { setStatusEdit(null); wf.reload(); })}>Speichern</button></>}>
        {statusEdit ? (
          <>
            <div className="field"><label htmlFor="s-l">Anzeigename</label><input id="s-l" className="input" maxLength={60} value={statusEdit.label} onChange={(e) => setStatusEdit({ ...statusEdit, label: e.target.value })} /></div>
            <div className="field"><label htmlFor="s-d">Beschreibung</label><input id="s-d" className="input" maxLength={300} value={statusEdit.description} onChange={(e) => setStatusEdit({ ...statusEdit, description: e.target.value })} /></div>
            <div className="field"><label htmlFor="s-c">Farbrolle</label>
              <select id="s-c" className="select" value={statusEdit.color_role} onChange={(e) => setStatusEdit({ ...statusEdit, color_role: e.target.value as ColorRole })}>
                {COLOR_ROLES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select></div>
            <StatusChip label={statusEdit.label} color={statusEdit.color_role} />
          </>
        ) : null}
      </Dialog>
    </div>
  );
}

/* =============================================================== SLA */
interface Sla { priority: Priority; name: string; response_minutes: number; resolution_minutes: number; business_hours_only: boolean }
function SlaAdmin({ site }: { site: SiteRef }) {
  const sla = useApi(() => api.get<Sla[]>('/api/admin/sla', { siteId: site.id }), [site.id]);
  const [rows, setRows] = useState<Sla[]>([]);
  const s = useSaver();
  useEffect(() => { if (sla.data) setRows(sla.data); }, [sla.data]);
  if (sla.loading) return <ListSkeleton />;
  const upd = (p: Priority, patch: Partial<Sla>) => setRows((r) => r.map((x) => (x.priority === p ? { ...x, ...patch } : x)));
  return (
    <div className="stack">
      <ErrorBanner error={sla.error ?? s.error} />
      <ServiceHoursAdmin site={site} />
      <h2 className="headline-s">SLA-Fristen</h2>
      <p className="body-m muted">Fristen je Priorität in Minuten für Tickets an {site.name}.</p>
      <Help>„Nur Geschäftszeiten“ zählt nur die oben eingetragenen Servicezeiten. Änderungen gelten für neu erstellte bzw. neu priorisierte Tickets.</Help>
      <div className="table-wrap"><table className="data">
        <thead><tr><th>Priorität</th><th>Bezeichnung</th><th>Reaktion (min)</th><th>Lösung (min)</th><th>Nur Geschäftszeiten</th><th /></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.priority}>
            <td><span className={`prio ${r.priority}`}>{PRIORITY_LABEL[r.priority]}</span></td>
            <td><input aria-label="Bezeichnung" className="input" value={r.name} maxLength={80} onChange={(e) => upd(r.priority, { name: e.target.value })} /></td>
            <td><input aria-label="Reaktionszeit" type="number" min={1} className="input" value={r.response_minutes} onChange={(e) => upd(r.priority, { response_minutes: Number(e.target.value) })} /></td>
            <td><input aria-label="Lösungszeit" type="number" min={1} className="input" value={r.resolution_minutes} onChange={(e) => upd(r.priority, { resolution_minutes: Number(e.target.value) })} /></td>
            <td><input aria-label="Nur Geschäftszeiten" type="checkbox" className="switch" checked={r.business_hours_only} onChange={(e) => upd(r.priority, { business_hours_only: e.target.checked })} /></td>
            <td><button className="btn tonal small" disabled={s.busy} onClick={() => void s.save(() => api.put(`/api/admin/sla/${r.priority}`, {
              siteId: site.id,
              name: r.name, responseMinutes: r.response_minutes, resolutionMinutes: r.resolution_minutes, businessHoursOnly: r.business_hours_only,
            }), `SLA „${PRIORITY_LABEL[r.priority]}“ gespeichert`, sla.reload)}>Speichern</button></td>
          </tr>
        ))}</tbody>
      </table></div>
    </div>
  );
}

/* =============================================================== Servicezeiten */
interface HoursRange { open: string; close: string }
interface HoursDay { weekday: number; ranges: HoursRange[] }
interface Closure { date: string; label: string; kind?: 'holiday' | 'custom' }
interface Hours {
  site: SiteRef; phone: string;
  days: HoursDay[]; note: string; summary: string; openNow: boolean;
  holidays: boolean; closures: Closure[]; upcoming: Closure[]; closedToday: string | null;
}
const fmtDay = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
const WEEKDAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];

/** Fehlertext für einen Tag: Ende vor Beginn oder überschneidende Zeitfenster */
function rangeError(ranges: HoursRange[]): string | null {
  const sorted = [...ranges].sort((x, y) => x.open.localeCompare(y.open));
  for (let i = 0; i < sorted.length; i++) {
    const r = sorted[i]!;
    if (!r.open || !r.close) return 'Beginn und Ende angeben';
    if (r.open >= r.close) return `Ende muss nach dem Beginn liegen (${r.open}–${r.close})`;
    const prev = sorted[i - 1];
    if (prev && r.open < prev.close) return 'Zeitfenster überschneiden sich';
  }
  return null;
}

function ServiceHoursAdmin({ site }: { site: SiteRef }) {
  const hours = useApi(() => api.get<Hours>('/api/admin/service-hours', { siteId: site.id }), [site.id]);
  const [phone, setPhone] = useState('');
  const [days, setDays] = useState<HoursDay[]>([]);
  const [note, setNote] = useState('');
  const [holidays, setHolidays] = useState(true);
  const [closures, setClosures] = useState<Closure[]>([]);
  const [newDate, setNewDate] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const s = useSaver();
  useEffect(() => {
    if (hours.data) {
      setDays(hours.data.days); setNote(hours.data.note); setPhone(hours.data.phone);
      setHolidays(hours.data.holidays ?? true); setClosures(hours.data.closures ?? []);
    }
  }, [hours.data]);
  const addClosure = () => {
    if (!newDate || !newLabel.trim()) return;
    setClosures((c) => [...c.filter((x) => x.date !== newDate), { date: newDate, label: newLabel.trim() }].sort((a, b) => a.date.localeCompare(b.date)));
    setNewDate(''); setNewLabel('');
  };
  const setRanges = (w: number, ranges: HoursRange[]) => setDays((d) => d.map((x) => (x.weekday === w ? { ...x, ranges } : x)));
  const invalid = days.some((d) => rangeError(d.ranges) !== null);
  const copyMonday = () => {
    const mo = days.find((d) => d.weekday === 1);
    if (mo) setDays((d) => d.map((x) => (x.weekday <= 5 ? { ...x, ranges: mo.ranges.map((r) => ({ ...r })) } : x)));
  };
  const sortedForSave = () => days.map((d) => ({ weekday: d.weekday, ranges: [...d.ranges].sort((x, y) => x.open.localeCompare(y.open)) }));

  return (
    <section className="card stack" aria-labelledby="hours-title">
      <div className="row between wrap">
        <h2 id="hours-title" className="headline-s">Servicezeiten</h2>
        {hours.data ? <span className={`chip ${hours.data.openNow ? 'tone-success' : 'tone-neutral'}`}>{hours.data.openNow ? 'jetzt geöffnet' : hours.data.closedToday ? `heute geschlossen (${hours.data.closedToday})` : 'jetzt geschlossen'}</span> : null}
      </div>
      <p className="body-m muted">Wann der Service Desk {site.name} erreichbar ist – je Tag ein oder mehrere Zeitfenster.</p>
      <Help>Z. B. 07:30–12:00 und 13:00–16:00 für eine Mittagspause. Die Zeiten stehen auf der Startseite bei „Dringende Störung?“ und gelten für SLA-Fristen mit „Nur Geschäftszeiten“.</Help>
      <ErrorBanner error={hours.error ?? s.error} />
      {hours.loading ? <ListSkeleton rows={3} /> : (
        <>
          <div className="admin-cols">
          <div className="hours-grid">
            {days.map((d) => {
              const err = rangeError(d.ranges);
              const name = WEEKDAYS[d.weekday - 1];
              return (
                <div key={d.weekday} className="hours-row">
                  <div className="row">
                    <input type="checkbox" className="switch" aria-label={`${name} geöffnet`} checked={d.ranges.length > 0}
                      onChange={(e) => setRanges(d.weekday, e.target.checked ? [{ open: '08:00', close: '16:00' }] : [])} />
                    <strong>{name}</strong>
                  </div>
                  <div className="stack gap-sm">
                    {d.ranges.length === 0 ? <span className="muted">geschlossen</span> : d.ranges.map((r, i) => (
                      <div key={i} className="row hours-range">
                        <input type="time" className="input" aria-label={`${name} Zeitfenster ${i + 1} von`} value={r.open} step={300}
                          onChange={(e) => setRanges(d.weekday, d.ranges.map((x, j) => (j === i ? { ...x, open: e.target.value } : x)))} />
                        <span aria-hidden="true">–</span>
                        <input type="time" className="input" aria-label={`${name} Zeitfenster ${i + 1} bis`} value={r.close} step={300}
                          onChange={(e) => setRanges(d.weekday, d.ranges.map((x, j) => (j === i ? { ...x, close: e.target.value } : x)))} />
                        {d.ranges.length > 1 ? (
                          <button type="button" className="icon-btn" aria-label={`${name} Zeitfenster ${i + 1} entfernen`} title="Zeitfenster entfernen"
                            onClick={() => setRanges(d.weekday, d.ranges.filter((_, j) => j !== i))}><Icon name="close" size={18} /></button>
                        ) : null}
                      </div>
                    ))}
                    {d.ranges.length > 0 && d.ranges.length < 4 ? (
                      <button type="button" className="btn text small" onClick={() => {
                        const sorted = [...d.ranges].sort((x, y) => x.open.localeCompare(y.open));
                        const last = sorted[sorted.length - 1]!;
                        const h = Math.min(23, Number(last.close.slice(0, 2)) + 1);
                        setRanges(d.weekday, [...d.ranges, { open: `${String(h).padStart(2, '0')}:00`, close: `${String(Math.min(23, h + 3)).padStart(2, '0')}:00` }]);
                      }}><Icon name="add" size={16} />Zeitfenster (z. B. nach der Mittagspause)</button>
                    ) : null}
                    {err ? <span className="body-s text-error">{err}</span> : null}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="stack gap-sm">
            <h3 className="title-m">Feiertage &amp; Schließtage</h3>
            <label className="checkbox"><input type="checkbox" checked={holidays} onChange={(e) => setHolidays(e.target.checked)} />
              Bundesweite gesetzliche Feiertage als geschlossen behandeln (Neujahr, Karfreitag, Ostermontag, 1. Mai, Christi Himmelfahrt, Pfingstmontag, 3. Oktober, 1./2. Weihnachtstag)</label>
            <p className="body-s muted">Zusätzliche Schließtage – z. B. Landesfeiertage, Brückentage, Heiligabend/Silvester oder Betriebsruhe. An diesen Tagen laufen keine SLA-Fristen (bei „Nur Geschäftszeiten“) und die Startseite zeigt „geschlossen“.</p>
            {closures.length ? (
              <ul className="closure-list">
                {closures.map((c) => (
                  <li key={c.date}>
                    <span className="mono">{fmtDay(c.date)}</span><span>{c.label}</span>
                    <button type="button" className="icon-btn" aria-label={`Schließtag ${c.label} am ${fmtDay(c.date)} entfernen`} title="Entfernen"
                      onClick={() => setClosures((x) => x.filter((y) => y.date !== c.date))}><Icon name="close" size={18} /></button>
                  </li>
                ))}
              </ul>
            ) : <span className="body-s muted">Keine zusätzlichen Schließtage eingetragen.</span>}
            <div className="row wrap">
              <input type="date" className="input" aria-label="Datum des Schließtags" value={newDate} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setNewDate(e.target.value)} />
              <input className="input" aria-label="Bezeichnung des Schließtags" maxLength={100} placeholder="z. B. Brückentag" value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addClosure(); } }} />
              <button type="button" className="btn tonal small" disabled={!newDate || !newLabel.trim()} onClick={addClosure}><Icon name="add" size={16} />Schließtag</button>
            </div>
            {hours.data?.upcoming?.length ? (
              <p className="body-s muted">Nächste geschlossene Tage (gespeicherter Stand): {hours.data.upcoming.map((c) => `${fmtDay(c.date)} ${c.label}`).join(' · ')}</p>
            ) : null}
          </div>
          </div>
          <div className="field">
            <label htmlFor="hours-phone">Telefon des Service Desks</label>
            <input id="hours-phone" className="input" maxLength={60} value={phone} placeholder={getRuntimeConfig()?.supportPhone ?? ''} onChange={(e) => setPhone(e.target.value)} />
            <span className="supporting">Steht auf der Startseite der Mitarbeitenden dieser Dienststelle. Leer: die Nummer aus der Installation.</span>
          </div>
          <div className="field">
            <label htmlFor="hours-note">Hinweis (optional)</label>
            <input id="hours-note" className="input" maxLength={300} value={note} placeholder="z. B. Außerhalb der Servicezeiten: Bereitschaft über die Wache"
              onChange={(e) => setNote(e.target.value)} />
          </div>
          <div className="row between wrap">
            <button className="btn text small" onClick={copyMonday}><Icon name="history" size={16} />Montag auf Di–Fr übernehmen</button>
            <button className="btn filled" disabled={s.busy || invalid} onClick={() => void s.save(
              () => api.put('/api/admin/service-hours', { siteId: site.id, phone: phone.trim(), days: sortedForSave(), note, holidays, closures: closures.map(({ date, label }) => ({ date, label })) }), 'Servicezeiten gespeichert', hours.reload)}>Speichern</button>
          </div>
          {hours.data ? <p className="body-s muted">Anzeige auf der Startseite: {hours.data.summary}{hours.data.note ? ` – ${hours.data.note}` : ''}</p> : null}
        </>
      )}
    </section>
  );
}

/* =============================================================== Lösungen */
/** Einträge für alle Dienststellen ändert nur die Administration des Portals. */
const canManage = (m: { all: boolean; sites: SiteRef[] }, siteId: string | null) => m.all || m.sites.some((x) => x.id === siteId);

function SolutionsAdmin() {
  const sol = useApi(() => api.get<Solution[]>('/api/admin/solutions'), []);
  // /api/admin/categories ist der Administration des Portals vorbehalten
  const cats = useApi(() => api.get<{ categories: { id: string; name: string }[] }>('/api/catalog'), []);
  const m = useManagedSites();
  const [edit, setEdit] = useState<(Solution & { active: boolean; self_service: boolean; keywords: string }) | null>(null);
  const [filter, setFilter] = useState<'all' | 'self' | 'support'>('all');
  const s = useSaver();
  const shown = (sol.data ?? []).filter((x) => filter === 'all' || (filter === 'self') === !!x.self_service);
  return (
    <div className="stack">
      <div className="row between wrap">
        <h2 className="headline-s">Standardlösungen &amp; Selbsthilfe</h2>
        <div className="row wrap">
          <select className="select" aria-label="Filter" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
            <option value="all">Alle</option><option value="self">Selbsthilfe-Artikel</option><option value="support">Nur Support-Textbausteine</option>
          </select>
          <button className="btn filled" onClick={() => setEdit({ id: '', category_id: null, site_id: m.all ? null : m.sites[0]?.id ?? null, title: '', body: '', active: true, self_service: false, keywords: '' })}><Icon name="add" /> Neu</button>
        </div>
      </div>
      <p className="body-m muted">Textbausteine zum Lösen von Tickets; als Selbsthilfe markierte schlägt auch der Hilfe-Assistent vor.</p>
      <Help>Selbsthilfe-Artikel als Anleitung zum Selbermachen formulieren. Änderungen wirken im Assistenten nach spätestens einer Minute.</Help>
      <ErrorBanner error={sol.error} />
      {sol.loading ? <ListSkeleton /> : shown.length ? (
        <div className="grid cols-2">{shown.map((x) => (
          <div key={x.id} className="card stack">
            <span className="row between"><span className="title-m">{x.title}</span>
              {canManage(m, x.site_id) ? <button className="icon-btn" aria-label={`${x.title} bearbeiten`} onClick={() => setEdit({ ...x, active: x.active ?? true, self_service: !!x.self_service, keywords: x.keywords ?? '' })}><Icon name="edit" /></button> : null}</span>
            <span className="row wrap"><span className="chip tone-secondary">{x.category_id ?? 'alle Kategorien'}</span>
              {m.sites.length > 1 || !m.all ? <span className="chip tone-neutral"><Icon name="building" size={14} />{m.nameOf(x.site_id)}</span> : null}
              {x.self_service ? <span className="chip tone-tertiary">Selbsthilfe</span> : null}
              {x.active ? null : <span className="chip tone-neutral">inaktiv</span>}</span>
            <p className="body-m muted pre">{x.body}</p>
          </div>
        ))}</div>
      ) : <EmptyState title="Noch keine Standardlösungen" />}
      <Dialog open={!!edit} title={edit?.id ? 'Lösung bearbeiten' : 'Neue Lösung'} onClose={() => setEdit(null)}
        actions={<><button className="btn text" onClick={() => setEdit(null)}>Abbrechen</button>
          <button className="btn filled" disabled={s.busy} onClick={() => edit && void s.save(() => {
            const body = { categoryId: edit.category_id, siteId: edit.site_id, title: edit.title, body: edit.body, active: edit.active, selfService: edit.self_service, keywords: edit.keywords };
            return edit.id ? api.put(`/api/admin/solutions/${edit.id}`, body) : api.post('/api/admin/solutions', body);
          }, 'Lösung gespeichert', () => { setEdit(null); sol.reload(); })}>Speichern</button></>}>
        {edit ? (
          <>
            <ErrorBanner error={s.error} />
            <div className="field"><label htmlFor="so-t">Titel</label><input id="so-t" className="input" maxLength={120} value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></div>
            <div className="field"><label htmlFor="so-c">Kategorie</label>
              <select id="so-c" className="select" value={edit.category_id ?? ''} onChange={(e) => setEdit({ ...edit, category_id: e.target.value || null })}>
                <option value="">Alle Kategorien</option>
                {cats.data?.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                {edit.category_id && cats.data && !cats.data.categories.some((c) => c.id === edit.category_id) ? <option value={edit.category_id}>{edit.category_id} (inaktiv)</option> : null}
              </select></div>
            <SiteScopeField id="so-s" value={edit.site_id} onChange={(site_id) => setEdit({ ...edit, site_id })} />
            <div className="field"><label htmlFor="so-b">{edit.self_service ? 'Anleitung (Text an die anfragende Person)' : 'Text an die anfragende Person'}</label><textarea id="so-b" className="textarea" maxLength={5000} value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} /></div>
            <label className="checkbox"><input type="checkbox" checked={edit.self_service} onChange={(e) => setEdit({ ...edit, self_service: e.target.checked })} /> Selbsthilfe – der Assistent schlägt den Text Mitarbeitenden vor</label>
            {edit.self_service ? (
              <div className="field"><label htmlFor="so-k">Suchbegriffe (optional)</label>
                <input id="so-k" className="input" maxLength={500} value={edit.keywords} placeholder="z. B. drucker toner papierstau scanner" onChange={(e) => setEdit({ ...edit, keywords: e.target.value })} />
                <span className="supporting">Wörter, mit denen Mitarbeitende das Problem beschreiben würden.</span></div>
            ) : null}
            <label className="checkbox"><input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> Aktiv</label>
          </>
        ) : null}
      </Dialog>
    </div>
  );
}

/* =============================================================== Antwortvorlagen */
interface AdminTemplate { id: string; site_id: string | null; title: string; body: string; active: boolean; sort_order: number }
function ReplyTemplatesAdmin() {
  const list = useApi(() => api.get<{ items: AdminTemplate[] }>('/api/admin/reply-templates'), []);
  const [edit, setEdit] = useState<(Omit<AdminTemplate, 'id'> & { id?: string }) | null>(null);
  const [del, setDel] = useState<AdminTemplate | null>(null);
  const m = useManagedSites();
  const s = useSaver();
  return (
    <div className="stack">
      <div className="row between wrap">
        <h2 className="headline-s">Antwortvorlagen</h2>
        <button className="btn filled" onClick={() => { s.setError(null); setEdit({ site_id: m.all ? null : m.sites[0]?.id ?? null, title: '', body: 'Hallo {Name},\n\n\n\nViele Grüße\n{Bearbeiter}', active: true, sort_order: 0 }); }}><Icon name="add" /> Neu</button>
      </div>
      <p className="body-m muted">Fertige Antworten, die der Support im Ticket über „Vorlage einfügen“ übernimmt.</p>
      <Help>Platzhalter: {PLACEHOLDER_HELP}. Standardlösungen unterstützen dieselben Platzhalter.</Help>
      <ErrorBanner error={list.error} />
      {list.loading ? <ListSkeleton /> : list.data?.items.length ? (
        <div className="grid cols-2">{list.data.items.map((x) => (
          <div key={x.id} className="card stack">
            <span className="row between"><span className="title-m">{x.title}</span>
              {canManage(m, x.site_id) ? <span className="row nowrap">
                <button className="icon-btn" aria-label={`${x.title} bearbeiten`} onClick={() => { s.setError(null); setEdit(x); }}><Icon name="edit" /></button>
                <button className="icon-btn danger-text" aria-label={`${x.title} löschen`} onClick={() => setDel(x)}><Icon name="delete" /></button>
              </span> : null}</span>
            <span className="row wrap">
              {m.sites.length > 1 || !m.all ? <span className="chip tone-neutral"><Icon name="building" size={14} />{m.nameOf(x.site_id)}</span> : null}
              {x.active ? null : <span className="chip tone-neutral">inaktiv</span>}</span>
            <p className="body-m muted pre">{x.body}</p>
          </div>
        ))}</div>
      ) : <EmptyState title="Noch keine Antwortvorlagen" />}
      <Dialog open={!!edit} title={edit?.id ? 'Vorlage bearbeiten' : 'Neue Vorlage'} onClose={() => setEdit(null)}
        actions={<><button className="btn text" onClick={() => setEdit(null)}>Abbrechen</button>
          <button className="btn filled" disabled={s.busy || !edit?.title.trim() || !edit?.body.trim()} onClick={() => edit && void s.save(() => {
            const body = { siteId: edit.site_id, title: edit.title.trim(), body: edit.body, active: edit.active, sortOrder: edit.sort_order };
            return edit.id ? api.put(`/api/admin/reply-templates/${edit.id}`, body) : api.post('/api/admin/reply-templates', body);
          }, 'Vorlage gespeichert', () => { setEdit(null); list.reload(); })}>Speichern</button></>}>
        {edit ? (
          <>
            <ErrorBanner error={s.error} />
            <div className="field"><label htmlFor="rt-t">Titel</label><input id="rt-t" className="input" maxLength={120} value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></div>
            <SiteScopeField id="rt-s" value={edit.site_id} onChange={(site_id) => setEdit({ ...edit, site_id })} />
            <div className="field"><label htmlFor="rt-b">Text</label><textarea id="rt-b" className="textarea" rows={8} maxLength={5000} value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} />
              <span className="supporting">Platzhalter: {PLACEHOLDER_HELP}</span></div>
            <div className="field"><label htmlFor="rt-o">Reihenfolge</label><input id="rt-o" type="number" className="input" value={edit.sort_order} onChange={(e) => setEdit({ ...edit, sort_order: Number(e.target.value) || 0 })} /></div>
            <label className="checkbox"><input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> Aktiv</label>
          </>
        ) : null}
      </Dialog>
      <Dialog open={!!del} title="Vorlage löschen?" onClose={() => setDel(null)}
        actions={<><button className="btn text" onClick={() => setDel(null)}>Abbrechen</button>
          <button className="btn filled danger" disabled={s.busy} onClick={() => del && void s.save(() => api.post(`/api/admin/reply-templates/${del.id}/delete`), 'Vorlage gelöscht', () => { setDel(null); list.reload(); })}>Löschen</button></>}>
        <p className="body-m">„{del?.title}“ wird gelöscht.</p>
      </Dialog>
    </div>
  );
}

/* =============================================================== Feldbausteine */
type Block = { label: string; icon: string; fields: (names: (base: string) => string) => FieldDef[] };
const PN_FIELD = { pattern: '^[169][0-9]{7}$', maxLength: 8, help: '8 Ziffern, beginnt mit 1, 6 oder 9' };
const BLOCKS: Block[] = [
  { label: 'Personalnummer', icon: 'person', fields: (n) => [{ name: n('personnelNo'), label: 'Personalnummer', type: 'text', required: true, ...PN_FIELD, prefill: 'personnelNo' }] },
  { label: 'E-Mail Antragsteller/in', icon: 'send', fields: (n) => [{ name: n('requesterEmail'), label: 'E-Mail Antragsteller/in', type: 'email', required: true, maxLength: 254, prefill: 'email' }] },
  { label: 'Name', icon: 'person_add', fields: (n) => [{ name: n('requesterName'), label: 'Name', type: 'text', required: true, maxLength: 120, prefill: 'name' }] },
  { label: 'Abteilung', icon: 'group', fields: (n) => [{ name: n('department'), label: 'Abteilung', type: 'text', required: true, maxLength: 80 }] },
  { label: 'Telefon für Rückfragen', icon: 'call', fields: (n) => [{ name: n('phone'), label: 'Telefon für Rückfragen', type: 'text', maxLength: 30, pattern: '^[0-9 +/-]{3,30}$' }] },
  { label: 'Kostenstelle', icon: 'category', fields: (n) => [{ name: n('costCenter'), label: 'Kostenstelle', type: 'text', maxLength: 10, pattern: '^[0-9]{3,10}$' }] },
  { label: 'Datum', icon: 'schedule', fields: (n) => [{ name: n('neededBy'), label: 'Benötigt bis', type: 'date' }] },
  { label: 'Begründung', icon: 'edit', fields: (n) => [{ name: n('reason'), label: 'Begründung', type: 'textarea', required: true, maxLength: 2000 }] },
  { label: 'Häkchen', icon: 'check', fields: (n) => [{ name: n('option'), label: 'Neue Option', type: 'checkbox' }] },
  { label: 'Auswahlliste', icon: 'list', fields: (n) => [{ name: n('choice'), label: 'Auswahl', type: 'select', required: true,
    options: [{ value: 'option-a', label: 'Option A' }, { value: 'option-b', label: 'Option B' }] }] },
  { label: 'Bestätigung', icon: 'verified', fields: (n) => [{ name: n('confirm'), label: 'Ich bestätige die Richtigkeit der Angaben', type: 'checkbox', required: true }] },
  { label: 'Hardware + Begründung', icon: 'laptop', fields: (n) => {
    const hw = [['hwNotebook', 'Notebook'], ['hwMonitor', 'Monitor'], ['hwHeadset', 'Headset'], ['hwWebcam', 'Webcam']].map(([b, l]) => ({ name: n(b!), label: l!, type: 'checkbox' as const, section: 'Benötigte Hardware' }));
    return [...hw, { name: n('hwReason'), label: 'Begründung Hardware', type: 'textarea', maxLength: 500, section: 'Benötigte Hardware', requiredIfAny: hw.map((f) => f.name) }];
  } },
];

/** Entfernt ein Feld und alle Verweise darauf (when, requiredIfAny, requireOneOf), damit die Definition gültig bleibt. */
function removeField(schema: FormSchema, name: string): FormSchema {
  const fields = schema.fields.filter((f) => f.name !== name).map((f) => {
    const out: FieldDef = { ...f };
    if (out.requiredIfAny) {
      const rest = out.requiredIfAny.filter((n) => n !== name);
      if (rest.length) out.requiredIfAny = rest; else delete out.requiredIfAny;
    }
    if (out.when) {
      const w = out.when;
      if ('anyOf' in w || 'allOf' in w) {
        const key = 'anyOf' in w ? 'anyOf' : 'allOf';
        const list = ('anyOf' in w ? w.anyOf : w.allOf).filter((c) => c.field !== name);
        if (list.length === 0) delete out.when;
        else out.when = (key === 'anyOf' ? { anyOf: list } : { allOf: list });
      } else if (w.field === name) {
        delete out.when;
      }
    }
    return out;
  });
  const next: FormSchema = { ...schema, fields };
  if (next.requireOneOf) {
    const rest = next.requireOneOf.filter((n) => n !== name);
    if (rest.length >= 2) next.requireOneOf = rest;
    else { delete next.requireOneOf; delete next.requireOneOfHint; }
  }
  return next;
}

function parseSchemaText(text: string): FormSchema | null {
  try {
    const schema = text.trim() ? (JSON.parse(text) as FormSchema) : { fields: [] };
    if (!schema || typeof schema !== 'object') return null;
    if (!Array.isArray(schema.fields)) schema.fields = [];
    return schema;
  } catch {
    return null;
  }
}

/** Feldbausteine per Klick anhängen (Feldnamen werden eindeutig gemacht) und Felder wieder entfernen. */
function FieldPalette({ text, onChange, onError }: { text: string; onChange: (t: string) => void; onError: (msg: string) => void }) {
  const [undo, setUndo] = useState<string[]>([]);
  const apply = (next: FormSchema) => {
    setUndo((u) => [...u.slice(-19), text]);
    onChange(JSON.stringify(next, null, 2));
  };
  const current = parseSchemaText(text);
  const remove = (name: string) => {
    if (!current) return;
    apply(removeField(current, name));
  };
  const insert = (b: Block) => {
    const schema = parseSchemaText(text);
    if (!schema) {
      onError('Baustein nicht eingefügt: Die Formulardefinition ist kein gültiges JSON. Bitte zuerst korrigieren.');
      return;
    }
    const used = new Set(schema.fields.map((f) => f.name));
    const n = (base: string) => {
      let name = base;
      for (let i = 2; used.has(name); i++) name = `${base}${i}`;
      used.add(name);
      return name;
    };
    apply({ ...schema, fields: [...schema.fields, ...b.fields(n)] });
  };
  return (
    <div className="stack gap-xs">
      <div className="field-palette" role="group" aria-label="Feldbausteine einfügen">
        <span className="label-l">Bausteine einfügen:</span>
        {BLOCKS.map((b) => (
          <button key={b.label} type="button" className="chip filter" onClick={() => insert(b)} title={`„${b.label}“ ans Ende anhängen`}>
            <Icon name={b.icon} size={16} />{b.label}
          </button>
        ))}
      </div>
      {current && current.fields.length > 0 ? (
        <div className="field-palette" role="group" aria-label="Felder entfernen">
          <span className="label-l">Felder im Formular:</span>
          {current.fields.map((f) => (
            <button key={f.name} type="button" className="chip filter field-remove" onClick={() => remove(f.name)}
              title={`Feld „${f.label}“ (${f.name}) entfernen`} aria-label={`Feld ${f.label} entfernen`}>
              {f.label}<span className="mono muted"> {f.name}</span><Icon name="close" size={16} />
            </button>
          ))}
          {undo.length > 0 ? (
            <button type="button" className="btn text small" onClick={() => { onChange(undo[undo.length - 1]!); setUndo((u) => u.slice(0, -1)); }}>
              <Icon name="undo" size={16} />Rückgängig
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/* =============================================================== Formular-Vorschau */
/** Live-Vorschau der Formulardefinition (nur Ansicht; maßgeblich bleibt die serverseitige Prüfung beim Speichern). */
function SchemaPreview({ text }: { text: string }) {
  const [values, setValues] = useState<FormValues>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const parsed = useMemo<{ schema?: FormSchema; error?: string }>(() => {
    try {
      const s = JSON.parse(text) as FormSchema;
      if (!s || !Array.isArray(s.fields)) return { error: 'Es fehlt die Liste "fields".' };
      const bad = s.fields.find((f) => !f || typeof f.name !== 'string' || typeof f.label !== 'string' || typeof f.type !== 'string');
      if (bad) return { error: 'Jedes Feld braucht name, label und type.' };
      return { schema: s };
    } catch (e) {
      return { error: `Kein gültiges JSON: ${e instanceof Error ? e.message : String(e)}` };
    }
  }, [text]);
  return (
    <section className="schema-preview card outlined stack" aria-label="Vorschau des Formulars">
      <div className="row between">
        <span className="title-s">Vorschau</span>
        {parsed.schema ? (
          <span className="row">
            <button type="button" className="btn text small" onClick={() => parsed.schema && setErrors(validateAll(parsed.schema, values))}>Prüfen</button>
            <button type="button" className="btn text small" onClick={() => { setValues({}); setErrors({}); }}>Zurücksetzen</button>
          </span>
        ) : null}
      </div>
      {parsed.error ? <div className="banner tone-error"><Icon name="warning" />{parsed.error}</div> : null}
      {parsed.schema ? (
        <>
          {parsed.schema.requireOneOf ? <div className="banner tone-neutral"><Icon name="info" />{parsed.schema.requireOneOfHint ?? 'Bitte mindestens eine Position angeben.'}</div> : null}
          {errors['__oneOf'] ? <div className="banner tone-error"><Icon name="warning" />{errors['__oneOf']}</div> : null}
          <DynamicForm schema={parsed.schema} values={values} errors={errors}
            onChange={(n, v) => { setValues((cur) => ({ ...cur, [n]: v })); setErrors((cur) => { const c = { ...cur }; delete c[n]; return c; }); }} />
        </>
      ) : null}
    </section>
  );
}

/* =============================================================== Benutzer & Rollen */
interface RolesInfo {
  expectedRoles: { role: string; keycloakGroup: string; description: string }[];
  counts: Record<string, number>;
  warnings: string[];
}
type PortalRole = 'user' | 'first-level' | 'admin';
interface KcUserRow {
  id: string; username: string; name: string; email: string | null; emailVerified: boolean;
  enabled: boolean; createdAt: string | null; role: PortalRole;
  /** Zwei-Faktor eingerichtet? null = nicht geprüft (Mitarbeitende) */
  otp: boolean | null;
  /** Einrichtung des zweiten Faktors beim nächsten Login angefordert */
  otpPending?: boolean;
  lifecycle?: {
    lockedAt: string | null; lockedBy: 'inactivity' | 'admin' | null; lockedByName: string | null; lockReason: string | null;
    lockDueAt: string | null; deleteDueAt: string | null; exempt: boolean;
  } | null;
  /** wegen Inaktivität vom täglichen Job gesperrt (sonst null) */
  lockedInactiveAt?: string | null;
  /** eigene Dienststelle der Person */
  homeSite?: string | null;
  /** Dienststellen eines UHD- oder Admin-Kontos */
  sites?: string[];
  /** letzte Anmeldung/Aktivität im Portal; null = noch nie angemeldet */
  lastLoginAt?: string | null;
}
interface MissingOtp { id: string; username: string; name: string; role: PortalRole; enabled: boolean; setupPending: boolean }
const ROLE_OPTIONS: { value: PortalRole; label: string; icon: string }[] = [
  { value: 'user', label: 'Mitarbeitende', icon: 'person' },
  { value: 'first-level', label: 'UHD', icon: 'support' },
  { value: 'admin', label: 'Admin', icon: 'admin' },
];
const ROLE_TONE: Record<PortalRole, string> = { user: 'tone-neutral', 'first-level': 'tone-tertiary', admin: 'tone-primary' };

/** Auskunft nach Art. 15 DSGVO: alle Daten zur Person als Datei herunterladen. */
interface DocItem { id: string; file: string; title: string; subtitle: string | null; version: string | null; date: string | null;
  classification: string | null; audience: string | null; available: boolean; size: number | null }

/** Handbücher und Konzepte in der Fassung, die mit diesem Portal-Stand installiert ist. */
function DocumentsAdmin() {
  const { data, error, loading } = useApi(() => api.get<{ items: DocItem[] }>('/api/admin/documents'), []);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const act = async (d: DocItem, mode: 'read' | 'download') => {
    setBusy(`${d.id}:${mode}`); setErr(null);
    try {
      if (mode === 'read') await api.openInTab(`/api/admin/documents/${d.id}`);
      else await api.download(`/api/admin/documents/${d.id}`, { download: '1' }, d.file);
    } catch (e) { setErr(e); } finally { setBusy(null); }
  };
  return (
    <section className="card stack">
      <div>
        <p className="body-m muted">Handbücher und Konzepte als PDF – immer in der Fassung, die mit diesem Portal-Stand installiert wurde.
          Nach einem Update stehen hier automatisch die neuen Versionen.</p>
      </div>
      <ErrorBanner error={error ?? err} />
      {loading && !data ? <ListSkeleton rows={6} /> : (
        <ul className="doc-list">
          {(data?.items ?? []).map((d) => (
            <li key={d.id} className="doc-item">
              <span className="doc-icon" aria-hidden="true"><Icon name="certificate" size={24} /></span>
              <div className="doc-text">
                <span className="title-s">{d.title}</span>
                {d.subtitle ? <span className="body-s muted">{d.subtitle}</span> : null}
                <span className="doc-meta body-s">
                  {d.version ? <span className="chip">Version {d.version}</span> : null}
                  {d.date ? <span>{d.date}</span> : null}
                  {d.classification ? <span>· {d.classification}</span> : null}
                  {d.size ? <span>· {(d.size / 1024 / 1024).toFixed(1).replace('.', ',')} MB</span> : null}
                </span>
                {d.audience ? <span className="body-s muted">Für: {d.audience}</span> : null}
              </div>
              <div className="doc-actions">
                {d.available ? <>
                  <button className="btn tonal small" disabled={busy !== null} onClick={() => void act(d, 'read')}>
                    <Icon name="external" size={16} />{busy === `${d.id}:read` ? 'Öffne …' : 'Lesen'}
                  </button>
                  <button className="btn outlined small" disabled={busy !== null} onClick={() => void act(d, 'download')}>
                    <Icon name="download" size={16} />{busy === `${d.id}:download` ? 'Lade …' : 'Herunterladen'}
                  </button>
                </> : <span className="chip tone-warning">nicht im Image enthalten</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const OUTCOME_LABEL: Record<string, string> = { success: 'erfolgreich', denied: 'verweigert', failure: 'fehlgeschlagen' };

function DataExportDialog({ user, onClose }: { user: KcUserRow; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [format, setFormat] = useState<'html' | 'json'>('html');
  const [internal, setInternal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState(false);
  const run = async () => {
    setBusy(true); setError(null);
    try {
      await api.downloadPost(`/api/admin/users/${user.id}/data-export`, { reason, format, includeInternal: internal },
        `dsgvo-auskunft-${user.username}.${format}`);
      setDone(true);
    } catch (e) { setError(e); } finally { setBusy(false); }
  };
  return (
    <Dialog open title="DSGVO-Auskunft exportieren" onClose={onClose}
      actions={<>
        <button className="btn text" onClick={onClose}>{done ? 'Schließen' : 'Abbrechen'}</button>
        <button className="btn filled" disabled={busy || reason.trim().length < 3} onClick={() => void run()}>
          <Icon name="download" size={18} />{busy ? 'Erstelle …' : done ? 'Erneut herunterladen' : 'Datei herunterladen'}
        </button>
      </>}>
      <div className="stack">
        <ErrorBanner error={error} />
        {done ? <div className="banner tone-success" role="status"><Icon name="check" />Die Datei wurde erstellt. Der Export steht im Audit-Log.</div> : null}
        <p className="body-m">Alle im Portal gespeicherten Daten zu <strong>{user.name}</strong> (<span className="mono">{user.username}</span>): Konto, Profil,
          eigene Tickets mit Formularangaben, Nachrichten und Verlauf, Freigaben, Benachrichtigungen, Feedback und Protokolleinträge.
          Passwörter und Zwei-Faktor-Schlüssel sind nicht enthalten.</p>
        <div className="field">
          <label htmlFor="x-reason">Vorgang / Aktenzeichen (Pflicht, wird im Audit-Log gespeichert)</label>
          <input id="x-reason" className="input" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)}
            placeholder="z. B. DS-2026-014, Identität per Rückruf geprüft" />
        </div>
        <fieldset className="field">
          <legend>Format</legend>
          <label className="row"><input type="radio" name="x-format" checked={format === 'html'} onChange={() => setFormat('html')} />
            Lesbare Übersicht (HTML, zum Lesen und Drucken als PDF)</label>
          <label className="row"><input type="radio" name="x-format" checked={format === 'json'} onChange={() => setFormat('json')} />
            Maschinenlesbar (JSON)</label>
        </fieldset>
        <label className="row"><input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} />
          Interne Notizen des IT-Supports einbeziehen</label>
        <p className="body-s muted">Interne Notizen können Angaben über andere Personen enthalten. Vor der Herausgabe prüfen (Art. 15 Abs. 4 DSGVO) und
          die Datei nur auf sicherem Weg übergeben – persönlich, über ein geschütztes Laufwerk oder verschlüsselt. Die Auskunft ist innerhalb eines Monats zu erteilen.</p>
      </div>
    </Dialog>
  );
}

function UsersAdmin() {
  const { me } = useAuth();
  const status = useApi(() => api.get<{ enabled: boolean }>('/api/admin/users/status'), []);
  const info = useApi(() => api.get<RolesInfo>('/api/admin/roles'), []);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<UserFilter>(NO_FILTER);
  const [applied, setApplied] = useState('');
  const [page, setPage] = useState(1);
  const enabled = status.data?.enabled === true;
  const list = useApi(
    () => (enabled ? api.get<Paged<KcUserRow> & { counts: Record<string, number>; missingOtp?: MissingOtp[]; inactivity?: { lockAfterDays: number; deleteAfterDays: number } }>('/api/admin/users', { q: applied, page, pageSize: 20, role: filter.role, status: filter.status }) : Promise.resolve(null)),
    [applied, page, enabled, filter],
  );
  const [pending, setPending] = useState<{ user: KcUserRow; role?: PortalRole; enable?: boolean } | null>(null);
  const [reason, setReason] = useState('');
  // Dienststellen beim Wechsel zu UHD oder Admin: ohne Zuordnung hätte das Konto keinen Zugriff
  const sites = useApi(() => api.get<{ items: (SiteRef & { sees_all: boolean })[] }>('/api/admin/sites'), []);
  const [siteIds, setSiteIds] = useState<string[]>([]);
  const [access, setAccess] = useState<KcUserRow | null>(null);
  const [del, setDel] = useState<KcUserRow | null>(null);
  const [exp, setExp] = useState<KcUserRow | null>(null);
  const s = useSaver();

  useEffect(() => {
    const t = window.setTimeout(() => { setPage(1); setApplied(q.trim()); }, 350);
    return () => window.clearTimeout(t);
  }, [q]);

  const confirm = () => {
    if (!pending) return;
    const p = pending;
    void s.save(
      () => (p.role
        ? api.put(`/api/admin/users/${p.user.id}/role`, { role: p.role, reason, ...(p.role !== 'user' ? { siteIds } : {}) })
        : api.put(`/api/admin/users/${p.user.id}/enabled`, { enabled: !!p.enable, reason })),
      p.role ? `Rolle von ${p.user.name} geändert` : p.enable ? `${p.user.name} entsperrt` : `${p.user.name} gesperrt`,
      () => { setPending(null); setReason(''); list.reload(); info.reload(); },
    );
  };

  return (
    <div className="stack">
      {info.data?.warnings.map((w) => <div key={w} className="banner tone-warning" role="status"><Icon name="warning" />{w}</div>)}
      <div className="grid cols-3">
        {ROLE_OPTIONS.map((r) => (
          <div key={r.value} className="card stack">
            <span className="row between">
              <span className="title-l row"><span className={`avatar ${ROLE_TONE[r.value]}`}><Icon name={r.icon} size={20} /></span>{ROLE_LABEL[r.value]}</span>
              {r.value !== 'user' && list.data ? <span className="chip tone-primary">{list.data.counts[r.value] ?? 0}</span> : null}
            </span>
            <span className="mono body-s">Keycloak-Gruppe: {info.data?.expectedRoles.find((e) => e.role === r.value)?.keycloakGroup}</span>
            <span className="body-m muted">{info.data?.expectedRoles.find((e) => e.role === r.value)?.description}</span>
          </div>
        ))}
      </div>

      {status.data && !enabled ? (
        <div className="banner tone-neutral" role="status"><Icon name="info" />
          Die Benutzerverwaltung ist nicht aktiv. Hinterlegen Sie das Secret des Clients portal-admin-api in <span className="mono">secrets/keycloak_admin_api_secret</span> (siehe Betriebskonzept), dann können Rollen hier vergeben werden.
        </div>
      ) : null}

      {enabled ? (
        <>
          <div className="toolbar">
            <div className="search">
              <Icon name="search" />
              <label htmlFor="u-search" className="sr-only">Benutzer suchen</label>
              <input id="u-search" className="input" type="search" placeholder="Name, Benutzername oder E-Mail" value={q} maxLength={100} onChange={(e) => setQ(e.target.value)} />
            </div>
            <UserFilters idPrefix="u-search" value={filter} onChange={(f) => { setPage(1); setFilter(f); }} />
            <button className="icon-btn" aria-label="Aktualisieren" onClick={list.reload}><Icon name="refresh" /></button>
          </div>
          <ErrorBanner error={list.error ?? s.error} />
          {list.data?.inactivity && list.data.inactivity.lockAfterDays > 0 ? (
            <p className="body-s muted"><Icon name="schedule" size={16} />{' '}
              Konten ohne Anmeldung werden nach {list.data.inactivity.lockAfterDays} Tagen gesperrt
              {list.data.inactivity.deleteAfterDays > 0 ? ` und nach ${list.data.inactivity.deleteAfterDays} Tagen gelöscht` : ''}
              {' '}(Admins ausgenommen; Entsperren startet die Frist neu, Tickets bleiben erhalten).
            </p>
          ) : null}
          {list.data?.missingOtp && list.data.missingOtp.length > 0 ? (
            <div className="banner tone-error" role="alert"><Icon name="warning" />
              <div className="stack gap-xs">
                <strong>
                  {list.data.missingOtp.length === 1
                    ? '1 Konto mit UHD-/Admin-Rechten hat keine Zwei-Faktor-Authentisierung eingerichtet'
                    : `${list.data.missingOtp.length} Konten mit UHD-/Admin-Rechten haben keine Zwei-Faktor-Authentisierung eingerichtet`}
                </strong>
                <ul className="otp-missing">
                  {list.data.missingOtp.map((m) => (
                    <li key={m.id}>
                      {m.name} (<span className="mono">{m.username}</span>) · {ROLE_LABEL[m.role]}
                      {!m.enabled ? ' · gesperrt' : m.setupPending ? ' · Einrichtung beim nächsten Login angefordert' : ' · Einrichtung nicht angefordert'}
                      {m.enabled && !m.setupPending ? (
                        <button className="btn small tonal otp-req" disabled={s.busy}
                          onClick={() => void s.save(
                            () => api.post(`/api/admin/users/${m.id}/require-otp`, { reason: 'Zwei-Faktor-Pflicht UHD/Admin' }),
                            `2FA für ${m.name} angefordert – die Person wurde abgemeldet`,
                            () => { list.reload(); },
                          )}>
                          <Icon name="key" size={16} />2FA anfordern
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
                <span className="body-s">Zwei-Faktor ist für UHD und Administration Pflicht (KeePass am Dienstrechner oder Aegis am Diensthandy). Mit „2FA anfordern“ wird die Person abgemeldet und muss den zweiten Faktor bei der nächsten Anmeldung einrichten.</span>
              </div>
            </div>
          ) : null}
          {list.loading ? <ListSkeleton /> : list.data && list.data.items.length > 0 ? (
            <>
              <div className="table-wrap"><table className="data">
                <thead><tr><th>Person</th><th>Letzte Anmeldung</th><th>Status</th><th>Rolle im Portal</th><th><span className="sr-only">Aktionen</span></th></tr></thead>
                <tbody>{list.data.items.map((u) => (
                  <tr key={u.id}>
                    <td><strong>{u.name}</strong>{u.id === me.sub ? <span className="chip tone-secondary chip-inline">Sie</span> : null}<br />
                      <span className="body-s muted"><span className="mono">{u.username}</span> · {u.email ?? '–'}{u.createdAt && Date.now() - new Date(u.createdAt).getTime() < 7 * 86_400_000 ? ' · neu registriert' : ''}</span></td>
                    <td>{u.lastLoginAt
                      ? <span title={fmtDateTime(u.lastLoginAt)}>{fmtDateTime(u.lastLoginAt)}<br /><span className="body-s muted">{fmtRelative(u.lastLoginAt)}</span></span>
                      : <span className="muted">noch nie</span>}</td>
                    <td>
                      <span className="row otp-chips">
                        {u.enabled ? <span className="chip tone-success">aktiv</span>
                          : u.lockedInactiveAt ? <span className="chip tone-warning" title={`Am ${new Date(u.lockedInactiveAt).toLocaleDateString('de-DE')} wegen Inaktivität gesperrt${list.data?.inactivity?.deleteAfterDays ? ' – wird ohne Entsperren automatisch gelöscht' : ''}`}>inaktiv gesperrt</span>
                          : <span className="chip tone-error">gesperrt</span>}
                        {u.otp === true ? <span className="chip tone-neutral" title="Zwei-Faktor eingerichtet">2FA aktiv</span>
                          : u.otpPending ? <span className="chip tone-secondary" title="Einrichtung beim nächsten Login angefordert">2FA angefordert</span>
                          : u.otp === false && u.role !== 'user' ? <span className="chip tone-error" title="UHD/Admin ohne zweiten Faktor"><Icon name="warning" size={16} />2FA fehlt</span>
                          : u.otp === false ? <span className="chip tone-neutral" title="Kein zweiter Faktor eingerichtet">ohne 2FA</span> : null}
                      </span>
                      <LifecycleNote u={u} />
                    </td>
                    <td>
                      <div className="segmented segmented-sm" role="group" aria-label={`Rolle für ${u.name}`}>
                        {ROLE_OPTIONS.map((r) => (
                          <button key={r.value} type="button" aria-pressed={u.role === r.value} disabled={s.busy}
                            onClick={() => { if (u.role !== r.value) { setReason(''); const l = sites.data?.items ?? []; setSiteIds(l.length === 1 ? [l[0]!.id] : l.filter((x) => u.sites?.includes(x.name)).map((x) => x.id)); setPending({ user: u, role: r.value }); } }}>
                            {u.role === r.value ? <Icon name="check" size={16} /> : null}{r.label}
                          </button>
                        ))}
                      </div>
                      {u.role !== 'user' ? <div className="body-s muted">{u.sites?.length ? u.sites.join(', ') : 'keine Dienststelle'} · <Link to="/admin/standorte">ändern</Link></div> : null}
                    </td>
                    <td>
                      <div className="row-actions">
                        <button className="icon-btn" disabled={s.busy || u.id === me.sub} onClick={() => setAccess(u)}
                          aria-label={`Passwort und Zwei-Faktor für ${u.name}`}
                          title={u.id === me.sub ? 'Eigenes Passwort über Ihr Konto ändern' : 'Passwort & 2FA'}>
                          <Icon name="key" size={20} />
                        </button>
                        {u.otp === false && !u.otpPending && u.role !== 'user' ? (
                          <button className="icon-btn danger-text" disabled={s.busy || !u.enabled} aria-label={`Zwei-Faktor für ${u.name} erzwingen`}
                            title="2FA erzwingen: Person wird abgemeldet und muss beim nächsten Login eine Zwei-Faktor-App einrichten"
                            onClick={() => void s.save(
                              () => api.post(`/api/admin/users/${u.id}/require-otp`, { reason: 'Zwei-Faktor durch Administration erzwungen' }),
                              `2FA für ${u.name} angefordert – Einrichtung beim nächsten Login`,
                              () => { list.reload(); info.reload(); },
                            )}>
                            <Icon name="verified" size={20} />
                          </button>
                        ) : null}
                        <button className="icon-btn" disabled={s.busy || u.id === me.sub}
                          aria-label={`${u.name} ${u.enabled ? 'sperren' : 'entsperren'}`} title={u.enabled ? 'Sperren' : 'Entsperren'}
                          onClick={() => { setReason(''); setPending({ user: u, enable: !u.enabled }); }}>
                          <Icon name={u.enabled ? 'lock' : 'check'} size={20} />
                        </button>
                        <button className="icon-btn" disabled={s.busy} aria-label={`DSGVO-Auskunft für ${u.name} exportieren`}
                          title="DSGVO-Auskunft: alle Daten zur Person als Datei" onClick={() => setExp(u)}>
                          <Icon name="download" size={20} />
                        </button>
                        <button className="icon-btn danger-text" disabled={s.busy || u.id === me.sub} aria-label={`${u.name} löschen`}
                          title={u.id === me.sub ? 'Eigenes Konto kann nicht gelöscht werden' : 'Konto löschen'}
                          onClick={() => setDel(u)}>
                          <Icon name="delete" size={20} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}</tbody>
              </table></div>
              <Pagination page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={setPage} />
            </>
          ) : <EmptyState icon="group" title="Keine Benutzer gefunden" />}
        </>
      ) : null}

      {access ? <AccessDialog user={access} onClose={() => setAccess(null)} /> : null}
      {exp ? <DataExportDialog user={exp} onClose={() => setExp(null)} /> : null}

      {del ? <DeleteAccountDialog user={del} onClose={() => setDel(null)} onDeleted={() => { setDel(null); list.reload(); info.reload(); }} /> : null}

      <Dialog open={!!pending} title={pending?.role ? 'Rolle ändern' : pending?.enable ? 'Konto entsperren' : 'Konto sperren'} onClose={() => setPending(null)}
        actions={<>
          <button className="btn text" onClick={() => setPending(null)}>Abbrechen</button>
          <button className={`btn ${pending?.enable === false || pending?.role === 'user' ? 'danger' : 'filled'}`} disabled={s.busy || (pending?.role === 'admin' && !siteIds.length)} onClick={confirm}>Bestätigen</button>
        </>}>
        {pending ? (
          <>
            <ErrorBanner error={s.error} />
            <p>
              {pending.role
                ? <><strong>{pending.user.name}</strong>: {ROLE_LABEL[pending.user.role]} → <strong>{ROLE_LABEL[pending.role]}</strong></>
                : <><strong>{pending.user.name}</strong> wird {pending.enable ? 'entsperrt' : 'gesperrt'}.</>}
            </p>
            {(pending.role && ROLE_OPTIONS.findIndex((r) => r.value === pending.role) < ROLE_OPTIONS.findIndex((r) => r.value === pending.user.role)) || pending.enable === false
              ? <p className="body-m muted">Bestehende Sitzungen der Person werden sofort beendet.</p>
              : pending.role === 'admin' || pending.role === 'first-level'
                ? <p className="body-m muted">Hat die Person noch keinen zweiten Faktor eingerichtet, wird sie sofort abgemeldet und muss ihn bei der nächsten Anmeldung einrichten (KeePass am Dienstrechner oder Aegis am Diensthandy). Sonst wird die neue Rolle bei der nächsten Anmeldung bzw. spätestens nach 5 Minuten wirksam.</p>
                : <p className="body-m muted">Die neue Rolle wird bei der nächsten Anmeldung bzw. spätestens nach 5 Minuten wirksam.</p>}
            {pending.role === 'first-level' || pending.role === 'admin' ? (
              <fieldset className="stack gap-xs plain-fieldset">
                <legend className="label-l">{pending.role === 'admin' ? 'Admin für welche Dienststelle?' : 'UHD an welcher Dienststelle?'}</legend>
                {(sites.data?.items ?? []).map((x) => (
                  <label key={x.id} className="checkbox"><input type="checkbox" checked={siteIds.includes(x.id)}
                    onChange={(e) => setSiteIds((c) => (e.target.checked ? [...c, x.id] : c.filter((y) => y !== x.id)))} />{x.name}{x.sees_all ? <span className="body-s muted"> (sieht alle Dienststellen)</span> : null}</label>
                ))}
                {sites.data && !siteIds.length ? <span className="body-s muted">{pending.role === 'admin' ? 'Bitte mindestens eine Dienststelle wählen.' : 'Ohne Dienststelle sieht die Person keine Tickets.'}</span> : null}
              </fieldset>
            ) : null}
            {pending.role === 'admin' ? <div className="banner tone-warning"><Icon name="warning" /><div>{sites.data?.items.some((x) => x.sees_all && siteIds.includes(x.id))
              ? 'Verwaltet das ganze Portal: alle Dienststellen, Audit-Log, Katalog, Workflow und Benutzerverwaltung.'
              : 'Verwaltet nur die gewählten Dienststellen: Tickets, Konten, Zeiten, Fristen, Hinweis, Lösungen, Vorlagen und Links.'} Zwei-Faktor-Authentisierung ist Pflicht.</div></div> : null}
            <div className="field">
              <label htmlFor="r-reason">Begründung / Ticketnummer (wird im Audit-Log gespeichert)</label>
              <input id="r-reason" className="input" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="z. B. SR-001234, Wechsel ins UHD-Team" />
            </div>
          </>
        ) : null}
      </Dialog>
    </div>
  );
}

/* =============================================================== Audit */
interface AuditRow {
  id: string; ts: string; request_id: string | null; actor_sub: string | null; actor_name: string | null; actor_roles: string[];
  action: string; entity_type: string; entity_id: string | null; outcome: string; client_ip: string | null; details: unknown;
}
/** JSON in einer Zeile mit Leerzeichen – bricht in der Tabelle nur um, wenn der Platz nicht reicht. */
const jsonLine = (v: unknown) => (JSON.stringify(v, null, 1) ?? '').replace(/\n\s*/g, ' ');
function AuditAdmin() {
  const [f, setF] = useState({ action: '', actor: '', entity: '', outcome: '' });
  const [applied, setApplied] = useState(f);
  const [page, setPage] = useState(1);
  const list = useApi(() => api.get<Paged<AuditRow>>('/api/admin/audit', { ...applied, page, pageSize: 25 }), [applied, page]);
  const [verify, setVerify] = useState<{ checked: number; intact: boolean; firstBrokenId: number | null } | null>(null);
  const s = useSaver();
  return (
    <div className="stack">
      <form className="toolbar" onSubmit={(e) => { e.preventDefault(); setPage(1); setApplied(f); }}>
        <label className="sr-only" htmlFor="a-act">Aktion</label>
        <input id="a-act" className="input" placeholder="Aktion (z. B. ticket.status)" value={f.action} maxLength={64} onChange={(e) => setF({ ...f, action: e.target.value.replace(/[^a-z_.]/g, '') })} />
        <label className="sr-only" htmlFor="a-actor">Akteur</label>
        <input id="a-actor" className="input" placeholder="Person" value={f.actor} maxLength={100} onChange={(e) => setF({ ...f, actor: e.target.value })} />
        <label className="sr-only" htmlFor="a-ent">Objekt</label>
        <input id="a-ent" className="input" placeholder="Objekt-ID (z. B. SR-001000)" value={f.entity} maxLength={100} onChange={(e) => setF({ ...f, entity: e.target.value })} />
        <label className="sr-only" htmlFor="a-out">Ergebnis</label>
        <select id="a-out" className="select" value={f.outcome} onChange={(e) => setF({ ...f, outcome: e.target.value })}>
          <option value="">Alle Ergebnisse</option><option value="success">Erfolg</option><option value="denied">Verweigert</option><option value="failure">Fehler</option>
        </select>
        <button className="btn filled" type="submit"><Icon name="filter" /> Filtern</button>
        <button className="btn outlined" type="button" disabled={s.busy}
          onClick={() => void s.save(async () => setVerify(await api.get<{ checked: number; intact: boolean; firstBrokenId: number | null }>('/api/admin/audit/verify')), 'Integritätsprüfung abgeschlossen')}>
          <Icon name="verified" /> Integrität prüfen
        </button>
      </form>
      {verify ? (
        <div className={`banner ${verify.intact ? 'tone-success' : 'tone-error'}`} role="status">
          <Icon name={verify.intact ? 'verified' : 'warning'} />
          {verify.intact ? `Hash-Kette intakt – ${verify.checked} Einträge geprüft.` : `Manipulationsverdacht ab Eintrag #${verify.firstBrokenId}! Sicherheitsvorfall gemäß Notfallprozess melden.`}
        </div>
      ) : null}
      <ErrorBanner error={list.error ?? s.error} />
      {list.loading ? <ListSkeleton /> : (
        <>
          <div className="table-wrap"><table className="data">
            <thead><tr><th>Zeit</th><th>Akteur</th><th>Aktion</th><th>Objekt</th><th>Ergebnis</th><th>Details</th></tr></thead>
            <tbody>{list.data?.items.map((r) => (
              <tr key={r.id}>
                <td>{fmtDateTime(r.ts)}<br /><span className="body-s muted mono">{r.client_ip ?? ''}</span></td>
                <td>{r.actor_name ?? 'System'}<br /><span className="body-s muted">{r.actor_roles.join(', ')}</span></td>
                <td className="mono">{r.action}</td>
                <td>{r.entity_type}<br /><span className="mono">{r.entity_id}</span></td>
                <td><span className={`chip ${r.outcome === 'success' ? 'tone-success' : r.outcome === 'denied' ? 'tone-warning' : 'tone-error'}`}>{OUTCOME_LABEL[r.outcome] ?? r.outcome}</span></td>
                <td><pre className="json">{jsonLine(r.details)}</pre></td>
              </tr>
            ))}</tbody>
          </table></div>
          {list.data ? <Pagination page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={setPage} /> : null}
        </>
      )}
    </div>
  );
}

/* =============================================================== Rahmen */
/** site: auch für die Administration einzelner Dienststellen */
interface Section { to: string; label: string; icon: string; desc: string; end?: boolean; site?: string }
const GROUPS: { title: string; items: Section[] }[] = [
  { title: 'Betrieb', items: [
    { to: '/admin', label: 'Übersicht', icon: 'dns', end: true, desc: 'Kennzahlen und Systemzustand auf einen Blick.' },
    { to: '/admin/zugang', label: 'Zugang & Wartung', icon: 'lock', desc: 'Portal für Mitarbeitende sperren oder eine Wartung planen.' },
    { to: '/admin/mitteilungen', label: 'Mitteilungen', icon: 'notifications', desc: 'Banner, Neuigkeiten und Datenschutzerklärung.', site: 'Hinweisbanner für die eigene Dienststelle.' },
    { to: '/admin/golive', label: 'Go-live', icon: 'check', desc: 'Checkliste vor dem Start für alle.' },
    { to: '/admin/pilot', label: 'Pilot & Feedback', icon: 'chat', desc: 'Pilotgruppe verwalten und Rückmeldungen auswerten.' },
    { to: '/admin/dokumente', label: 'Dokumente', icon: 'certificate', desc: 'Handbücher und Konzepte in der installierten Fassung.' },
  ] },
  { title: 'Service', items: [
    { to: '/admin/katalog', label: 'Katalog & Formulare', icon: 'category', desc: 'Kategorien, Anträge und ihre Formularfelder.' },
    { to: '/admin/workflow', label: 'Status & Workflow', icon: 'history', desc: 'Status und erlaubte Übergänge je Rolle.' },
    { to: '/admin/sla', label: 'SLA & Servicezeiten', icon: 'schedule', desc: 'Fristen je Priorität, Servicezeiten und Schließtage je Dienststelle.', site: 'Fristen je Priorität, Servicezeiten und Schließtage.' },
    { to: '/admin/loesungen', label: 'Lösungen & Vorlagen', icon: 'lightbulb', desc: 'Standardlösungen, Selbsthilfe und Antwortvorlagen.', site: 'Eigene Lösungen und Vorlagen; die gemeinsamen pflegt die Administration des Portals.' },
  ] },
  { title: 'Konten & Sicherheit', items: [
    { to: '/admin/rollen', label: 'Benutzer & Rollen', icon: 'group', desc: 'Konten, Rollen und Sperren.' },
    { to: '/admin/standorte', label: 'Dienststellen & UHD-Rechte', icon: 'building', desc: 'Dienststellen anlegen, Konten zuordnen und Rechte festlegen.' },
    { to: '/admin/zertifikat', label: 'Zertifikat', icon: 'lock', desc: 'TLS-Zertifikat des Portals prüfen und tauschen.' },
    { to: '/admin/sicherheit', label: 'Sicherheit', icon: 'verified', desc: 'Sicherheits-Audit von Portal und Server.' },
    { to: '/admin/audit', label: 'Audit-Log', icon: 'history', desc: 'Wer hat wann was geändert.' },
  ] },
];
const SITE_GROUPS = GROUPS.map((g) => ({ ...g, items: g.items.flatMap((x) => (x.site ? [{ ...x, desc: x.site }] : [])) })).filter((g) => g.items.length);

export default function Admin() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { hasRole } = useAuth();
  const portal = hasRole('admin');
  const groups = portal ? GROUPS : SITE_GROUPS;
  const sections = groups.flatMap((g) => g.items);
  const cur = [...sections].sort((a, b) => b.to.length - a.to.length).find((x) => (x.end ? pathname === x.to || pathname === `${x.to}/` : pathname.startsWith(x.to))) ?? sections[0]!;
  return (
    <div className="admin-layout">
      <nav className="admin-nav" aria-label="Admin-Bereiche">
        <h1 className="title-l admin-nav-title">Administration</h1>
        {groups.map((g) => (
          <div key={g.title} className="admin-nav-group">
            <span className="label-m muted">{g.title}</span>
            {g.items.map((t) => <NavLink key={t.to} to={t.to} end={t.end} className="admin-nav-item"><Icon name={t.icon} size={18} />{t.label}</NavLink>)}
          </div>
        ))}
      </nav>
      <div className="admin-main">
        <div className="admin-mobile-nav">
          <span className="title-l" aria-hidden="true">Administration</span>
          <label htmlFor="admin-section" className="label-m muted">Bereich</label>
          <select id="admin-section" className="select" value={cur.to} onChange={(e) => navigate(e.target.value)}>
            {groups.map((g) => <optgroup key={g.title} label={g.title}>{g.items.map((t) => <option key={t.to} value={t.to}>{t.label}</option>)}</optgroup>)}
          </select>
        </div>
        <header className="admin-head">
          <h2 className="headline-m">{cur.label}</h2>
          <p className="muted body-m">{cur.desc}</p>
        </header>
        {portal ? <Routes>
          <Route index element={<Overview />} />
          <Route path="zugang" element={<div className="admin-cols"><AccessLockAdmin /><MaintenanceAdmin /></div>} />
          <Route path="mitteilungen" element={<div className="admin-cols"><div className="stack"><AnnouncementAdmin /><ChangelogAdmin /></div><PrivacyAdmin /></div>} />
          <Route path="katalog" element={<CatalogAdmin />} />
          <Route path="workflow" element={<WorkflowAdmin />} />
          <Route path="sla" element={<SiteTabs label="Dienststelle">{(site) => <SlaAdmin key={site.id} site={site} />}</SiteTabs>} />
          <Route path="golive" element={<GoLiveAdmin />} />
          <Route path="dokumente" element={<DocumentsAdmin />} />
          <Route path="pilot" element={<div className="admin-cols wide-first"><PilotAdmin /><PortalFeedbackAdmin /></div>} />
          <Route path="loesungen" element={<div className="stack"><SolutionsAdmin /><ReplyTemplatesAdmin /></div>} />
          <Route path="rollen" element={<UsersAdmin />} />
          <Route path="standorte" element={<SitesAdmin />} />
          <Route path="links" element={<Navigate to="/admin/standorte" replace />} />
          <Route path="zertifikat" element={<CertificateAdmin />} />
          <Route path="sicherheit" element={<SecurityAdmin />} />
          <Route path="audit" element={<AuditAdmin />} />
        </Routes> : <Routes>
          <Route path="mitteilungen" element={<AnnouncementAdmin />} />
          <Route path="sla" element={<SiteTabs label="Dienststelle">{(site) => <SlaAdmin key={site.id} site={site} />}</SiteTabs>} />
          <Route path="loesungen" element={<div className="stack"><SolutionsAdmin /><ReplyTemplatesAdmin /></div>} />
          <Route path="*" element={<Navigate to="/admin/mitteilungen" replace />} />
        </Routes>}
      </div>
    </div>
  );
}

/** Sperre (wann, warum, durch wen) und geplante automatische Sperre/Löschung eines Kontos. */
function LifecycleNote({ u }: { u: KcUserRow }) {
  const l = u.lifecycle;
  if (!l) return null;
  const soon = (iso: string | null) => !!iso && new Date(iso).getTime() - Date.now() < 14 * 86_400_000;
  if (!u.enabled) {
    return (
      <div className="body-s lifecycle-note">
        <div>Gesperrt{l.lockedAt ? ` am ${fmtDateTime(l.lockedAt)}` : ''}{l.lockedBy === 'inactivity' ? ' (automatisch)' : l.lockedByName ? ` durch ${l.lockedByName}` : ''}</div>
        {l.lockReason ? <div className="muted">Grund: {l.lockReason}</div> : l.lockedBy === 'admin' ? <div className="muted">Grund: nicht erfasst</div> : null}
        {l.deleteDueAt
          ? <div className={soon(l.deleteDueAt) ? 'text-error' : 'muted'}>Löschung am {fmtDate(l.deleteDueAt)}</div>
          : l.lockedBy === 'admin' ? <div className="muted">keine automatische Löschung</div> : null}
      </div>
    );
  }
  if (l.exempt) return u.role === 'admin' ? <div className="body-s muted lifecycle-note">keine automatische Sperre (Admin)</div> : null;
  return l.lockDueAt
    ? <div className={`body-s lifecycle-note ${soon(l.lockDueAt) ? 'text-warning' : 'muted'}`}>Sperre bei Inaktivität ab {fmtDate(l.lockDueAt)}</div>
    : null;
}
