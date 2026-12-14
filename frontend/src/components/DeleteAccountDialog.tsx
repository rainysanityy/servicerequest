import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import { Icon } from './Icon';
import { Dialog, ErrorBanner, useSaver } from './ui';

export interface DeleteAccountUser { id: string; name: string; username: string }

/**
 * Konto endgültig löschen (nur Administration): Begründung Pflicht, Bestätigung durch Eingabe des Benutzernamens.
 * Genutzt unter Administration → Benutzer & Rollen und unter Konten.
 */
export function DeleteAccountDialog({ user, onClose, onDeleted }: { user: DeleteAccountUser; onClose: () => void; onDeleted: () => void }) {
  const [reason, setReason] = useState('');
  const [confirmName, setConfirmName] = useState('');
  const s = useSaver();
  const reasonOk = reason.trim().length >= 3;
  const nameOk = confirmName.trim().toLowerCase() === user.username.toLowerCase();
  const ok = reasonOk && nameOk;
  // Fehler direkt über dem Knopf anzeigen und ins Bild holen – oben im Fenster wurde er auf kleinen Bildschirmen übersehen
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (s.error) errorRef.current?.scrollIntoView?.({ block: 'nearest' }); }, [s.error]);
  return (
    <Dialog open title="Konto löschen" onClose={onClose}
      actions={<>
        <button className="btn text" onClick={onClose}>Abbrechen</button>
        <button className="btn danger" disabled={s.busy || !ok}
          onClick={() => void s.save(
            () => api.post(`/api/admin/users/${user.id}/delete`, { reason, confirmUsername: confirmName }),
            `Konto ${user.username} gelöscht`,
            onDeleted,
          )}>Endgültig löschen</button>
      </>}>
      <div className="stack">
        <div className="banner tone-error" role="alert"><Icon name="warning" />
          <div>Das Konto <strong>{user.name}</strong> (<span className="mono">{user.username}</span>) wird in Keycloak endgültig gelöscht. Das lässt sich nicht rückgängig machen – die Person kann sich danach nicht mehr anmelden und müsste sich neu registrieren.</div>
        </div>
        <p className="body-m muted">Tickets und Audit-Log der Person bleiben als Nachweis erhalten. Wenn das Konto nur vorübergehend nicht genutzt werden soll, ist <strong>Sperren</strong> die bessere Wahl.</p>
        <div className="field">
          <label htmlFor="d-reason">Begründung / Ticketnummer (Pflicht, wird im Audit-Log gespeichert)</label>
          <input id="d-reason" className="input" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="z. B. SR-001234, Ausscheiden zum 30.11." />
        </div>
        <div className="field">
          <label htmlFor="d-confirm">Zur Bestätigung den Benutzernamen <span className="mono">{user.username}</span> eingeben</label>
          <input id="d-confirm" className="input mono" autoComplete="off" value={confirmName} onChange={(e) => setConfirmName(e.target.value)}
            aria-describedby="d-hint" />
        </div>
        {!ok ? (
          <p id="d-hint" className="body-s muted">
            {!reasonOk ? 'Bitte eine Begründung mit mindestens 3 Zeichen angeben. ' : ''}
            {!nameOk ? <>Zur Bestätigung genau den Benutzernamen <span className="mono">{user.username}</span> eingeben (nicht Name oder E-Mail).</> : ''}
          </p>
        ) : null}
        <div ref={errorRef}><ErrorBanner error={s.error} /></div>
      </div>
    </Dialog>
  );
}
