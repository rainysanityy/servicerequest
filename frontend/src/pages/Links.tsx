/**
 * Links für Mitarbeitende: Kacheln nach Kategorien, Aufbau wie die Abteilungs-Links der Admin-Werkbank.
 * Wer bearbeiten darf, entscheidet das Backend (canEdit); hier wird nur ausgeblendet.
 */
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { api } from '../api/client';
import type { LinkCategory, LinkItem, LinkList, SiteRef } from '../api/types';
import { Icon } from '../components/Icon';
import { TABLER } from '../components/tabler-icons';
import { Dialog, EmptyState, ErrorBanner, ListSkeleton, useApi, useSaver } from '../components/ui';

const hostOf = (url: string) => { try { return new URL(url).host; } catch { return url; } };

/** Farbtöne des Designs (passen sich hell/dunkel an); „automatisch“ wählt einen davon stabil aus dem Kategorienamen */
const TONES = ['primary', 'tertiary', 'success', 'secondary', 'warning', 'error'] as const;
const TONE_LABEL: Record<string, string> = { primary: 'Blauviolett', tertiary: 'Violett', success: 'Grün', secondary: 'Grau', warning: 'Orange', error: 'Rot' };
/** Feste Zusatzfarben für mehr Auswahl; dazu frei wählbar über den Farbwähler */
const PRESETS: [string, string][] = [['#1e88e5', 'Blau'], ['#00897b', 'Petrol'], ['#43a047', 'Hellgrün'], ['#c0ca33', 'Limette'], ['#f9a825', 'Gelb'],
  ['#ef6c00', 'Dunkelorange'], ['#d81b60', 'Pink'], ['#8e24aa', 'Lila'], ['#3949ab', 'Indigo'], ['#6d4c41', 'Braun'], ['#546e7a', 'Schiefer']];

function toneFor(group: string): string {
  let h = 0;
  for (const c of group) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return TONES[h % TONES.length]!;
}

interface ColorProps { className: string; style?: CSSProperties }
/** CSS-Klasse und ggf. Variable für eine Kategoriefarbe ('' = automatisch aus key) */
function colorProps(color: string, key: string): ColorProps {
  if (color.startsWith('#')) return { className: 'lt-custom', style: { '--lt-c': color } as CSSProperties };
  return { className: `lt-${color || toneFor(key)}` };
}

/** Kachel für einen Link. Keine Favicons von außen (CSP, keine Datenabflüsse). */
function LinkTile({ l, color: c, siteLabel, onEdit }: { l: LinkItem; color: ColorProps; siteLabel: boolean; onEdit?: (() => void) | undefined }) {
  return (
    <div className={`link-tile ${c.className}`} style={c.style}>
      <a href={l.url} target="_blank" rel="noopener noreferrer" className="link-main" title={`${l.title} – ${l.url}`}>
        <span className="link-badge" aria-hidden="true">{l.icon && TABLER[l.icon] ? <Icon name={l.icon} size={26} /> : (l.title.trim()[0] ?? '?').toUpperCase()}</span>
        <span className="link-text">
          <span className="link-title">{l.title}</span>
          <span className="link-host">{hostOf(l.url)}{l.site_name && siteLabel ? ` · ${l.site_name}` : ''}</span>
          {l.note ? <span className="link-note">{l.note}</span> : null}
        </span>
        <span className="link-go" aria-hidden="true"><Icon name="external" size={16} /></span>
      </a>
      {onEdit ? <button className="icon-btn link-edit" onClick={onEdit} aria-label={`Link bearbeiten: ${l.title}`} title="Bearbeiten"><Icon name="edit" size={18} /></button> : null}
    </div>
  );
}

// Symbole aus dem Symbolsatz des Portals (häufige zuerst)
const PREFERRED = ['world', 'mail', 'calendar', 'chat', 'phone', 'phone_call', 'headset', 'support', 'ticket', 'person', 'users_group', 'briefcase', 'beach', 'plane', 'school',
  'presentation', 'book', 'wiki', 'folder', 'file_text', 'clipboard_list', 'table', 'chart', 'laptop', 'desktop', 'monitor', 'printer2', 'wifi', 'vpn', 'cloud', 'server',
  'database', 'key', 'lock', 'shield_check', 'certificate', 'settings', 'apps', 'package', 'building', 'map_pin', 'camera', 'video', 'bookmark', 'link'];
