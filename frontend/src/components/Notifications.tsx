import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import type { AppNotification, NotificationList } from '../api/types';
import { fmtDateTime, fmtRelative } from '../util/format';
import { Flip, Leaving } from '../motion';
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
  remove: (id: string) => void;
  removeAll: () => void;
}
const NotificationCtx = createContext<Ctx>({
  items: [], unread: 0, unreadTickets: new Set(), refresh: () => undefined, markTicketRead: () => undefined, markAllRead: () => undefined,
  remove: () => undefined, removeAll: () => undefined,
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
                new Notification(n.number ? `${n.number} · ${n.message}` : n.message, { body: n.title ?? accountTopic(n.kind), tag: `srp-${n.id}` });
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

  const remove = useCallback((id: string) => {
    setData((d) => {
      const gone = d.items.find((n) => n.id === id);
      const items = d.items.filter((n) => n.id !== id);
      if (!gone || gone.read_at) return { ...d, items };
      const stillUnread = items.some((n) => n.ticket_id === gone.ticket_id && !n.read_at);
      return {
        items,
        unread: Math.max(0, d.unread - 1),
        unreadTicketIds: stillUnread ? d.unreadTicketIds : d.unreadTicketIds.filter((t) => t !== gone.ticket_id),
      };
    });
    api.post('/api/notifications/delete', { ids: [Number(id)] }).then(refresh).catch(refresh);
  }, [refresh]);

  const removeAll = useCallback(() => {
    setData({ items: [], unread: 0, unreadTicketIds: [] });
    api.post('/api/notifications/delete', { all: true }).then(refresh).catch(refresh);
  }, [refresh]);

  const value = useMemo<Ctx>(() => ({
    items: data.items, unread: data.unread, unreadTickets: new Set(data.unreadTicketIds), refresh, markTicketRead, markAllRead, remove, removeAll,
  }), [data, refresh, markTicketRead, markAllRead, remove, removeAll]);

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
    <label className="notif-switch">
      <span className="body-m">Desktop-Hinweise, wenn das Portal im Hintergrund ist</span>
      <input type="checkbox" role="switch" className="switch" checked={on} onChange={() => void toggle()} />
    </label>
  );
}

/** Symbol und Tönung je Art der Meldung – Abschluss, Ablehnung, Rückfrage usw. auf einen Blick. */
function kindIcon(kind: string): { icon: string; tone: string } {
  if (kind === 'status_resolved' || kind === 'solution') return { icon: 'check', tone: 'good' };
  if (kind === 'status_closed') return { icon: 'lock', tone: 'neutral' };
  if (kind === 'status_rejected' || kind === 'approval_rejected' || kind.endsWith('_rejected') || kind.endsWith('_revoked')) return { icon: 'close', tone: 'bad' };
  if (kind === 'status_waiting_for_user') return { icon: 'message_question', tone: 'warn' };
  if (kind === 'status_withdrawn' || kind.endsWith('_withdrawn')) return { icon: 'undo', tone: 'neutral' };
  if (kind.startsWith('approval_') || kind.startsWith('approver_')) return { icon: 'approvals', tone: kind.endsWith('approved') ? 'good' : 'info' };
  if (kind === 'comment' || kind === 'internal_note') return { icon: 'chat', tone: 'info' };
  if (kind === 'assigned' || kind === 'taken') return { icon: 'person', tone: 'info' };
  if (kind === 'sla_warning') return { icon: 'alarm', tone: 'warn' };
  if (kind === 'new_urgent') return { icon: 'flame', tone: 'warn' };
  if (kind === 'merged') return { icon: 'copy', tone: 'neutral' };
  if (kind.startsWith('delegation_')) return { icon: 'group', tone: 'info' };
  if (kind.endsWith('_approved')) return { icon: 'check', tone: 'good' };
  if (kind.startsWith('fleet_')) return { icon: 'car', tone: 'info' };
  if (kind.startsWith('appointment_')) return { icon: 'calendar', tone: 'info' };
  if (kind.startsWith('rooms_')) return { icon: 'door', tone: 'info' };
  if (kind.startsWith('status_')) return { icon: 'refresh', tone: 'info' };
  return { icon: 'notifications', tone: 'info' };
}

