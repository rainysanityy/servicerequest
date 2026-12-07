import { useState } from 'react';
import { api } from '../api/client';
import { Icon } from './Icon';
import { Dialog, ErrorBanner, ListSkeleton, useApi, useSnackbar } from './ui';

export interface AccessUser { id: string; name: string; username: string }

/** Zugang einer Person zurücksetzen: temporäres Passwort erzeugen, Zwei-Faktor-App entfernen. */
export function AccessDialog({ user, onClose }: { user: AccessUser; onClose: () => void }) {
  const creds = useApi(() => api.get<{ password: boolean; otp: boolean }>(`/api/support/users/${user.id}/credentials`), [user.id]);
  const [reason, setReason] = useState('');
  const [confirm, setConfirm] = useState<'password' | 'otp' | null>(null);
  const [password, setPassword] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const snack = useSnackbar();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const s = {
    busy, error,
    save: async (fn: () => Promise<unknown>, msg: string, after?: () => void) => {
      setBusy(true); setError(null);
      try { await fn(); snack(msg); after?.(); } catch (e) { setError(e); } finally { setBusy(false); }
    },
  };
  const reasonOk = reason.trim().length >= 3;

  const run = () => {
    if (confirm === 'password') {
      void s.save(async () => {
        const r = await api.post<{ password: string }>(`/api/support/users/${user.id}/password-reset`, { reason });
        setPassword(r.password);
      }, `Temporäres Passwort für ${user.name} gesetzt`, () => { setConfirm(null); creds.reload(); });
    } else if (confirm === 'otp') {
      void s.save(() => api.post(`/api/support/users/${user.id}/otp-reset`, { reason }),
        `Zwei-Faktor-App von ${user.name} zurückgesetzt`, () => { setConfirm(null); creds.reload(); });
    }
  };
  const copy = async () => {
    if (!password) return;
    try { await navigator.clipboard.writeText(password); setCopied(true); } catch { setCopied(false); }
  };

  return (
    <Dialog open title={`Passwort & Zwei-Faktor: ${user.name}`} onClose={onClose}
      actions={confirm ? <>
        <button className="btn text" onClick={() => setConfirm(null)}>Zurück</button>
        <button className="btn danger" disabled={s.busy || !reasonOk} onClick={run}>
          {confirm === 'password' ? 'Passwort zurücksetzen' : 'Zwei-Faktor zurücksetzen'}
        </button>
      </> : <button className="btn filled" onClick={onClose}>Schließen</button>}>
      <ErrorBanner error={creds.error ?? s.error} />
      {password ? (
        <div className="stack">
          <div className="banner tone-warning" role="status"><Icon name="warning" />
            Das Passwort wird nur jetzt angezeigt. Geben Sie es der Person auf sicherem Weg (persönlich oder per Rückruf) – nicht per E-Mail.
          </div>
          <div className="field">
            <label htmlFor="tmp-pw">Temporäres Passwort für <span className="mono">{user.username}</span></label>
            <div className="row">
              <input id="tmp-pw" className="input mono" readOnly value={password} onFocus={(e) => e.currentTarget.select()} />
              <button className="btn tonal" type="button" onClick={() => void copy()}><Icon name={copied ? 'check' : 'list'} size={16} />{copied ? 'Kopiert' : 'Kopieren'}</button>
            </div>
          </div>
          <p className="body-m muted">Beim nächsten Login muss ein eigenes Passwort gewählt werden. Alle bestehenden Sitzungen wurden beendet.</p>
        </div>
      ) : confirm ? (
        <div className="stack">
          <p>
            {confirm === 'password'
              ? <>Für <strong>{user.name}</strong> wird ein zufälliges temporäres Passwort erzeugt. Das bisherige Passwort gilt sofort nicht mehr, alle Sitzungen werden beendet.</>
              : <>Die Zwei-Faktor-App von <strong>{user.name}</strong> wird entfernt (z. B. Handy verloren oder getauscht). Beim nächsten Login richtet die Person sie neu ein.</>}
          </p>
          <div className="banner tone-neutral"><Icon name="info" />Vorher die Identität prüfen, z. B. Rückruf über die Nummer aus dem Telefonverzeichnis.</div>
          <div className="field">
            <label htmlFor="acc-reason">Begründung / Ticketnummer (Pflicht, wird im Audit-Log gespeichert)</label>
            <input id="acc-reason" className="input" maxLength={300} value={reason} autoFocus onChange={(e) => setReason(e.target.value)}
              placeholder="z. B. SR-001234, Rückruf 30.11. 14:40 erfolgt" />
          </div>
        </div>
      ) : (
        <div className="stack">
          {creds.loading ? <ListSkeleton /> : creds.data ? (
            <>
              <div className="row between">
                <span className="row"><Icon name="key" />Passwort {creds.data.password ? <span className="chip tone-success">gesetzt</span> : <span className="chip tone-warning">keins</span>}</span>
                <button className="btn tonal small" onClick={() => { setReason(''); setConfirm('password'); }}><Icon name="refresh" size={16} />Passwort zurücksetzen</button>
              </div>
              <div className="row between">
                <span className="row"><Icon name="verified" />Zwei-Faktor-App {creds.data.otp ? <span className="chip tone-success">eingerichtet</span> : <span className="chip tone-neutral">nicht eingerichtet</span>}</span>
                <button className="btn tonal small" disabled={!creds.data.otp} onClick={() => { setReason(''); setConfirm('otp'); }}><Icon name="undo" size={16} />Zurücksetzen</button>
              </div>
            </>
          ) : null}
        </div>
      )}
    </Dialog>
  );
}