const ALL_ICONS = [...PREFERRED.filter((n) => TABLER[n]), ...Object.keys(TABLER).filter((n) => !PREFERRED.includes(n)).sort()];

function IconPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [q, setQ] = useState('');
  const shown = ALL_ICONS.filter((n) => !q || n.includes(q.toLowerCase().trim()));
  return (
    <div className="field">
      <label htmlFor="l-icon-q">Symbol</label>
      <input id="l-icon-q" className="input" type="search" placeholder="Symbol suchen (englisch, z. B. server, mail, lock)" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="icon-pick" role="radiogroup" aria-label="Symbol">
        <button type="button" role="radio" aria-checked={value === ''} className="icon-opt letter" title="Kein Symbol (Anfangsbuchstabe)" onClick={() => onChange('')}>Aa</button>
        {shown.map((n) => (
          <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={n} title={n} className="icon-opt" onClick={() => onChange(n)}><Icon name={n} size={20} /></button>
        ))}
      </div>
    </div>
  );
}

/** Kategorien als Baum: oberste Ebene, je mit ihren Unterkategorien (Reihenfolge kommt vom Server) */
function tree(cats: LinkCategory[]): { cat: LinkCategory; subs: LinkCategory[] }[] {
  return cats.filter((c) => !c.parent_id).map((cat) => ({ cat, subs: cats.filter((s) => s.parent_id === cat.id) }));
}

/** Rückfrage vor dem Löschen (die Liste gilt für alle). */
function ConfirmDelete({ open, title, children, busy, error, onClose, onConfirm }: {
  open: boolean; title: string; children: ReactNode; busy: boolean; error: unknown; onClose: () => void; onConfirm: () => void;
}) {
  return (
    <Dialog open={open} title={title} onClose={onClose}
      actions={<>
        <button className="btn text" onClick={onClose}>Abbrechen</button>
        <button className="btn filled danger" disabled={busy} onClick={onConfirm}>Endgültig löschen</button>
      </>}>
      <ErrorBanner error={error} />
      <p className="body-m">{children}</p>
    </Dialog>
  );
}

function CategorySelect({ id, value, cats, onChange }: { id: string; value: string | null; cats: LinkCategory[]; onChange: (v: string | null) => void }) {
  return (
    <select id={id} className="select" value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">Ohne Kategorie</option>
      {tree(cats).map(({ cat, subs }) => [
        <option key={cat.id} value={cat.id}>{cat.name}</option>,
        ...subs.map((s) => <option key={s.id} value={s.id}>{`   ↳ ${s.name}`}</option>),
      ])}
    </select>
  );
}

const EMPTY = { title: '', url: 'https://', category_id: null as string | null, note: '', icon: '', siteId: null as string | null };

