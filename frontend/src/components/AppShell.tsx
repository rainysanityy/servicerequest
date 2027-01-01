import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigationType } from 'react-router-dom';
import { api } from '../api/client';
import type { ModuleStates, NavId } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { accountUrl, logout } from '../auth/keycloak';
import { Leaving, PageMotion } from '../motion';
import { startMotion } from '../motion/motion';
import { useTheme, type ThemeMode } from '../theme/ThemeProvider';
import { initials, ROLE_LABEL } from '../util/format';
import { NAV } from '../util/modules';
import { ExpressiveShape, Icon } from './Icon';
import { PortalFeedback } from './PortalFeedback';
import { WhatsNew } from './WhatsNew';
import { AnnouncementBanner } from './Announcement';
import { Assistant, openAssistant } from './Assistant';
import { EasterEgg } from './EasterEgg';
import { ModulesProvider, useAreas, useModules } from './Modules';
import { NotificationBell, NotificationsProvider, useNotifications } from './Notifications';

interface NavEntry { to: string; label: string; icon: string; end?: boolean; badge?: number }

/** Punkte der Seitenleiste; hidden = von der Administration ausgeblendet, diese stehen im Kontomenü */
function useNav(): { items: NavEntry[]; hidden: NavEntry[] } {
  const { hasRole } = useAuth();
  const { pathname } = useLocation();
  // Offene Freigaben (als Vorgesetzte/r) – bei jedem Seitenwechsel aktualisiert
  const [approvals, setApprovals] = useState(0);
  const [approverRequests, setApproverRequests] = useState(0);
  const { unread } = useNotifications();
  const { level, inSidebar, navHidden, setStates } = useModules();
  const areas = useAreas();
  useEffect(() => {
    let alive = true;
    api.get<{ approvals_pending?: string; approver_requests?: string; modules?: ModuleStates }>('/api/tickets/summary')
      .then((r) => { if (alive) { if (r.modules) setStates(r.modules); setApprovals(Number(r.approvals_pending ?? 0)); setApproverRequests(Number(r.approver_requests ?? 0)); } })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [pathname, unread, setStates]);
  const items: NavEntry[] = [], hidden: NavEntry[] = [];
  const add = (id: NavId, badge?: number) => {
    const n = NAV.find((x) => x.id === id)!;
    (navHidden(id) ? hidden : items).push({ to: n.to!, label: n.title, icon: n.icon, end: n.to === '/', badge });
  };
  add('start');
  add('catalog');
  add('tickets');
  if (approvals > 0 || pathname.startsWith('/freigaben')) add('approvals', approvals);
  items.push(...areas.filter((a) => inSidebar(a.id)).map((a) => ({ to: a.to, label: a.title, icon: a.icon })));
  if (level('links') !== 'off') add('links');
  if (level('stats') !== 'off') add('stats');
  if (hasRole('first-level', 'admin')) {
    add('support');
    add('accounts', approverRequests);
  }
  if (hasRole('admin')) items.push({ to: '/admin', label: 'Admin', icon: 'settings' });
  return { items, hidden };
}

/** Der Antrag gehört zum Katalog: die Markierung bleibt dort stehen, statt beim Öffnen zu verschwinden. */
const isHere = (i: NavEntry, path: string) => path === i.to || (!i.end && path.startsWith(`${i.to}/`)) || (i.to === '/katalog' && path.startsWith('/anfrage/'));

function NavItems({ items }: { items: NavEntry[] }) {
  const { pathname } = useLocation();
  return (
    <>
      {items.map((i) => (
        <Link key={i.to} to={i.to} className="nav-item" aria-current={isHere(i, pathname) ? 'page' : undefined}>
          <span className="indicator"><Icon name={i.icon} />{i.badge ? <span className="nav-badge" aria-label={`${i.badge} offen`}>{i.badge}</span> : null}</span>
          <span>{i.label}</span>
        </Link>
      ))}
    </>
  );
}

/**
 * Untere Leiste am Handy. UHD und Administration haben mehr Punkte, als nebeneinander passen: Die Leiste lässt sich
 * dann seitlich schieben, der Rand blendet aus, solange dort noch Punkte folgen, und der aktive Punkt rückt ins Bild.
 */
function MobileNav({ items, path }: { items: NavEntry[]; path: string }) {
  const ref = useRef<HTMLElement>(null);
  const [more, setMore] = useState<'none' | 'left' | 'right' | 'both'>('none');
  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const left = el.scrollLeft > 4, right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setMore(left && right ? 'both' : left ? 'left' : right ? 'right' : 'none');
  }, []);
  useEffect(() => {
    const el = ref.current;
    const active = el?.querySelector<HTMLElement>('[aria-current="page"]');
    if (el && active) el.scrollLeft = active.offsetLeft - (el.clientWidth - active.offsetWidth) / 2;
    measure();
  }, [path, items.length, measure]);
  useEffect(() => {
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [measure]);
  return (
    <nav ref={ref} className="nav-bar" data-more={more} onScroll={measure} aria-label="Hauptnavigation (mobil)">
      <NavItems items={items} />
    </nav>
  );
}

