import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { api } from '../api/client';
import { Icon } from './Icon';
import { Dialog, ErrorBanner, useSnackbar } from './ui';

type Mood = 'good' | 'neutral' | 'bad';
const MOODS: { value: Mood; label: string; icon: string }[] = [
  { value: 'good', label: 'Gut', icon: 'check' },
  { value: 'neutral', label: 'Geht so', icon: 'info' },
  { value: 'bad', label: 'Hat gestört', icon: 'warning' },
];

/**
 * „Feedback zum Portal“ – Rückmeldung zum Portal selbst (nicht zu einem Ticket), vor allem im Pilotbetrieb.
 * variant="rail": unten in der Seitenleiste; variant="menu": im Kontomenü (mobile Ansicht).
 */
export function PortalFeedback({ variant = 'rail' }: { variant?: 'rail' | 'menu' }) {
  const [open, setOpen] = useState(false);
  const [mood, setMood] = useState<Mood | null>(null);
  const [message, setMessage] = useState('');
  const [anonymous, setAnonymous] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const snack = useSnackbar();
  const { pathname } = useLocation();

  const close = () => { setOpen(false); setError(null); };
  const send = async () => {
    if (!mood) return;
    setBusy(true); setError(null);
    try {
      const page = /^\/[A-Za-z0-9/_.-]{0,120}$/.test(pathname) ? pathname : undefined;
      await api.post('/api/portal-feedback', { mood, message: message.trim(), anonymous, ...(page ? { page } : {}) });
      snack('Danke für Ihr Feedback!', { kind: 'sent', title: 'Danke für Ihr Feedback!' });
      setMood(null); setMessage(''); setAnonymous(false); setOpen(false);
    } catch (e) { setError(e); } finally { setBusy(false); }
  };

  return (
    <>
      {variant === 'rail' ? (
        <button type="button" className="nav-item whats-new-rail no-print" onClick={() => setOpen(true)} aria-haspopup="dialog" title="Feedback zum Portal">
          <span className="indicator"><Icon name="chat" size={18} /></span>
          <span>Feedback</span>
        </button>
      ) : (
        <button type="button" className="menu-item menu-only-mobile" role="menuitem" onClick={() => setOpen(true)} aria-haspopup="dialog">
          <Icon name="chat" /> Feedback zum Portal
        </button>
      )}
      <Dialog open={open} title="Feedback zum Portal" onClose={close}
        actions={<>
          <button className="btn text" onClick={close}>Abbrechen</button>
          <button className="btn filled" disabled={busy || !mood || message.trim().length < 3} onClick={() => void send()}><Icon name="send" size={18} /> Senden</button>
        </>}>
        <ErrorBanner error={error} />
        <p className="body-m muted">Was funktioniert gut, was stört, was fehlt? Ihre Rückmeldung geht an die Portal-Administration – für Anliegen an den IT-Support stellen Sie bitte eine Anfrage.</p>
        <div className="segmented mood-select" role="group" aria-label="Wie ist Ihr Eindruck?">
          {MOODS.map((m) => (
            <button key={m.value} type="button" data-mood={m.value} aria-pressed={mood === m.value} onClick={() => setMood(m.value)}><Icon name={m.icon} size={16} />{m.label}</button>
          ))}
        </div>
        <div className="field">
          <label htmlFor="pf-msg">Ihre Rückmeldung</label>
          <textarea id="pf-msg" className="textarea" rows={4} maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)}
            placeholder="z. B. Den Antrag für VPN habe ich nicht gefunden – ich hätte ihn unter „Zugänge“ gesucht." />
          <span className="supporting">{message.length}/2000 · Die aktuelle Seite wird mitgeschickt.</span>
        </div>
        <label className="checkbox"><input type="checkbox" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} /> Ohne meinen Namen senden (dann sind keine Rückfragen möglich)</label>
      </Dialog>
    </>
  );
}