function LinkDialog({ open, link, preset, picked, cats, sites, shared, onClose, onSaved, onNewCategory }: {
  open: boolean; link: LinkItem | null; preset: string | null; cats: LinkCategory[];
  /** gerade neu angelegte Kategorie, die vorgewählt werden soll (n zählt hoch) */
  picked: { id: string; n: number } | null;
  /** Dienststellen, für die die Person Links pflegt; shared = auch Links für alle */
  sites: SiteRef[]; shared: boolean;
  onClose: () => void; onSaved: () => void; onNewCategory: () => void;
}) {
  const [v, setV] = useState(EMPTY);
  const [del, setDel] = useState(false);
  const [shownFor, setShownFor] = useState<string | null>(null);
  const key = open ? link?.id ?? `new:${preset ?? ''}` : null;
  if (key !== shownFor) {
    setShownFor(key);
    setDel(false);
    if (open) setV(link ? { title: link.title, url: link.url, category_id: link.category_id, note: link.note, icon: link.icon, siteId: link.site_id } : { ...EMPTY, category_id: preset, siteId: shared ? null : sites[0]?.id ?? null });
  }
  const [pickSeen, setPickSeen] = useState(picked?.n ?? 0);
  if (picked && picked.n !== pickSeen) { setPickSeen(picked.n); setV({ ...v, category_id: picked.id }); }
  const { busy, error, save, setError } = useSaver();
  const valid = v.title.trim() && /^https:\/\/[^\s/]+/i.test(v.url.trim());
  return (
    <>
    <Dialog open={open} title={link ? 'Link bearbeiten' : 'Link hinzufügen'} onClose={onClose}
      actions={<>
        {link ? <button className="btn text danger-text" disabled={busy} onClick={() => { setError(null); setDel(true); }}>Löschen</button> : null}
        <span className="grow" />
        <button className="btn text" onClick={onClose}>Abbrechen</button>
        <button className="btn filled" disabled={busy || !valid}
          onClick={() => void save(() => (link ? api.put(`/api/links/${link.id}`, v) : api.post('/api/links', v)), link ? 'Link gespeichert' : 'Link hinzugefügt', onSaved)}>Speichern</button>
      </>}>
      <ErrorBanner error={error} />
      <div className="field"><label htmlFor="l-title">Titel <span className="req">*</span></label>
        <input id="l-title" className="input" maxLength={80} value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} placeholder="z. B. Reisekosten" /></div>
      <div className="field"><label htmlFor="l-url">Adresse <span className="req">*</span></label>
        <input id="l-url" className="input mono" maxLength={1000} value={v.url} onChange={(e) => setV({ ...v, url: e.target.value })} placeholder="https://reisen.example.local" /></div>
      <div className="form-grid">
        <div className="field"><label htmlFor="l-cat">Kategorie</label>
          <CategorySelect id="l-cat" value={v.category_id} cats={cats} onChange={(category_id) => setV({ ...v, category_id })} />
          <button type="button" className="btn text" onClick={onNewCategory}><Icon name="folder_plus" size={18} /> Neue Kategorie …</button></div>
        <div className="field"><label htmlFor="l-note">Notiz</label>
          <input id="l-note" className="input" maxLength={200} value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} placeholder="z. B. nur im Firmennetz" /></div>
      </div>
      {sites.length > 1 || (!shared && sites.length) ? (
        <div className="field"><label htmlFor="l-site">Sichtbar für</label>
          <select id="l-site" className="select" value={v.siteId ?? ''} onChange={(e) => setV({ ...v, siteId: e.target.value || null })}>
            {shared ? <option value="">Alle Dienststellen</option> : null}
            {sites.map((x) => <option key={x.id} value={x.id}>{shared ? `Nur ${x.name}` : x.name}</option>)}
          </select></div>
      ) : null}
      <IconPicker value={v.icon} onChange={(icon) => setV({ ...v, icon })} />
      <p className="body-s muted mt-0">Alle, die die Seite „Links“ {v.siteId ? 'an dieser Dienststelle ' : ''}sehen dürfen, sehen diesen Eintrag. Änderungen stehen im Audit-Log. Bitte keine Zugangsdaten in Adresse oder Notiz.</p>
    </Dialog>
    {/* neben, nicht im Dialog: React reicht dessen close-Ereignis sonst an das äußere Fenster weiter */}
    <ConfirmDelete open={del} title="Link löschen?" busy={busy} error={error} onClose={() => setDel(false)}
      onConfirm={() => link && void save(() => api.post(`/api/links/${link.id}/delete`), 'Link gelöscht', () => { setDel(false); onSaved(); })}>
      „{link?.title}“ verschwindet für alle{link?.site_name ? ` an der Dienststelle ${link.site_name}` : ''}.
    </ConfirmDelete>
    </>
  );
}

