import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthProvider';
import { Icon } from './Icon';

export interface AccessLock { enabled: boolean; message: string; since: string | null; byName: string | null; defaultMessage: string }

/** Für UHD/Admin: Hinweis, solange das Portal für Mitarbeitende gesperrt ist (alle 2 Minuten geprüft). */
function AccessLockNotice() {
  const { hasRole } = useAuth();
  const [lock, setLock] = useState<AccessLock | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => api.get<AccessLock>('/api/support/access-lock').then((l) => { if (alive) setLock(l); }).catch(() => undefined);
    void load();
    const t = window.setInterval(load, 2 * 60_000);
    const onChange = (e: Event) => setLock((e as CustomEvent<AccessLock>).detail);
    window.addEventListener('srp:access-lock', onChange);
    return () => { alive = false; window.clearInterval(t); window.removeEventListener('srp:access-lock', onChange); };
  }, []);
  if (!lock?.enabled) return null;
  return (
    <div className="announcement tone-error" role="status">
      <Icon name="lock" />
      <div className="grow">
        <strong>Portal für Mitarbeitende gesperrt</strong>
        {lock.since ? ` seit ${new Date(lock.since).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}` : ''}
        {lock.byName ? ` (${lock.byName})` : ''} – nur UHD und Administration können arbeiten.
      </div>
      {hasRole('admin') ? <Link className="btn text small" to="/admin#zugang">Freigeben …</Link> : null}
    </div>
  );
}

export interface Announcement { text: string; level: 'info' | 'warning' | 'critical'; until: string | null; updatedAt: string }

const KEY = 'srp.announcement.dismissed';
const TONE = { info: 'tone-info', warning: 'tone-warning', critical: 'tone-error' } as const;
const ICON = { info: 'info', warning: 'warning', critical: 'warning' } as const;
export const LEVEL_LABEL = { info: 'Information', warning: 'Warnung', critical: 'Störung (nicht ausblendbar)' } as const;

function dismissedId(): string | null {
  try { return window.localStorage.getItem(KEY); } catch { return null; }
}

/** Banner über jeder Seite; alle 5 Minuten aktualisiert. Info/Warnung lassen sich ausblenden, bis der Text geändert wird. */
export function AnnouncementBanner() {
  const { hasRole } = useAuth();
  return <>{hasRole('first-level', 'admin') ? <AccessLockNotice /> : null}<PortalAnnouncement /></>;
}

function PortalAnnouncement() {
  const [a, setA] = useState<Announcement | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(dismissedId);

  useEffect(() => {
    let alive = true;
    const load = () => api.get<{ announcement: Announcement | null }>('/api/announcement')
      .then((r) => { if (alive) setA(r.announcement); }).catch(() => { /* Banner ist optional */ });
    void load();
    const t = window.setInterval(load, 5 * 60_000);
    return () => { alive = false; window.clearInterval(t); };
  }, []);

  if (!a) return null;
  if (a.until && new Date(a.until).getTime() <= Date.now()) return null;
  if (a.level !== 'critical' && dismissed === a.updatedAt) return null;
  return <AnnouncementView a={a} onDismiss={a.level === 'critical' ? undefined : () => {
    try { window.localStorage.setItem(KEY, a.updatedAt); } catch { /* nur für diese Sitzung */ }
    setDismissed(a.updatedAt);
  }} />;
}

export function AnnouncementView({ a, onDismiss }: { a: Pick<Announcement, 'text' | 'level' | 'until'>; onDismiss?: () => void }) {
  return (
    <div className={`announcement ${TONE[a.level]}`} role={a.level === 'info' ? 'status' : 'alert'}>
      <Icon name={ICON[a.level]} />
      <div className="grow">
        {a.text}
        {a.until ? <span className="body-s"> (bis {new Date(a.until).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })})</span> : null}
      </div>
      {onDismiss ? <button type="button" className="icon-btn" aria-label="Hinweis ausblenden" title="Ausblenden" onClick={onDismiss}><Icon name="close" size={18} /></button> : null}
    </div>
  );
}
