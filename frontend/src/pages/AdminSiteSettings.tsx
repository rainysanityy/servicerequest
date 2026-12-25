/** Einstellungen einer Dienststelle: Hinweisbanner, Servicezeiten, SLA-Fristen, Lösungen und Vorlagen. */
import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../api/client';
import type { Priority, SiteRef, Solution } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { getRuntimeConfig } from '../auth/keycloak';
import { AnnouncementView, LEVEL_LABEL, type Announcement } from '../components/Announcement';
import { Icon } from '../components/Icon';
import { Dialog, EmptyState, ErrorBanner, ListSkeleton, useApi, useSaver } from '../components/ui';
import { PRIORITY_LABEL } from '../util/format';
import { PLACEHOLDER_HELP } from '../util/placeholders';

/* =============================================================== Hilfen */
/** Erklärtext eingeklappt – die Seite bleibt ruhig, Details bei Bedarf. */
export function Help({ children }: { children: ReactNode }) {
  return <details className="help"><summary><Icon name="info" size={16} /> Mehr dazu</summary><div className="body-s">{children}</div></details>;
}

type BannerLevel = Announcement['level'];
export function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
/** Dienststellen, die das Konto verwaltet: die Administration des Portals alle, sonst die eigenen. */
export function useManagedSites() {
  const { me, hasRole } = useAuth();
  const all = hasRole('admin');
  const list = useApi(() => (all ? api.get<{ items: SiteRef[] }>('/api/admin/sites') : Promise.resolve({ items: me.sites })), [all, me.sites]);
  return { all, sites: list.data?.items ?? [], error: list.error, nameOf: (id: string | null) => (id ? list.data?.items.find((x) => x.id === id)?.name ?? 'andere Dienststelle' : 'alle Dienststellen') };
}

