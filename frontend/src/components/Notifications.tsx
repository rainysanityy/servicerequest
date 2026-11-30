import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import type { AppNotification, NotificationList } from '../api/types';
import { fmtDateTime, fmtRelative } from '../util/format';
import { Icon } from './Icon';

/**
 * Benachrichtigungen im Portal: Glocke mit Zähler in der Kopfzeile, Liste der letzten Meldungen,
 * "ungelesen"-Punkte an Tickets. Abgefragt wird jede Minute, beim Seitenwechsel und wenn das
 * Fenster wieder in den Vordergrund kommt. Optional zusätzlich als Desktop-Hinweis des Browsers.
 */
const POLL_MS = 60_000;
const DESKTOP_KEY = 'srp.desktopNotifications';

interface Ctx {
  items: AppNotification[];
  unread: number;
  unreadTickets: Set<string>;
  refresh: () => void;
  markTicketRead: (ticketId: string) => void;
  markAllRead: () => void;
}
const NotificationCtx = createContext<Ctx>({
  items: [], unread: 0, unreadTickets: new Set(), refresh: () => undefined, markTicketRead: () => undefined, markAllRead: () => undefined,
});
export const useNotifications = () => useContext(NotificationCtx);

function desktopEnabled(): boolean {
  try {
    return 'Notification' in window && Notification.permission === 'granted' && localStorage.getItem(DESKTOP_KEY) === 'on';
  } catch {
    return false;
  }
}

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<NotificationList>({ items: [], unread: 0, unreadTicketIds: [] });
  const seen = useRef<Set<string> | null>(null); // bereits bekannte Meldungen (für Desktop-Hinweise)
  const { pathname } = useLocation();

  const refresh = useCallback(() => {
    api.get<NotificationList>('/api/notifications', { limit: 30 })
      .then((d) => {
        if (seen.current && desktopEnabled() && document.visibilityState === 'hidden') {
          for (const n of d.items) {
            if (!n.read_at && !seen.current.has(n.id)) {
              try {
                new Notification(`${n.number} · ${n.message}`, { body: n.title, tag: `srp-${n.id}` });
              } catch { /* z. B. nicht unterstützt */ }
            }
          }
        }
        seen.current = new Set(d.items.map((n) => n.id));
        setData(d);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => { refresh(); }, [refresh, pathname]);
  useEffect(() => {
    const timer = window.setInterval(refresh, POLL_MS);
    const onVis = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onVis); };
  }, [refresh]);

  // Zähler im Browser-Tab, z. B. "(3) IT-Service-Portal"
  useEffect(() => {
    const base = document.title.replace(/^\(\d+\)\s*/, '');
    document.title = data.unread > 0 ? `(${data.unread}) ${base}` : base;
  }, [data.unread]);

  const markTicketRead = useCallback((ticketId: string) => {
    setData((d) => {
      if (!d.unreadTicketIds.includes(ticketId)) return d;
      const now = new Date().toISOString();
      const items = d.items.map((n) => (n.ticket_id === ticketId && !n.read_at ? { ...n, read_at: now } : n));
      const unreadTicketIds = d.unreadTicketIds.filter((t) => t !== ticketId);
      return { items, unreadTicketIds, unread: Math.max(0, d.unread - (d.items.filter((n) => n.ticket_id === ticketId && !n.read_at).length || 1)) };
    });
    api.post('/api/notifications/read', { ticketId }).then(refresh).catch(() => undefined);
  }, [refresh]);

  const markAllRead = useCallback(() => {
    const now = new Date().toISOString();
    setData((d) => ({ items: d.items.map((n) => (n.read_at ? n : { ...n, read_at: now })), unread: 0, unreadTicketIds: [] }));
    api.post('/api/notifications/read', { all: true }).catch(() => undefined);
  }, []);

  const value = useMemo<Ctx>(() => ({
    items: data.items, unread: data.unread, unreadTickets: new Set(data.unreadTicketIds), refresh, markTicketRead, markAllRead,
  }), [data, refresh, markTicketRead, markAllRead]);

  return <NotificationCtx.Provider value={value}>{children}</NotificationCtx.Provider>;
}

function DesktopToggle() {
  const supported = typeof window !== 'undefined' && 'Notification' in window;
  const [on, setOn] = useState(desktopEnabled());
  if (!supported) return null;
  if (Notification.permission === 'denied') {
    return <p className="body-s muted notif-foot">Desktop-Hinweise sind im Browser blockiert.</p>;
  }
  const toggle = async () => {
    try {
      if (on) {
        localStorage.setItem(DESKTOP_KEY, 'off');
        setOn(false);
        return;
      }
      const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
      if (perm === 'granted') {
        localStorage.setItem(DESKTOP_KEY, 'on');
        setOn(true);
      }
    } catch { /* Speicher/Berechtigung nicht verfügbar */ }
  };
  return (
    <label className="checkbox notif-foot">
      <input type="checkbox" className="switch" checked={on} onChange={() => void toggle()} />
      Desktop-Hinweise, wenn das Portal im Hintergrund ist
    </label>
  );
}

/** Glocke in der Kopfzeile mit Liste der letzten Meldungen. */
export function NotificationBell() {
  const { items, unread, markTicketRead, markAllRead, refresh } = useNotifications();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (!open) return;
    refresh();
    const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open, refresh]);

  const openItem = (n: AppNotification) => {
    setOpen(false);
    markTicketRead(n.ticket_id);
    navigate(`/tickets/${n.ticket_id}`);
  };

  return (
    <div ref={ref} className="menu-anchor">
      <button className="icon-btn bell" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        aria-label={unread > 0 ? `Benachrichtigungen, ${unread} ungelesen` : 'Benachrichtigungen'} title="Benachrichtigungen">
        <Icon name="notifications" />
        {unread > 0 ? <span className="nav-badge bell-badge" aria-hidden="true">{unread > 99 ? '99+' : unread}</span> : null}
      </button>
      {open ? (
        <div className="menu-pop notif-pop" role="dialog" aria-label="Benachrichtigungen">
          <div className="row between notif-head">
            <span className="title-m">Benachrichtigungen</span>
            {unread > 0 ? (
              <button className="btn text small" onClick={markAllRead}><Icon name="done_all" size={18} /> Alle gelesen</button>
            ) : null}
          </div>
          {items.length === 0 ? (
            <p className="muted body-m notif-empty">Keine Benachrichtigungen. Hier erscheinen Rückfragen, Statuswechsel, Freigaben und neue Nachrichten zu Ihren Tickets.</p>
          ) : (
            <ul className="notif-list">
              {items.map((n) => (
                <li key={n.id}>
                  <button className={`notif-item ${n.read_at ? '' : 'unread'}`} onClick={() => openItem(n)}>
                    <span className="notif-dot" aria-hidden="true" />
                    <span className="stack gap-xs">
                      <span className="body-m notif-msg">{n.read_at ? null : <span className="sr-only">Ungelesen: </span>}{n.message}</span>
                      <span className="body-s muted"><span className="mono">{n.number}</span> · {n.title}</span>
                      <time className="body-s muted" dateTime={n.created_at} title={fmtDateTime(n.created_at)}>{fmtRelative(n.created_at)}</time>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <hr />
          <DesktopToggle />
        </div>
      ) : null}
    </div>
  );
}

/** Kleiner Punkt für Tickets mit ungelesenen Meldungen (Listen). */
export function UnreadDot({ ticketId }: { ticketId: string }) {
  const { unreadTickets } = useNotifications();
  return unreadTickets.has(ticketId) ? <span className="unread-dot" title="Neue Aktivität" aria-label="Neue Aktivität" role="img" /> : null;
}