function ColorPicker({ value, auto, onChange }: { value: string; auto: string; onChange: (v: string) => void }) {
  const custom = value.startsWith('#') && !PRESETS.some(([h]) => h === value) ? value : '';
  return (
    <div className="field">
      <span className="body-s"><strong>Farbe</strong></span>
      <div className="color-pick" role="radiogroup" aria-label="Farbe">
        <button type="button" role="radio" aria-checked={value === ''} className="color-opt auto" title={auto} aria-label={auto} onClick={() => onChange('')}>Auto</button>
        {TONES.map((t) => <button key={t} type="button" role="radio" aria-checked={value === t} className={`color-opt lt-${t}`} title={TONE_LABEL[t]} aria-label={TONE_LABEL[t]} onClick={() => onChange(t)} />)}
        {PRESETS.map(([h, n]) => <button key={h} type="button" role="radio" aria-checked={value === h} className="color-opt lt-custom" style={{ '--lt-c': h } as CSSProperties} title={n} aria-label={n} onClick={() => onChange(h)} />)}
        <label className="color-custom" title="Eigene Farbe wählen">
          <input type="color" aria-label="Eigene Farbe" value={custom || '#1e88e5'} onChange={(e) => onChange(e.target.value.toLowerCase())} />
          {custom ? <span className="mono">{custom}</span> : 'Eigene'}
        </label>
      </div>
    </div>
  );
}