const MODES: { value: ThemeMode; label: string; icon: string }[] = [
  { value: 'system', label: 'Automatisch', icon: 'auto' },
  { value: 'light', label: 'Hell', icon: 'light' },
  { value: 'dark', label: 'Dunkel', icon: 'dark' },
];

/** Ein Klick wechselt zum jeweils anderen Bild, der nächste zurück zu „Automatisch“ (folgt dem Betriebssystem). */
function ThemeToggle() {
  const { mode, setMode, resolved } = useTheme();
  const next: ThemeMode = mode !== 'system' ? 'system' : resolved === 'dark' ? 'light' : 'dark';
  const current = MODES.find((m) => m.value === mode)!;
  return (
    <button className="icon-btn" onClick={() => setMode(next)}
      aria-label={`Farbmodus: ${current.label} (aktiv: ${resolved === 'dark' ? 'dunkel' : 'hell'}). Wechseln zu ${MODES.find((m) => m.value === next)!.label}`}
      title={`Farbmodus: ${current.label}`}>
      <Icon key={mode} name={current.icon} />
    </button>
  );
}

function EffectSwitch({ label, on, set, disabled }: { label: string; on: boolean; set: (on: boolean) => void; disabled?: boolean }) {
  return (
    <label className="row between effect-switch" title={disabled ? 'Braucht den Blur-Effekt' : undefined}>
      <span className="body-m">{label}</span>
      <input type="checkbox" role="switch" className="switch" checked={on} disabled={disabled} onChange={(e) => set(e.target.checked)} />
    </label>
  );
}

function UserMenu({ hidden }: { hidden: NavEntry[] }) {
  const { me } = useAuth();
  const { level, named, navHidden } = useModules();
  // Freigaben haben unten im Menü ohnehin einen festen Platz
  const pages = hidden.filter((i) => i.to !== '/freigaben');
  const areas = useAreas();
  const { mode, setMode, blur, setBlur, acrylic, setAcrylic, grain, setGrain } = useTheme();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, []);
  return (
    <div ref={ref} className="menu-anchor">
      <button className="avatar tone-tertiary icon-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        aria-label={`Benutzermenü für ${me.name}`}>
        {initials(me.name)}
      </button>
      {open ? (
        <Leaving className="menu-pop" role="menu" to="scale(.92)">
          <div className="stack">
            <div className="menu-head">
              <div className="title-m">{me.name}</div>
              <div className="body-s muted">{me.email ?? me.username}</div>
              <div className="row menu-roles">
                {me.roles.map((r) => <span key={r} className="chip tone-secondary">{ROLE_LABEL[r] ?? r}</span>)}
                {me.roles.includes('admin') ? null : areas.map((a) => (named(a.id) ? <span key={a.id} className="chip tone-secondary">{a.role.name}</span> : null))}
              </div>
            </div>
          </div>
          <hr />
          <div className="menu-section">
            <div className="label-m muted">Darstellung</div>
            <div className="segmented" role="group" aria-label="Farbmodus">
              {MODES.map((m) => (
                <button key={m.value} type="button" aria-pressed={mode === m.value} onClick={() => setMode(m.value)}>
                  <Icon name={m.icon} size={18} />{m.label}
                </button>
              ))}
            </div>
            <div>
              <EffectSwitch label="Blur-Effekt" on={blur} set={setBlur} />
              <EffectSwitch label="Acryl-Effekt" on={acrylic} set={setAcrylic} disabled={!blur} />
              <EffectSwitch label="Körnung" on={grain} set={setGrain} />
            </div>
          </div>
          <hr />
          {pages.map((i) => (
            <Link key={i.to} className="menu-item" role="menuitem" to={i.to} onClick={() => setOpen(false)}>
              <Icon name={i.icon} /> {i.label}{i.badge ? <span className="chip tone-primary chip-inline" aria-label={`${i.badge} offen`}>{i.badge}</span> : null}
            </Link>
          ))}
          {pages.length ? <hr /> : null}
          {level('assistant') !== 'off' ? (
            <button type="button" className="menu-item menu-only-mobile" role="menuitem" onClick={openAssistant} aria-haspopup="dialog">
              <Icon name="assistant" /> Hilfe-Assistent
            </button>
          ) : null}
          <WhatsNew variant="menu" always={navHidden('news')} />
          {level('feedback') !== 'off' ? <PortalFeedback variant="menu" /> : null}
          <Link className="menu-item" role="menuitem" to="/freigaben" onClick={() => setOpen(false)}>
            <Icon name="verified" /> Freigaben &amp; Vertretung
          </Link>
          <a className="menu-item" role="menuitem" href={accountUrl()} rel="noopener noreferrer">
            <Icon name="person" /> Konto & Sicherheit (Keycloak)
          </a>
          <button className="menu-item" role="menuitem" onClick={logout}>
            <Icon name="logout" /> Abmelden
          </button>
        </Leaving>
      ) : null}
    </div>
  );
}

