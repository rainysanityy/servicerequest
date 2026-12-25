import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthProvider';
import { Icon } from './Icon';

export interface AccessLock { enabled: boolean; message: string; since: string | null; byName: string | null; defaultMessage: string; pilot?: boolean }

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
      {hasRole('admin') ? <Link className="btn text small" to="/admin/zugang">Freigeben …</Link> : null}
    </div>
  );
}

export interface Announcement { text: string; level: 'info' | 'warning' | 'critical'; until: string | null; updatedAt: string }

const KEY = 'srp.announcement.dismissed';
const TONE = { info: 'tone-info', warning: 'tone-warning', critical: 'tone-error' } as const;
const ICON = { info: 'info', warning: 'warning', critical: 'warning' } as const;
export const LEVEL_LABEL = { info: 'Information', warning: 'Warnung', critical: 'Störung (nicht ausblendbar)' } as const;

function dismissedIds(): string[] {
  try { return window.localStorage.getItem(KEY)?.split('\n') ?? []; } catch { return []; }
}

/** Banner über jeder Seite; alle 5 Minuten aktualisiert. Info/Warnung lassen sich ausblenden, bis der Text geändert wird. */
export function AnnouncementBanner() {
  const { hasRole } = useAuth();
  return <>{hasRole('first-level', 'admin') ? <AccessLockNotice /> : null}<PortalAnnouncement /></>;
}

export interface Maintenance { id: string; startsAt: string; endsAt: string; message: string; active: boolean; lockAccess: boolean }
const MKEY = 'srp.maintenance.dismissed';
const fmtWin = (iso: string) => new Date(iso).toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

function PortalAnnouncement() {
  const [list, setList] = useState<(Announcement & { site?: string })[]>([]);
  const [m, setM] = useState<Maintenance | null>(null);
  const [dismissed, setDismissed] = useState<string[]>(dismissedIds);
  const [mDismissed, setMDismissed] = useState<string | null>(() => { try { return window.localStorage.getItem(MKEY); } catch { return null; } });

  useEffect(() => {
    let alive = true;
    const load = () => api.get<{ announcement: Announcement | null; siteAnnouncements?: (Announcement & { site: string })[]; maintenance?: Maintenance | null }>('/api/announcement')
      .then((r) => { if (alive) { setList([...(r.announcement ? [r.announcement] : []), ...(r.siteAnnouncements ?? [])]); setM(r.maintenance ?? null); } }).catch(() => { /* Banner ist optional */ });
    void load();
    const t = window.setInterval(load, 5 * 60_000);
    return () => { alive = false; window.clearInterval(t); };
  }, []);

  const idOf = (a: Announcement & { site?: string }) => (a.site ? `${a.site}:${a.updatedAt}` : a.updatedAt);
  const shown = list.filter((a) => !(a.until && new Date(a.until).getTime() <= Date.now()) && !(a.level !== 'critical' && dismissed.includes(idOf(a))));
  const showM = !!m && new Date(m.endsAt).getTime() > Date.now() && (m.active || mDismissed !== m.id);
  return (
    <>
      {showM && m ? (
        <AnnouncementView
          a={{ level: m.active ? 'critical' : 'warning', until: null,
            text: m.active
              ? `Wartungsarbeiten laufen bis ${fmtWin(m.endsAt)} Uhr. ${m.message}`
              : `Geplante Wartung ${fmtWin(m.startsAt)} – ${fmtWin(m.endsAt)} Uhr${m.lockAccess ? ' (Portal in dieser Zeit nicht erreichbar)' : ''}. ${m.message}` }}
          onDismiss={m.active ? undefined : () => { try { window.localStorage.setItem(MKEY, m.id); } catch { /* nur Sitzung */ } setMDismissed(m.id); }} />
      ) : null}
      {shown.map((a) => <AnnouncementView key={a.site ?? ''} a={a} onDismiss={a.level === 'critical' ? undefined : () => {
        // nur Aktuelles merken, damit die Liste nicht wächst
        const next = [...dismissed.filter((id) => list.some((x) => idOf(x) === id)), idOf(a)];
        try { window.localStorage.setItem(KEY, next.join('\n')); } catch { /* nur für diese Sitzung */ }
        setDismissed(next);
      }} />)}
    </>
  );
}

export function AnnouncementView({ a, onDismiss }: { a: Pick<Announcement, 'text' | 'level' | 'until'> & { site?: string }; onDismiss?: () => void }) {
  return (
    <div className={`announcement ${TONE[a.level]}`} role={a.level === 'info' ? 'status' : 'alert'}>
      <Icon name={ICON[a.level]} />
      <div className="grow">
        {a.site ? <strong>{a.site}: </strong> : null}{a.text}
        {a.until ? <span className="body-s"> (bis {new Date(a.until).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })})</span> : null}
      </div>
      {onDismiss ? <button type="button" className="icon-btn" aria-label="Hinweis ausblenden" title="Ausblenden" onClick={onDismiss}><Icon name="close" size={18} /></button> : null}
    </div>
  );
}
