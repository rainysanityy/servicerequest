import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import type { Agent, Category, Paged, SiteRef, Solution, TicketListItem } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { Icon } from '../components/Icon';
import { StockAlert, useStock } from '../components/WerkbankStock';
import { EmptyState, ErrorBanner, ListSkeleton, Pagination, Segmented, TicketRow, useApi, type SlaRisk } from '../components/ui';
import { PRIORITY_LABEL } from '../util/format';
import { may } from '../util/rights';

interface Stats { new: string; unassigned: string; mine: string; waiting_for_user: string; overdue: string; critical: string; resolved_7d: string; snoozed?: string }

type View = 'open' | 'all' | 'final';

/** Kennzahlen sind zugleich Schnellfilter: Klick filtert die Liste, erneuter Klick hebt den Filter auf. */
const QUEUES = [
  { key: 'new', label: 'Neu', icon: 'inbox', param: 'status', value: 'new', tone: 'primary' },
  { key: 'unassigned', label: 'Nicht zugewiesen', icon: 'user_off', param: 'assignee', value: 'unassigned', tone: 'primary' },
  { key: 'mine', label: 'Mir zugewiesen', icon: 'person', param: 'assignee', value: 'me', tone: 'primary' },
  { key: 'overdue', label: 'SLA überschritten', icon: 'alarm', param: 'overdue', value: 'true', tone: 'critical' },
  { key: 'critical', label: 'Kritisch', icon: 'flame', param: 'priority', value: 'critical', tone: 'warning' },
] as const;
const QUICK_PARAMS: Record<string, string | null> = { status: null, assignee: null, overdue: null, priority: null };

type BulkAction = 'me' | 'assign' | 'priority' | 'solution' | 'snooze';