/** Suchfeld in der Kopfleiste: öffnet den Hilfe-Assistenten (auch per Strg+K / ⌘K von überall). */
function CommandBar() {
  const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        openAssistant();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <button type="button" className="cmd-bar no-print" onClick={openAssistant}
      aria-label={`Suchen oder Problem beschreiben (${mac ? '⌘K' : 'Strg+K'})`}>
      <Icon name="search" size={18} />
      <span className="cmd-bar-text">Suchen oder Problem beschreiben …</span>
      <kbd className="cmd-bar-kbd" aria-hidden="true">{mac ? '⌘K' : 'Strg K'}</kbd>
    </button>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  return <NotificationsProvider><ModulesProvider><Shell>{children}</Shell></ModulesProvider></NotificationsProvider>;
}

function Shell({ children }: { children: ReactNode }) {
  const { items, hidden } = useNav();
  const { level, navHidden } = useModules();
  const assistant = level('assistant') !== 'off';
  const location = useLocation();
  const back = useNavigationType() === 'POP';
  const mainRef = useRef<HTMLElement>(null);
  useEffect(startMotion, []);
  useEffect(() => {
    window.scrollTo({ top: 0 });
    mainRef.current?.focus({ preventScroll: true });
  }, [location.pathname]);

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">Zum Inhalt springen</a>
      <nav className="nav-rail" aria-label="Hauptnavigation">
        <Link to="/katalog" className="fab" aria-label="Neue Anfrage erstellen" title="Neue Anfrage">
          <Icon name="add" />
        </Link>
        <NavItems items={items} />
        <div className="nav-spacer" />
        {navHidden('news') ? null : <WhatsNew variant="rail" />}
        {level('feedback') !== 'off' ? <PortalFeedback variant="rail" /> : null}
      </nav>
      <div className="main">
        <header className="top-bar">
          <Link to="/" className="brand" aria-label="IT-Service-Portal Startseite">
            <span className="brand-mark"><ExpressiveShape lobes={8} depth={0.07} /></span>
            <span>IT-Service-Portal</span>
          </Link>
          {assistant ? <CommandBar /> : null}
          <span className="grow" />
          <NotificationBell />
          <ThemeToggle />
          <UserMenu hidden={hidden} />
        </header>
        <main id="main" ref={mainRef} tabIndex={-1} className="content">
          <AnnouncementBanner />
          <PageMotion path={location.pathname} back={back} nav={items.map((i) => i.to)}>{children}</PageMotion>
        </main>
      </div>
      <Link to="/katalog" className="fab extended fab-mobile" aria-label="Neue Anfrage erstellen">
        <Icon name="add" /> Neue Anfrage
      </Link>
      {items.length ? <MobileNav items={items} path={location.pathname} /> : null}
      {assistant ? <Assistant /> : null}
      <EasterEgg />
    </div>
  );
}