/** Zweite Zeile für Meldungen ohne Ticket. */
function accountTopic(kind: string): string {
  if (kind.startsWith('approver_')) return 'Abteilungsleitung';
  if (kind.startsWith('delegation_')) return 'Vertretung für Freigaben';
  if (kind.startsWith('fleet_')) return 'Fahrzeugbuchung';
  if (kind.startsWith('appointment_')) return 'Terminbuchung';
  if (kind.startsWith('rooms_')) return 'Raumbuchung';
  return 'Portal';
}

/** Glocke in der Kopfzeile mit Liste der letzten Meldungen. */
export function NotificationBell() {
  const { items, unread, markTicketRead, markAllRead, remove, removeAll, refresh } = useNotifications();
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
    if (n.ticket_id) {
      markTicketRead(n.ticket_id);
      navigate(`/tickets/${n.ticket_id}`);
    } else {
      if (!n.read_at) api.post('/api/notifications/read', { ids: [Number(n.id)] }).then(refresh).catch(() => undefined);
      navigate(n.link ?? '/');
    }
  };

  return (
    <div ref={ref} className="menu-anchor">
      <button className="icon-btn bell" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        aria-label={unread > 0 ? `Benachrichtigungen, ${unread} ungelesen` : 'Benachrichtigungen'} title="Benachrichtigungen">
        <Icon name="notifications" />
        {unread > 0 ? <span key={unread} className="nav-badge bell-badge" aria-hidden="true">{unread > 99 ? '99+' : unread}</span> : null}
      </button>
      {open ? (
        <Leaving className="menu-pop notif-pop" role="dialog" aria-label="Benachrichtigungen" to="scale(.92)">
          <div className="row between notif-head">
            <span className="title-m">Benachrichtigungen</span>
            <span className="row notif-actions">
              {unread > 0 ? (
                <button className="btn text small" onClick={markAllRead}><Icon name="done_all" size={18} /> Alle gelesen</button>
              ) : null}
              {items.length > 0 ? (
                <button className="btn text small" onClick={removeAll}><Icon name="delete" size={18} /> Alle löschen</button>
              ) : null}
            </span>
          </div>
          {items.length === 0 ? (
            <p className="muted body-m notif-empty">Keine Benachrichtigungen. Hier erscheinen Rückfragen, Statuswechsel (gelöst, abgelehnt, abgeschlossen …), Freigaben, neue Nachrichten zu Ihren Tickets sowie Neuigkeiten zu Ihrer Freischaltung als Abteilungsleitung und zu Vertretungen.</p>
          ) : (
            <Flip as="ul" className="notif-list" items=".notif-row">
              {items.map((n) => (
                <li key={n.id} className="notif-row">
                  <button className={`notif-item ${n.read_at ? '' : 'unread'}`} onClick={() => openItem(n)}>
                    <span className={`notif-kind ${kindIcon(n.kind).tone}`} aria-hidden="true"><Icon name={kindIcon(n.kind).icon} size={16} /><span className="notif-dot" /></span>
                    <span className="stack gap-xs">
                      <span className="body-m notif-msg">{n.read_at ? null : <span className="sr-only">Ungelesen: </span>}{n.message}</span>
                      {n.ticket_id
                        ? <span className="body-s muted"><span className="mono">{n.number}</span> · {n.title}</span>
                        : <span className="body-s muted">{accountTopic(n.kind)}</span>}
                      <time className="body-s muted" dateTime={n.created_at} title={fmtDateTime(n.created_at)}>{fmtRelative(n.created_at)}</time>
                    </span>
                  </button>
                  <button className="icon-btn notif-del" onClick={() => remove(n.id)}
                    aria-label={`Benachrichtigung löschen: ${n.message}`} title="Löschen">
                    <Icon name="close" size={18} />
                  </button>
                </li>
              ))}
            </Flip>
          )}
          <hr />
          <DesktopToggle />
        </Leaving>
      ) : null}
    </div>
  );
}

/** Kleiner Punkt für Tickets mit ungelesenen Meldungen (Listen). */
export function UnreadDot({ ticketId }: { ticketId: string }) {
  const { unreadTickets } = useNotifications();
  return unreadTickets.has(ticketId) ? <span className="unread-dot" title="Neue Aktivität" aria-label="Neue Aktivität" role="img" /> : null;
}