function CategoryDialog({ open, cat, parentPreset, cats, onClose, onSaved }: {
  open: boolean; cat: LinkCategory | null; parentPreset: string | null; cats: LinkCategory[]; onClose: () => void; onSaved: (id?: string) => void;
}) {
  const [v, setV] = useState({ name: '', color: '', parent_id: null as string | null });
  const [del, setDel] = useState(false);
  const [shownFor, setShownFor] = useState<string | null>(null);
  const key = open ? cat?.id ?? `new:${parentPreset ?? ''}` : null;
  if (key !== shownFor) { setShownFor(key); setDel(false); if (open) setV(cat ? { name: cat.name, color: cat.color, parent_id: cat.parent_id } : { name: '', color: '', parent_id: parentPreset }); }
  const { busy, error, save, setError } = useSaver();
  const subCount = cat ? cats.filter((c) => c.parent_id === cat.id).length : 0;
  const hasSubs = subCount > 0;
  const parents = cats.filter((c) => !c.parent_id && c.id !== cat?.id);
  const parent = cats.find((c) => c.id === v.parent_id);
  const autoLabel = parent ? `Wie „${parent.name}“` : 'Automatisch (aus dem Namen)';
  const preview = colorProps(v.color || parent?.color || '', parent?.name ?? (v.name || '?'));
  const target = cat?.parent_id ? `in „${cats.find((c) => c.id === cat.parent_id)?.name ?? 'die Oberkategorie'}“` : 'nach „Ohne Kategorie“';
  return (
    <>
    <Dialog open={open} title={cat ? 'Kategorie bearbeiten' : v.parent_id ? 'Unterkategorie anlegen' : 'Kategorie anlegen'} onClose={onClose}
      actions={<>
        {cat ? <button className="btn text danger-text" disabled={busy} onClick={() => { setError(null); setDel(true); }}>Löschen</button> : null}
        <span className="grow" />
        <button className="btn text" onClick={onClose}>Abbrechen</button>
        <button className="btn filled" disabled={busy || !v.name.trim()}
          onClick={() => void save(async () => {
            if (cat) { await api.put(`/api/links/categories/${cat.id}`, v); onSaved(); } else { const r = await api.post<{ id: string }>('/api/links/categories', v); onSaved(r.id); }
          }, cat ? 'Kategorie gespeichert' : 'Kategorie angelegt')}>Speichern</button>
      </>}>
      <ErrorBanner error={error} />
      <div className="form-grid">
        <div className="field"><label htmlFor="c-name">Name <span className="req">*</span></label>
          <input id="c-name" className="input" maxLength={60} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder={v.parent_id ? 'z. B. Reisen' : 'z. B. Personal, IT'} /></div>
        <div className="field"><label htmlFor="c-parent">Liegt in</label>
          <select id="c-parent" className="select" value={v.parent_id ?? ''} disabled={hasSubs} onChange={(e) => setV({ ...v, parent_id: e.target.value || null })}>
            <option value="">— oberste Ebene —</option>
            {parents.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          {hasSubs ? <span className="body-s muted">Hat selbst Unterkategorien, bleibt deshalb oben.</span> : null}</div>
      </div>
      <ColorPicker value={v.color} auto={autoLabel} onChange={(color) => setV({ ...v, color })} />
      <h3 className={`link-group ${preview.className}`} style={preview.style}><span className="link-group-dot" aria-hidden="true" />{v.name || 'Vorschau'}</h3>
      <p className="body-s muted mt-0">Unterkategorien ohne eigene Farbe übernehmen die Farbe der Oberkategorie.</p>
    </Dialog>
    {/* neben, nicht im Dialog: React reicht dessen close-Ereignis sonst an das äußere Fenster weiter */}
    <ConfirmDelete open={del} title="Kategorie löschen?" busy={busy} error={error} onClose={() => setDel(false)}
      onConfirm={() => cat && void save(() => api.post(`/api/links/categories/${cat.id}/delete`), 'Kategorie gelöscht', () => { setDel(false); onSaved(); })}>
      „{cat?.name}“{subCount ? ` samt ${subCount} Unterkategorie(n)` : ''} wird gelöscht. Die Links bleiben erhalten und wandern {target}.
    </ConfirmDelete>
    </>
  );
}

function CategoryManager({ open, cats, count, onClose, onEdit, onAdd, reload }: {
  open: boolean; cats: LinkCategory[]; count: (id: string) => number; onClose: () => void; onEdit: (c: LinkCategory) => void; onAdd: (parent: string | null) => void; reload: () => void;
}) {
  const { busy, error, save } = useSaver();
  const t = tree(cats);
  const move = (list: LinkCategory[], i: number, d: -1 | 1) => {
    const ids = list.map((c) => c.id);
    const j = i + d;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    void save(() => api.put('/api/links/categories/order', { ids }), 'Reihenfolge gespeichert', reload);
  };
  const row = (c: LinkCategory, list: LinkCategory[], i: number, sub: boolean) => {
    const p = cats.find((x) => x.id === c.parent_id);
    const col = colorProps(c.color || p?.color || '', p?.name ?? c.name);
    return (
      <li key={c.id} className={`cat-row${sub ? ' sub' : ''} ${col.className}`} style={col.style}>
        <span className="link-group-dot" aria-hidden="true" />
        <span className="grow">{c.name} <span className="muted body-s">· {count(c.id)} Link{count(c.id) === 1 ? '' : 's'}</span></span>
        <button className="icon-btn" disabled={busy || i === 0} onClick={() => move(list, i, -1)} aria-label={`${c.name} nach oben`} title="Nach oben"><Icon name="arrow_up" size={18} /></button>
        <button className="icon-btn" disabled={busy || i === list.length - 1} onClick={() => move(list, i, 1)} aria-label={`${c.name} nach unten`} title="Nach unten"><Icon name="arrow_down" size={18} /></button>
        {!sub ? <button className="icon-btn" onClick={() => onAdd(c.id)} aria-label={`Unterkategorie in ${c.name} anlegen`} title="Unterkategorie anlegen"><Icon name="folder_plus" size={18} /></button> : <span className="icon-btn" aria-hidden="true" />}
        <button className="icon-btn" onClick={() => onEdit(c)} aria-label={`${c.name} bearbeiten`} title="Name, Farbe, Ebene"><Icon name="edit" size={18} /></button>
      </li>
    );
  };
  const tops = t.map((x) => x.cat);
  return (
    <Dialog open={open} title="Kategorien" onClose={onClose}
      actions={<><button className="btn tonal" onClick={() => onAdd(null)}><Icon name="add" size={18} /> Kategorie anlegen</button><span className="grow" /><button className="btn filled" onClick={onClose}>Fertig</button></>}>
      <ErrorBanner error={error} />
      {cats.length === 0 ? <p className="muted">Noch keine Kategorien. Legen Sie z. B. „Personal“ an und darin die Unterkategorie „Reisen“.</p> : (
        <ul className="cat-list">
          {t.map(({ cat, subs }, i) => [row(cat, tops, i, false), ...subs.map((s, j) => row(s, subs, j, true))])}
        </ul>
      )}
      <p className="body-s muted">Pfeile ändern die Reihenfolge, der Stift Name, Farbe und Ebene. Beim Löschen bleiben die Links erhalten.</p>
    </Dialog>
  );
}

export default function Links() {
  const { me, hasRole } = useAuth();
  const { data, error, loading, reload } = useApi(() => api.get<LinkList>('/api/links'), []);
  const canEdit = data?.canEdit ?? false;
  // Gemeinsame Links und Kategorien pflegt nur, wer das Recht für alle Dienststellen hat
  const editAll = canEdit && data?.editSites === null;
  const allSites = useApi(() => (editAll ? api.get<{ items: SiteRef[] }>('/api/sites') : Promise.resolve({ items: [] as SiteRef[] })), [editAll]);
  const editSites = editAll && !me.multiSite ? [] : editAll ? allSites.data?.items ?? [] : me.viewSites.filter((s) => data?.editSites?.includes(s.id));
  const links = useMemo(() => data?.links ?? [], [data]);
  const cats = useMemo(() => data?.categories ?? [], [data]);
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<{ link: LinkItem | null; preset: string | null } | null>(null);
  const [catEdit, setCatEdit] = useState<{ cat: LinkCategory | null; parent: string | null; fromLink: boolean } | null>(null);
  const [manage, setManage] = useState(false);
  const [picked, setPicked] = useState<{ id: string; n: number } | null>(null);

  const term = q.trim().toLowerCase();
  const byCat = useMemo(() => {
    const name = new Map(cats.map((c) => [c.id, c]));
    const map = new Map<string, LinkItem[]>();
    for (const l of links) {
      const cat = l.category_id ? name.get(l.category_id) : undefined;
      const parent = cat?.parent_id ? name.get(cat.parent_id) : undefined;
      if (term && !`${l.title} ${l.url} ${l.note} ${cat?.name ?? ''} ${parent?.name ?? ''}`.toLowerCase().includes(term)) continue;
      map.set(cat?.id ?? '', [...(map.get(cat?.id ?? '') ?? []), l]);
    }
    return map;
  }, [links, cats, term]);
  const loose = byCat.get('') ?? [];
  const showEmpty = canEdit && !term;

  const header = (c: LinkCategory, count: number, sub: boolean, color: ColorProps) => {
    const H = sub ? 'h3' : 'h2';
    return (
      <H className={`link-group ${color.className}`} style={color.style}>
        <span className="link-group-dot" aria-hidden="true" />{c.name}<span className="link-count">{count}</span>
        {canEdit ? <span className="link-cat-actions">
          <button className="icon-btn" onClick={() => setEdit({ link: null, preset: c.id })} aria-label={`Link in ${c.name} hinzufügen`} title="Link hier hinzufügen"><Icon name="link_plus" size={18} /></button>
          {editAll ? <>{!sub ? <button className="icon-btn" onClick={() => setCatEdit({ cat: null, parent: c.id, fromLink: false })} aria-label={`Unterkategorie in ${c.name} anlegen`} title="Unterkategorie anlegen"><Icon name="folder_plus" size={18} /></button> : null}
          <button className="icon-btn" onClick={() => setCatEdit({ cat: c, parent: null, fromLink: false })} aria-label={`Kategorie ${c.name} bearbeiten`} title="Name, Farbe, Ebene"><Icon name="palette" size={18} /></button></> : null}
        </span> : null}
      </H>
    );
  };
  const grid = (items: LinkItem[], color: ColorProps) => <div className="link-grid">{items.map((l) => <LinkTile key={l.id} l={l} color={color} siteLabel={canEdit} onEdit={l.can_edit ? () => setEdit({ link: l, preset: null }) : undefined} />)}</div>;

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="headline-m">Links</h1>
          <p className="body-m muted">Wichtige Seiten und Anwendungen für die tägliche Arbeit</p>
        </div>
        <div className="row">
          {hasRole('admin') ? <Link className="btn text" to="/admin/links"><Icon name="lock" size={20} /> Rechte</Link> : null}
          {editAll ? <button className="btn tonal" onClick={() => setManage(true)}><Icon name="category" size={20} /> Kategorien</button> : null}
          {canEdit ? <button className="btn filled" onClick={() => setEdit({ link: null, preset: null })}><Icon name="add" size={20} /> Link hinzufügen</button> : null}
        </div>
      </div>
      <ErrorBanner error={error} />
      {links.length > 6 ? (
        <div className="row links-search"><input className="input search-input" type="search" placeholder="Links durchsuchen" aria-label="Links durchsuchen" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      ) : null}
      {loading && !data ? <ListSkeleton rows={3} /> : null}
      {data && links.length === 0 && (cats.length === 0 || !canEdit) ? (
        <EmptyState icon="bookmark" title="Noch keine Links">
          <p className="muted">{canEdit ? 'Legen Sie hier Links ab, die Mitarbeitende im Alltag brauchen.' : 'Hier erscheinen Links, die Sie im Alltag brauchen.'}</p>
          {canEdit ? <button className="btn filled" onClick={() => setEdit({ link: null, preset: null })}><Icon name="add" size={20} /> Ersten Link anlegen</button> : null}
        </EmptyState>
      ) : null}
      <div className="link-sections">
      {data ? tree(cats).map(({ cat, subs }) => {
        const own = byCat.get(cat.id) ?? [];
        const subItems = subs.map((s) => ({ s, items: byCat.get(s.id) ?? [] }));
        const total = own.length + subItems.reduce((n, x) => n + x.items.length, 0);
        if (!total && !showEmpty) return null;
        const col = colorProps(cat.color, cat.name);
        return (
          <section key={cat.id} aria-label={cat.name} className="link-section">
            {header(cat, total, false, col)}
            {own.length ? grid(own, col) : !subs.length && showEmpty ? <p className="muted body-s link-empty">Noch keine Links in dieser Kategorie.</p> : null}
            {subItems.map(({ s, items }) => {
              if (!items.length && !showEmpty) return null;
              const sc = colorProps(s.color || cat.color, cat.name);
              return (
                <div key={s.id} className={`link-sub ${sc.className}`} style={sc.style} role="group" aria-label={`${cat.name} / ${s.name}`}>
                  {header(s, items.length, true, sc)}
                  {items.length ? grid(items, sc) : <p className="muted body-s link-empty">Noch keine Links in dieser Unterkategorie.</p>}
                </div>
              );
            })}
          </section>
        );
      }) : null}
      {loose.length ? (
        <section aria-label="Ohne Kategorie" className="link-section">
          <h2 className={`link-group ${colorProps('', '').className}`}><span className="link-group-dot" aria-hidden="true" />Ohne Kategorie<span className="link-count">{loose.length}</span></h2>
          {grid(loose, colorProps('', ''))}
        </section>
      ) : null}
      </div>
      {term && byCat.size === 0 ? <EmptyState icon="search" title="Keine Links gefunden" /> : null}
      {canEdit ? <>
        {/* Fenster liegen übereinander: das Kategorie-Fenster öffnet sich über dem Link-Fenster bzw. der Kategorienliste */}
        <LinkDialog open={edit !== null} link={edit?.link ?? null} preset={edit?.preset ?? null} picked={picked} cats={cats} sites={editSites} shared={editAll}
          onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }}
          onNewCategory={() => setCatEdit({ cat: null, parent: null, fromLink: true })} />
        <CategoryManager open={manage} cats={cats} count={(id) => links.filter((l) => l.category_id === id).length} reload={reload} onClose={() => setManage(false)}
          onEdit={(c) => setCatEdit({ cat: c, parent: null, fromLink: false })} onAdd={(parent) => setCatEdit({ cat: null, parent, fromLink: false })} />
        <CategoryDialog open={catEdit !== null} cat={catEdit?.cat ?? null} parentPreset={catEdit?.parent ?? null} cats={cats}
          onClose={() => setCatEdit(null)}
          onSaved={(id) => {
            // aus dem Link-Fenster heraus angelegt: neue Kategorie gleich für den Link vorwählen
            if (catEdit?.fromLink && id) setPicked({ id, n: (picked?.n ?? 0) + 1 });
            setCatEdit(null); reload();
          }} />
      </> : null}
    </>
  );
}