export default function SupportQueue() {
  const { me, hasRole } = useAuth();
  const [params, setParams] = useSearchParams();
  const get = (k: string) => params.get(k) ?? '';
  const view = (['open', 'all', 'final'].includes(get('view')) ? get('view') : 'open') as View;
  const page = Math.max(1, Number(get('page')) || 1);
  const [q, setQ] = useState(get('q'));

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) { if (!v) next.delete(k); else next.set(k, v); }
    if (!('page' in patch)) next.delete('page');
    setParams(next, { replace: true });
  };
  useEffect(() => {
    const t = window.setTimeout(() => { if (q.trim() !== get('q')) update({ q: q.trim() || null }); }, 300);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  // Dienststelle anzeigen und filtern, sobald mehr als eine sichtbar ist (Administration: alle, auch nicht mehr wählbare)
  const isAdmin = hasRole('admin'), seesAll = me.seesAllSites;
  // UHD mit Einsicht in weitere Dienststellen: zuerst die eigene Warteschlange
  const homeQueue = me.multiSite && !isAdmin && (seesAll || me.viewSites.length > 1) && me.sites.length === 1 ? me.sites[0]!.id : '';
  const site = me.multiSite ? get('site') || homeQueue : '';
  const siteParam = site === 'all' ? undefined : site || undefined;
  // Hinweis auf leere Lagerartikel der Admin-Werkbank (nur wenn gekoppelt), für die gewählte Dienststelle oder alle
  const stock = useStock(may(me, 'stock'), siteParam);
  const stats = useApi(() => api.get<Stats>('/api/support/stats', { site: siteParam }), [params.toString()]);
  const allSites = useApi(() => (isAdmin ? api.get<{ items: SiteRef[] }>('/api/admin/sites')
    : seesAll ? api.get<{ items: SiteRef[] }>('/api/sites') : Promise.resolve({ items: me.viewSites })), [isAdmin, seesAll]);
  const sites = allSites.data?.items ?? [];
  const showSite = me.multiSite && sites.length > 1;
  const agents = useApi(() => api.get<Agent[]>('/api/support/agents'), []);
  // Prognose „Frist gefährdet“ – optional, Fehler blenden nur den Hinweis aus
  const risks = useApi(() => api.get<{ items: Record<string, SlaRisk> }>('/api/support/sla-risk').catch(() => ({ items: {} as Record<string, SlaRisk> })), [params.toString()]);
  const catalog = useApi(() => api.get<{ categories: Category[] }>('/api/catalog'), []);
  const list = useApi(() => api.get<Paged<TicketListItem>>('/api/support/tickets', {
    view, page, pageSize: 20, q: get('q'), status: get('status'), priority: get('priority'),
    category: get('category'), assignee: get('assignee'), overdue: get('overdue'), sort: get('sort') || 'priority',
    snoozed: get('snoozed') || undefined, site: siteParam,
  }), [params.toString()]);
  const solutions = useApi(() => api.get<Solution[]>('/api/support/solutions').catch(() => [] as Solution[]), []);

  // Sammelaktionen
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkMsg, setBulkMsg] = useState<{ ok: number; failed: { number?: string; error?: string }[] } | null>(null);
  const [bulkError, setBulkError] = useState<unknown>(null);
  const toggle = (id: string) => setSelected((cur) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  useEffect(() => { setSelected(new Set()); setBulkMsg(null); }, [params.toString()]);
  const runBulk = async (action: BulkAction, value?: string) => {
    if (!selected.size || !value && action !== 'me') return;
    setBulkBusy(true); setBulkError(null); setBulkMsg(null);
    try {
      const at8 = (days: number) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(8, 0, 0, 0); return d.toISOString(); };
      const body = action === 'me' ? { action: 'assign', assigneeSub: me.sub }
        : action === 'assign' ? { action: 'assign', assigneeSub: value === '-' ? null : value }
          : action === 'priority' ? { action: 'priority', priority: value }
            : action === 'solution' ? { action: 'solution', solutionId: value }
              : { action: 'snooze', until: at8(Number(value)) };
      const r = await api.post<{ ok: number; results: { ok: boolean; number?: string; error?: string }[] }>('/api/support/tickets/bulk', { ids: [...selected], ...body });
      setBulkMsg({ ok: r.ok, failed: r.results.filter((x) => !x.ok) });
      setSelected(new Set());
      stats.reload(); list.reload();
    } catch (e) { setBulkError(e); } finally { setBulkBusy(false); }
  };

  const snoozedOnly = get('snoozed') === 'only';
  const extraFilters = ['priority', 'category', 'assignee'].filter((k) => get(k) && !QUEUES.some((x) => x.param === k && x.value === get(k))).length
    + (get('sort') && get('sort') !== 'priority' ? 1 : 0);
  const anyFilter = ['status', 'assignee', 'overdue', 'priority', 'category', 'q', 'snoozed', 'site'].some((k) => get(k));

  return (
    <>
      <div className="page-head compact">
        <div>
          <h1 className="headline-l">Support</h1>
          <p className="muted body-m">{stats.data ? `${stats.data.resolved_7d} Tickets in den letzten 7 Tagen gelöst.` : 'Tickets sichten, zuweisen und lösen.'}
            {me.multiSite && !isAdmin && me.sites.length ? ` Dienststelle: ${me.sites.map((x) => x.name).join(', ')}.` : ''}</p>
        </div>
        <button className="btn tonal" onClick={() => { stats.reload(); list.reload(); risks.reload(); }}><Icon name="refresh" size={20} /> Aktualisieren</button>
      </div>

      <StockAlert state={stock.data} />
      {!seesAll && !me.sites.length ? (
        <div className="banner tone-warning" role="status"><Icon name="warning" />
          <div><strong>Ihr Konto gehört noch zu keiner Dienststelle.</strong> Deshalb sehen Sie hier keine Tickets. Die Administration kann Ihr Konto unter „Dienststellen“ zuordnen.</div></div>
      ) : null}

      <div className="queue-tiles" role="group" aria-label="Kennzahlen und Schnellfilter">
        {QUEUES.map((k) => {
          const active = get(k.param) === k.value;
          const value = stats.data?.[k.key as keyof Stats];
          return (
            <button key={k.key} type="button" className={`queue-tile tone-${k.tone}${active ? ' active' : ''}${value && value !== '0' ? '' : ' empty'}`} aria-pressed={active}
              onClick={() => update(active ? QUICK_PARAMS : { ...QUICK_PARAMS, [k.param]: k.value, view: null })}>
              <span className="queue-tile-icon" aria-hidden="true"><Icon name={k.icon} size={18} /></span>
              <span className="queue-tile-value">{value === undefined ? '–' : value}</span>
              <span className="queue-tile-label">{k.label}</span>
            </button>
          );
        })}
      </div>

      <div className="queue-toolbar">
        <Segmented<View> label="Ansicht" value={view} onChange={(v) => update({ view: v })}
          options={[{ value: 'open', label: 'Offen' }, { value: 'final', label: 'Abgeschlossen' }, { value: 'all', label: 'Alle' }]} />
        <div className="search">
          <Icon name="search" />
          <label htmlFor="sq" className="sr-only">Tickets suchen</label>
          <input id="sq" className="input" type="search" placeholder="Nummer, Titel oder Person" value={q} maxLength={100} onChange={(e) => setQ(e.target.value)} />
        </div>
        {showSite ? (
          <select className="select small" aria-label="Dienststelle" value={site || 'all'} onChange={(e) => update({ site: e.target.value === (homeQueue || 'all') ? null : e.target.value })}>
            <option value="all">{seesAll ? 'Alle Dienststellen' : 'Alle meine Dienststellen'}</option>
            {sites.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        ) : null}
        <button className="chip filter" aria-pressed={snoozedOnly} title="Tickets mit Wiedervorlage (in „Offen“ sonst ausgeblendet)"
          onClick={() => update({ snoozed: snoozedOnly ? null : 'only' })}>
          <Icon name="history" size={16} /> Zurückgestellt{stats.data?.snoozed && stats.data.snoozed !== '0' ? ` (${stats.data.snoozed})` : ''}
        </button>
        <button className="chip filter" aria-pressed={selecting} onClick={() => { setSelecting((x) => !x); setSelected(new Set()); }}>
          <Icon name={selecting ? 'close' : 'done_all'} size={16} /> {selecting ? 'Auswahl beenden' : 'Mehrere auswählen'}
        </button>
        {anyFilter ? <button className="btn text small" onClick={() => { setQ(''); update({ ...QUICK_PARAMS, category: null, q: null, snoozed: null, sort: null, site: null }); }}>Filter zurücksetzen</button> : null}
      </div>

      {selecting ? (
        <div className="bulk-bar card filled" role="region" aria-label="Sammelaktionen">
          <label className="checkbox">
            <input type="checkbox" checked={!!list.data?.items.length && list.data.items.every((t) => selected.has(t.id))}
              onChange={(e) => setSelected(e.target.checked ? new Set(list.data?.items.map((t) => t.id)) : new Set())} />
            {selected.size ? `${selected.size} ausgewählt` : 'Alle auf dieser Seite'}
          </label>
          <button className="btn tonal small" disabled={!selected.size || bulkBusy} onClick={() => void runBulk('me')}><Icon name="person" size={16} /> Mir zuweisen</button>
          <select className="select" aria-label="Zuweisen an" disabled={!selected.size || bulkBusy} value="" onChange={(e) => void runBulk('assign', e.target.value)}>
            <option value="">Zuweisen an …</option>
            <option value="-">– niemand –</option>
            {agents.data?.map((a) => <option key={a.sub} value={a.sub}>{a.display_name}</option>)}
          </select>
          <select className="select" aria-label="Priorität setzen" disabled={!selected.size || bulkBusy} value="" onChange={(e) => void runBulk('priority', e.target.value)}>
            <option value="">Priorität …</option>
            {(['critical', 'high', 'medium', 'low'] as const).map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
          </select>
          <select className="select" aria-label="Zurückstellen" disabled={!selected.size || bulkBusy} value="" onChange={(e) => void runBulk('snooze', e.target.value)}>
            <option value="">Zurückstellen …</option>
            <option value="1">bis morgen 8 Uhr</option>
            <option value="3">3 Tage</option>
            <option value="7">1 Woche</option>
          </select>
          <select className="select" aria-label="Mit Standardlösung lösen" disabled={!selected.size || bulkBusy || !solutions.data?.length} value=""
            onChange={(e) => { if (e.target.value && window.confirm(`${selected.size} Ticket(s) mit dieser Standardlösung lösen? Die Personen erhalten den Text als Nachricht.`)) void runBulk('solution', e.target.value); }}>
            <option value="">Mit Standardlösung lösen …</option>
            {solutions.data?.map((x) => <option key={x.id} value={x.id}>{x.title}{x.site_id && showSite ? ` (${sites.find((s) => s.id === x.site_id)?.name ?? 'andere Dienststelle'})` : ''}</option>)}
          </select>
          {bulkMsg ? (
            <span className="body-s">{bulkMsg.ok} erledigt{bulkMsg.failed.length ? ` · ${bulkMsg.failed.length} nicht möglich (${bulkMsg.failed.map((f) => `${f.number ?? '?'}: ${f.error}`).join('; ')})` : ''}</span>
          ) : null}
          <ErrorBanner error={bulkError} />
        </div>
      ) : null}

      <details className="queue-more" open={extraFilters > 0}>
        <summary><Icon name="filter" size={16} /> Weitere Filter und Sortierung{extraFilters ? <span className="count">{extraFilters}</span> : null}</summary>
        <div className="queue-more-body">

        <label className="sr-only" htmlFor="f-prio">Priorität</label>
        <select id="f-prio" className="select" value={get('priority')} onChange={(e) => update({ priority: e.target.value || null })}>
          <option value="">Alle Prioritäten</option>
          {(['critical', 'high', 'medium', 'low'] as const).map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
        </select>
        <label className="sr-only" htmlFor="f-cat">Kategorie</label>
        <select id="f-cat" className="select" value={get('category')} onChange={(e) => update({ category: e.target.value || null })}>
          <option value="">Alle Kategorien</option>
          {catalog.data?.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <label className="sr-only" htmlFor="f-ass">Bearbeiter/in</label>
        <select id="f-ass" className="select" value={get('assignee')} onChange={(e) => update({ assignee: e.target.value || null })}>
          <option value="">Alle Bearbeitenden</option>
          <option value="me">Mir zugewiesen</option>
          <option value="unassigned">Nicht zugewiesen</option>
          {agents.data?.map((a) => <option key={a.sub} value={a.sub}>{a.display_name}</option>)}
        </select>
        <label className="sr-only" htmlFor="f-sort">Sortierung</label>
        <select id="f-sort" className="select" value={get('sort') || 'priority'} onChange={(e) => update({ sort: e.target.value })}>
          <option value="priority">Nach Priorität</option>
          <option value="due">Nach SLA-Fälligkeit</option>
          <option value="newest">Neueste zuerst</option>
          <option value="oldest">Älteste zuerst</option>
          <option value="updated">Zuletzt aktualisiert</option>
        </select>
        </div>
      </details>

      <ErrorBanner error={list.error} />
      {list.loading ? <ListSkeleton rows={6} /> : list.data && list.data.items.length > 0 ? (
        <div className="stack">
          <div className="list compact">{list.data.items.map((t) => selecting ? (
            <div key={t.id} className={`select-row${selected.has(t.id) ? ' selected' : ''}`}>
              <input type="checkbox" aria-label={`${t.number} auswählen`} checked={selected.has(t.id)} onChange={() => toggle(t.id)} />
              <TicketRow t={t} to={`/support/tickets/${t.id}`} showRequester showSite={showSite} risk={risks.data?.items[t.id]} />
            </div>
          ) : <TicketRow key={t.id} t={t} to={`/support/tickets/${t.id}`} showRequester showSite={showSite} risk={risks.data?.items[t.id]} />)}</div>
          <Pagination page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={(p) => update({ page: String(p) })} />
        </div>
      ) : <EmptyState icon="check" title="Keine Tickets für diese Filter" />}
    </>
  );
}
