import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { Icon } from './Icon';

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
