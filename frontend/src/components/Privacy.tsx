import { useEffect, useState } from 'react';
import { api, ApiError } from '../api/client';
import { logout } from '../auth/keycloak';
import { ErrorBanner, PageLoader, useApi, useSaver } from './ui';
import { Icon } from './Icon';

export interface PrivacyInfo {
  version: number;
  body: string;
  updatedAt: string | null;
  acceptedVersion: number | null;
  acceptedAt: string | null;
  required: boolean;
}

const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('de-DE') : '');
const fmtDateTime = (iso: string | null) => (iso ? new Date(iso).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : '');

/**
 * Beim ersten Login (und nach jeder neuen Version) muss die Datenschutzerklärung bestätigt werden,
 * bevor das Portal erscheint. Gespeichert werden nur Version und Zeitpunkt.
 */
export function PrivacyGate({ info, onAccepted }: { info: PrivacyInfo; onAccepted: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [cur, setCur] = useState(info);
  const accept = async () => {
    setBusy(true); setError(null);
    try {
      await api.post('/api/privacy/accept', { version: cur.version });
      onAccepted();
    } catch (e) {
      // Text wurde inzwischen geändert: neu laden und erneut anzeigen
      if (e instanceof ApiError && e.code === 'privacy_outdated') setCur(await api.get<PrivacyInfo>('/api/privacy'));
      setError(e);
    } finally { setBusy(false); }
  };
  return (
    <main className="loader-wavy privacy-gate">
      <section className="card stack" aria-labelledby="pg-title">
        <h1 id="pg-title" className="headline-s row"><Icon name="lock" /> Datenschutzerklärung</h1>
        <p className="body-m muted">
          {cur.acceptedVersion
            ? 'Die Datenschutzerklärung wurde aktualisiert. Bitte lesen und bestätigen Sie die neue Fassung.'
            : 'Bevor Sie das Portal nutzen, lesen und bestätigen Sie bitte die Datenschutzerklärung.'}
        </p>
        <div className="privacy-text body-m" tabIndex={0} aria-label="Text der Datenschutzerklärung">{cur.body}</div>
        <p className="body-s muted">Version {cur.version}{cur.updatedAt ? ` vom ${fmtDate(cur.updatedAt)}` : ''}. Sie finden sie jederzeit unten auf der Startseite.</p>
        <ErrorBanner error={error} />
        <div className="row wrap">
          <button className="btn filled" disabled={busy} onClick={() => void accept()}>Gelesen und akzeptiert</button>
          <button className="btn outlined" onClick={() => { try { logout(); } catch { window.location.assign('/'); } }}>Abmelden</button>
        </div>
      </section>
    </main>
  );
}

/** Seite /datenschutz: Text und eigener Bestätigungsstand. */
export function PrivacyPage() {
  const { data, error, loading } = useApi(() => api.get<PrivacyInfo>('/api/privacy'), []);
  if (loading) return <PageLoader />;
  return (
    <div className="stack privacy-page">
      <h1 className="headline-m">Datenschutzerklärung</h1>
      <ErrorBanner error={error} />
      {data ? (
        <>
          <section className="card stack">
            <div className="privacy-text body-l">{data.body}</div>
          </section>
          <p className="body-s muted">
            Version {data.version}{data.updatedAt ? ` vom ${fmtDate(data.updatedAt)}` : ''}
            {data.acceptedAt ? ` · von Ihnen bestätigt am ${fmtDateTime(data.acceptedAt)}${data.acceptedVersion !== data.version ? ` (Version ${data.acceptedVersion})` : ''}` : ''}
          </p>
        </>
      ) : null}
    </div>
  );
}

/** Administration → Übersicht: Text pflegen, neue Version veröffentlichen. */
export function PrivacyAdmin() {
  const cur = useApi(() => api.get<PrivacyInfo>('/api/privacy'), []);
  const stats = useApi(() => api.get<{ version: number; accepted: number; total: number }>('/api/admin/privacy/stats'), []);
  const [body, setBody] = useState('');
  const [newVersion, setNewVersion] = useState(false);
  const s = useSaver();
  useEffect(() => { if (cur.data) setBody(cur.data.body); }, [cur.data]);
  const len = body.trim().length;
  const valid = len >= 20 && len <= 20000;
  const changed = !!cur.data && body !== cur.data.body;
  const reload = () => { cur.reload(); stats.reload(); setNewVersion(false); };
  return (
    <section className="card stack" aria-labelledby="pv-title">
      <h2 id="pv-title" className="title-l row"><Icon name="lock" /> Datenschutzerklärung</h2>
      <p className="body-m muted">
        Alle Konten bestätigen den Text beim ersten Login. Kleine Korrekturen speichern Sie in der aktuellen Version;
        bei inhaltlichen Änderungen veröffentlichen Sie eine <strong>neue Version</strong> – dann müssen alle erneut bestätigen.
        Öffentlich (auch auf der Anmeldeseite) unter <span className="mono">/api/public/privacy.txt</span>.
      </p>
      {stats.data ? (
        <p className="body-s">Version {stats.data.version}: von {stats.data.accepted} von {stats.data.total} bekannten Konten bestätigt.</p>
      ) : null}
      <ErrorBanner error={cur.error ?? s.error} />
      <div className={`field ${valid ? '' : 'invalid'}`}>
        <label htmlFor="pv-body">Text ({len.toLocaleString('de-DE')} / 20.000 Zeichen)</label>
        <textarea id="pv-body" className="textarea" rows={14} value={body} onChange={(e) => setBody(e.target.value)} />
      </div>
      <label className="checkbox"><input type="checkbox" checked={newVersion} onChange={(e) => setNewVersion(e.target.checked)} /> Als neue Version veröffentlichen (alle müssen erneut bestätigen)</label>
      <div className="row">
        <button className="btn filled" disabled={s.busy || !valid || (!changed && !newVersion)}
          onClick={() => void s.save(() => api.put('/api/admin/privacy', { body, newVersion }),
            newVersion ? 'Neue Version der Datenschutzerklärung veröffentlicht' : 'Datenschutzerklärung gespeichert', reload)}>
          {newVersion ? 'Neue Version veröffentlichen' : 'Speichern'}
        </button>
        <a className="btn text" href="/api/public/privacy.txt" target="_blank" rel="noopener">Öffentliche Fassung ansehen</a>
      </div>
    </section>
  );
}