/** Auswahl der Dienststelle über einer Admin-Seite; bei nur einer genügt ihr Name. */
export function SiteTabs({ label, children }: { label: string; children: (site: SiteRef) => ReactNode }) {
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

/** Mit site nur der Hinweis dieser Dienststelle, sonst mit Auswahl. */
export function AnnouncementAdmin({ site }: { site?: SiteRef }) {
  const { me } = useAuth();
  const { all, sites } = useManagedSites();
  const [picked, setPicked] = useState<string | null>(null);
  // Portal-Administration: zuerst der Hinweis für alle; sonst nur die eigenen Dienststellen
  const siteId = site?.id ?? picked ?? (all ? '' : sites[0]?.id ?? '');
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
      <p className="body-m muted">Banner über jeder Seite, z. B. bei einer Störung.{me.multiSite ? ' Ein Hinweis einer Dienststelle erscheint nur bei deren Mitarbeitenden, zusätzlich zum Hinweis für alle.' : ''}</p>
      {sites.length > 1 && !site ? (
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
      {text.trim() ? <AnnouncementView a={{ text: text.trim(), level, until: untilIso, ...(siteId ? { site: site?.name ?? sites.find((x) => x.id === siteId)?.name ?? '' } : {}) }} /> : null}
      <div className="row between wrap">
        <button className="btn text" disabled={s.busy || !cur.data?.announcement} onClick={() => void save(true)}><Icon name="delete" size={18} /> Entfernen</button>
        <button className="btn filled" disabled={s.busy || !text.trim() || pastUntil} onClick={() => void save()}><Icon name="send" size={18} /> Veröffentlichen</button>
      </div>
    </section>
  );
}

/* =============================================================== SLA */
interface Sla { priority: Priority; name: string; response_minutes: number; resolution_minutes: number; business_hours_only: boolean }
export function SlaAdmin({ site }: { site: SiteRef }) {
  const { me } = useAuth();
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
      <p className="body-m muted">Fristen je Priorität in Minuten{me.multiSite ? ` für Tickets an ${site.name}` : ''}.</p>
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
  const { me } = useAuth();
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
      <p className="body-m muted">Wann der Service Desk{me.multiSite ? ` ${site.name}` : ''} erreichbar ist – je Tag ein oder mehrere Zeitfenster.</p>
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
            <span className="supporting">Steht auf der Startseite{me.multiSite ? ' der Mitarbeitenden dieser Dienststelle' : ''}. Leer: die Nummer aus der Installation.</span>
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
/** Einträge, die an einer Dienststelle gelten: zuerst die eigenen, dann die gemeinsamen. */
const appliesTo = <T extends { site_id: string | null }>(items: T[], site?: SiteRef): T[] =>
  (site ? [...items.filter((x) => x.site_id === site.id), ...items.filter((x) => !x.site_id)] : items);
/** Einträge für alle Dienststellen ändert nur die Administration des Portals. */
const canManage = (m: { all: boolean; sites: SiteRef[] }, siteId: string | null) => m.all || m.sites.some((x) => x.id === siteId);

export function SolutionsAdmin({ site }: { site?: SiteRef }) {
  const sol = useApi(() => api.get<Solution[]>('/api/admin/solutions'), []);
  // /api/admin/categories ist der Administration des Portals vorbehalten
  const cats = useApi(() => api.get<{ categories: { id: string; name: string }[] }>('/api/catalog'), []);
  const m = useManagedSites();
  const [edit, setEdit] = useState<(Solution & { active: boolean; self_service: boolean; keywords: string }) | null>(null);
  const [filter, setFilter] = useState<'all' | 'self' | 'support'>('all');
  const s = useSaver();
  const shown = appliesTo(sol.data ?? [], site).filter((x) => filter === 'all' || (filter === 'self') === !!x.self_service);
  return (
    <div className="stack">
      <div className="row between wrap">
        <h2 className="headline-s">Standardlösungen &amp; Selbsthilfe</h2>
        <div className="row wrap">
          <select className="select" aria-label="Filter" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
            <option value="all">Alle</option><option value="self">Selbsthilfe-Artikel</option><option value="support">Nur Support-Textbausteine</option>
          </select>
          <button className="btn filled" onClick={() => setEdit({ id: '', category_id: null, site_id: site?.id ?? (m.all ? null : m.sites[0]?.id ?? null), title: '', body: '', active: true, self_service: false, keywords: '' })}><Icon name="add" /> Neu</button>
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
              {m.sites.length > 1 || !m.all || (x.site_id && x.site_id !== m.sites[0]?.id) ? <span className="chip tone-neutral"><Icon name="building" size={14} />{m.nameOf(x.site_id)}</span> : null}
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
export function ReplyTemplatesAdmin({ site }: { site?: SiteRef }) {
  const list = useApi(() => api.get<{ items: AdminTemplate[] }>('/api/admin/reply-templates'), []);
  const [edit, setEdit] = useState<(Omit<AdminTemplate, 'id'> & { id?: string }) | null>(null);
  const [del, setDel] = useState<AdminTemplate | null>(null);
  const m = useManagedSites();
  const s = useSaver();
  const shown = appliesTo(list.data?.items ?? [], site);
  return (
    <div className="stack">
      <div className="row between wrap">
        <h2 className="headline-s">Antwortvorlagen</h2>
        <button className="btn filled" onClick={() => { s.setError(null); setEdit({ site_id: site?.id ?? (m.all ? null : m.sites[0]?.id ?? null), title: '', body: 'Hallo {Name},\n\n\n\nViele Grüße\n{Bearbeiter}', active: true, sort_order: 0 }); }}><Icon name="add" /> Neu</button>
      </div>
      <p className="body-m muted">Fertige Antworten, die der Support im Ticket über „Vorlage einfügen“ übernimmt.</p>
      <Help>Platzhalter: {PLACEHOLDER_HELP}. Standardlösungen unterstützen dieselben Platzhalter.</Help>
      <ErrorBanner error={list.error} />
      {list.loading ? <ListSkeleton /> : shown.length ? (
        <div className="grid cols-2">{shown.map((x) => (
          <div key={x.id} className="card stack">
            <span className="row between"><span className="title-m">{x.title}</span>
              {canManage(m, x.site_id) ? <span className="row nowrap">
                <button className="icon-btn" aria-label={`${x.title} bearbeiten`} onClick={() => { s.setError(null); setEdit(x); }}><Icon name="edit" /></button>
                <button className="icon-btn danger-text" aria-label={`${x.title} löschen`} onClick={() => setDel(x)}><Icon name="delete" /></button>
              </span> : null}</span>
            <span className="row wrap">
              {m.sites.length > 1 || !m.all || (x.site_id && x.site_id !== m.sites[0]?.id) ? <span className="chip tone-neutral"><Icon name="building" size={14} />{m.nameOf(x.site_id)}</span> : null}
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
