import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthProvider';
import { accountUrl, logout } from '../auth/keycloak';
import { OMARCHY_PALETTES, SEEDS, useTheme, type Look, type SchemeVariant, type ThemeMode } from '../theme/ThemeProvider';
import { initials, ROLE_LABEL } from '../util/format';
import { ExpressiveShape, Icon } from './Icon';
import { PortalFeedback } from './PortalFeedback';
import { WhatsNew } from './WhatsNew';
import { AnnouncementBanner } from './Announcement';
import { Assistant, openAssistant } from './Assistant';
import { NotificationBell, NotificationsProvider, useNotifications } from './Notifications';

interface NavEntry { to: string; label: string; icon: string; end?: boolean; badge?: number }

function useNav(): NavEntry[] {
  const { hasRole } = useAuth();
  const { pathname } = useLocation();
  // Offene Freigaben (als Vorgesetzte/r) – bei jedem Seitenwechsel aktualisiert
  const [approvals, setApprovals] = useState(0);
  const [approverRequests, setApproverRequests] = useState(0);
  const { unread } = useNotifications();
  useEffect(() => {
    let alive = true;
    api.get<{ approvals_pending?: string; approver_requests?: string }>('/api/tickets/summary')
      .then((r) => { if (alive) { setApprovals(Number(r.approvals_pending ?? 0)); setApproverRequests(Number(r.approver_requests ?? 0)); } })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [pathname, unread]);
  const items: NavEntry[] = [
    { to: '/', label: 'Start', icon: 'home', end: true },
    { to: '/katalog', label: 'Katalog', icon: 'category' },
    { to: '/tickets', label: 'Meine Tickets', icon: 'list' },
    { to: '/statistik', label: 'Statistik', icon: 'chart' },
  ];
  if (approvals > 0 || pathname.startsWith('/freigaben')) items.splice(3, 0, { to: '/freigaben', label: 'Freigaben', icon: 'verified', badge: approvals });
  if (hasRole('first-level', 'admin')) {
    items.push({ to: '/support', label: 'Support', icon: 'support' });
    items.push({ to: '/konten', label: 'Konten', icon: 'key', badge: approverRequests });
  }
  if (hasRole('admin')) items.push({ to: '/admin', label: 'Admin', icon: 'admin' });
  return items;
}

function NavItems({ items }: { items: NavEntry[] }) {
  return (
    <>
      {items.map((i) => (
        // NavLink setzt aria-current="page" automatisch
        <NavLink key={i.to} to={i.to} end={i.end} className="nav-item">
          <span className="indicator"><Icon name={i.icon} />{i.badge ? <span className="nav-badge" aria-label={`${i.badge} offen`}>{i.badge}</span> : null}</span>
          <span>{i.label}</span>
        </NavLink>
      ))}
    </>
  );
}

const MODES: { value: ThemeMode; label: string; icon: string }[] = [
  { value: 'light', label: 'Hell', icon: 'light' },
  { value: 'dark', label: 'Dunkel', icon: 'dark' },
  { value: 'system', label: 'System', icon: 'auto' },
];
const VARIANTS: { value: SchemeVariant; label: string }[] = [
  { value: 'vibrant', label: 'Lebendig' },
  { value: 'expressive', label: 'Expressiv' },
  { value: 'tonal', label: 'Ruhig' },
];

const LOOKS: { value: Look; label: string }[] = [
  { value: 'prism', label: 'Prism' },
  { value: 'material', label: 'Material 3' },
  { value: 'omarchy', label: 'Omarchy' },
  { value: 'nothing', label: 'Nothing' },
];

function ThemeToggle() {
  const { mode, setMode, resolved } = useTheme();
  const next: ThemeMode = mode === 'light' ? 'dark' : mode === 'dark' ? 'system' : 'light';
  const current = MODES.find((m) => m.value === mode)!;
  return (
    <button className="icon-btn" onClick={() => setMode(next)}
      aria-label={`Farbmodus: ${current.label} (aktiv: ${resolved === 'dark' ? 'dunkel' : 'hell'}). Wechseln zu ${MODES.find((m) => m.value === next)!.label}`}
      title={`Farbmodus: ${current.label}`}>
      <Icon name={current.icon} />
    </button>
  );
}

function UserMenu() {
  const { me } = useAuth();
  const { mode, setMode, resolved, seed, setSeed, variant, setVariant, look, setLook, palette, setPalette } = useTheme();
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
        <div className="menu-pop" role="menu">
          <div className="stack">
            <div className="menu-head">
              <div className="title-m">{me.name}</div>
              <div className="body-s muted">{me.email ?? me.username}</div>
              <div className="row menu-roles">
                {me.roles.map((r) => <span key={r} className="chip tone-secondary">{ROLE_LABEL[r] ?? r}</span>)}
              </div>
            </div>
          </div>
          <hr />
          <div className="menu-section">
            <div className="label-m muted">Stil</div>
            <div className="segmented" role="group" aria-label="Stil">
              {LOOKS.map((l) => (
                <button key={l.value} type="button" aria-pressed={look === l.value} onClick={() => setLook(l.value)}>{l.label}</button>
              ))}
            </div>
            <div className="label-m muted">Darstellung</div>
            <div className="segmented" role="group" aria-label="Farbmodus">
              {MODES.map((m) => (
                <button key={m.value} type="button" aria-pressed={mode === m.value} onClick={() => setMode(m.value)}>
                  <Icon name={m.icon} size={18} />{m.label}
                </button>
              ))}
            </div>
            {look === 'omarchy' ? (
              <>
                <div className="label-m muted">Omarchy-Theme</div>
                <div className="row" role="group" aria-label="Omarchy-Theme">
                  {OMARCHY_PALETTES.map((p) => {
                    const label = `${p.dark.label} / ${p.light.label}`;
                    return (
                      <button key={p.id} type="button" className={`swatch swatch-omarchy-${p.id}`} aria-pressed={palette === p.id}
                        aria-label={resolved === 'dark' ? p.dark.label : p.light.label} title={label} onClick={() => setPalette(p.id)} />
                    );
                  })}
                </div>
              </>
            ) : look === 'material' ? (
              <>
                <div className="label-m muted">Farbpalette</div>
                <div className="row" role="group" aria-label="Farbpalette">
                  {SEEDS.map((s) => (
                    <button key={s.id} type="button" className={`swatch swatch-${s.id}`} aria-pressed={seed === s.hex}
                      aria-label={s.label} title={s.label} onClick={() => setSeed(s.hex)} />
                  ))}
                </div>
                <div className="label-m muted">Farbschema</div>
                <div className="segmented" role="group" aria-label="Farbschema">
                  {VARIANTS.map((v) => (
                    <button key={v.value} type="button" aria-pressed={variant === v.value} onClick={() => setVariant(v.value)}>{v.label}</button>
                  ))}
                </div>
              </>
            ) : look === 'prism' ? (
              <p className="body-s muted">Standard: ruhige Graustufen mit Indigo-Akzent – hell oder dunkel nach „Darstellung“.</p>
            ) : (
              <p className="body-s muted">Schwarz-Weiß mit rotem Akzent und Punktmatrix-Schrift – hell oder dunkel nach „Darstellung“.</p>
            )}
          </div>
          <hr />
          <WhatsNew variant="menu" />
          <PortalFeedback variant="menu" />
          <Link className="menu-item" role="menuitem" to="/freigaben" onClick={() => setOpen(false)}>
            <Icon name="verified" /> Freigaben &amp; Vertretung
          </Link>
          <a className="menu-item" role="menuitem" href={accountUrl()} rel="noopener noreferrer">
            <Icon name="person" /> Konto & Sicherheit (Keycloak)
          </a>
          <button className="menu-item" role="menuitem" onClick={logout}>
            <Icon name="logout" /> Abmelden
          </button>
        </div>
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
  return <NotificationsProvider><Shell>{children}</Shell></NotificationsProvider>;
}

function Shell({ children }: { children: ReactNode }) {
  const items = useNav();
  const location = useLocation();
  const mainRef = useRef<HTMLElement>(null);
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
        <WhatsNew variant="rail" />
        <PortalFeedback variant="rail" />
      </nav>
      <div className="main">
        <header className="top-bar">
          <Link to="/" className="brand" aria-label="IT-Service-Portal Startseite">
            <span className="brand-mark"><ExpressiveShape lobes={8} depth={0.07} /></span>
            <span>IT-Service-Portal</span>
          </Link>
          <CommandBar />
          <span className="grow" />
          <NotificationBell />
          <ThemeToggle />
          <UserMenu />
        </header>
        <main id="main" ref={mainRef} tabIndex={-1} className="content">
          <AnnouncementBanner />
          {children}
        </main>
      </div>
      <Link to="/katalog" className="fab extended fab-mobile" aria-label="Neue Anfrage erstellen">
        <Icon name="add" /> Neue Anfrage
      </Link>
      <nav className="nav-bar" aria-label="Hauptnavigation (mobil)">
        <NavItems items={items} />
      </nav>
      <Assistant />
    </div>
  );
}
