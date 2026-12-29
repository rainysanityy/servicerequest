import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { Icon } from '../components/Icon';
import type { Win } from '../components/Success';
import { ErrorBanner, ListSkeleton, useApi, useSnackbar } from '../components/ui';

type Status = 'ok' | 'warn' | 'fail' | 'info';
interface Check { id: string; title: string; status: Status; detail: string; hint?: string; link?: string }
interface Manual { id: string; title: string; hint: string; done: boolean; by: string | null; at: string | null }
interface GoLive { checks: Check[]; manual: Manual[]; done: { at: string; by: string } | null; open: number }

const ICON: Record<Status, { icon: string; tone: string; label: string }> = {
  ok: { icon: 'check', tone: 'tone-success', label: 'erledigt' },
  warn: { icon: 'warning', tone: 'tone-warning', label: 'offen' },
  fail: { icon: 'warning', tone: 'tone-error', label: 'kritisch' },
  info: { icon: 'info', tone: 'tone-neutral', label: 'Info' },
};

/** Administration → Go-live: automatische Prüfungen + organisatorische Punkte zum Abhaken. */
export function GoLiveAdmin() {
  const g = useApi(() => api.get<GoLive>('/api/admin/golive'), []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const snack = useSnackbar();
  const run = async (fn: () => Promise<unknown>, msg?: string, win?: Win) => {
    setBusy(true); setError(null);
    try { await fn(); if (msg) snack(msg, win); g.reload(); } catch (e) { setError(e); } finally { setBusy(false); }
  };
  const d = g.data;
  const autoOpen = d?.checks.filter((c) => c.status === 'warn' || c.status === 'fail').length ?? 0;
  const manualOpen = d?.manual.filter((m) => !m.done).length ?? 0;
  const total = (d?.checks.filter((c) => c.status !== 'info').length ?? 0) + (d?.manual.length ?? 0);
  const doneCount = total - autoOpen - manualOpen;

  return (
    <div className="stack">
      <div className="row between wrap">
        <div>
          <h2 className="headline-s">Go-live-Checkliste</h2>
          <p className="body-m muted">Was vor dem Start erledigt sein sollte. Automatische Punkte prüft das Portal bei jedem Öffnen, die übrigen haken Sie ab.</p>
        </div>
        <button className="btn tonal" disabled={g.loading || busy} onClick={() => g.reload()}><Icon name="refresh" /> Erneut prüfen</button>
      </div>
      <ErrorBanner error={g.error ?? error} />
      {g.loading && !d ? <ListSkeleton /> : d ? (
        <>
          <div className="card filled stack gap-sm">
            <div className="row between wrap">
              <span className="title-m">{d.done ? 'Go-live abgeschlossen' : d.open === 0 ? 'Bereit für den Start' : `${d.open} ${d.open === 1 ? 'Punkt' : 'Punkte'} offen`}</span>
              <span className="body-m">{doneCount} von {total} erledigt</span>
            </div>
            <div className="meter" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={doneCount}
              ref={(el) => { if (el) el.style.setProperty('--meter', `${total ? Math.round((doneCount / total) * 100) : 0}%`); }}><span /></div>
            {d.done ? (
              <span className="body-s muted">Abgeschlossen am {new Date(d.done.at).toLocaleString('de-DE')} durch {d.done.by}. <button className="btn text small" disabled={busy} onClick={() => void run(() => api.post('/api/admin/golive/complete', { done: false }))}>Wieder öffnen</button></span>
            ) : (
              <div className="row wrap">
                <button className="btn filled" disabled={busy} onClick={() => void run(() => api.post('/api/admin/golive/complete', { done: true }), 'Go-live abgeschlossen', { title: 'Go-live abgeschlossen', sub: 'Das Portal ist startklar' })}>
                  <Icon name="check" /> Go-live abschließen{d.open ? ` (trotz ${d.open} offener Punkte)` : ''}
                </button>
                <span className="body-s muted">Blendet den Hinweis in der Übersicht aus. Die Liste bleibt hier abrufbar.</span>
              </div>
            )}
          </div>

          <div className="admin-cols">
          <section className="card stack" aria-labelledby="gl-auto">
            <h3 id="gl-auto" className="title-m">Automatisch geprüft</h3>
            <ul className="golive-list">
              {d.checks.map((c) => (
                <li key={c.id}>
                  <span className={`golive-dot ${ICON[c.status].tone}`} title={ICON[c.status].label}><Icon name={ICON[c.status].icon} size={16} /></span>
                  <div className="stack gap-xs grow">
                    <span className="body-l">{c.title}</span>
                    <span className="body-s muted">{c.detail}</span>
                    {c.hint && c.status !== 'ok' ? <span className="body-s">{c.hint}</span> : null}
                  </div>
                  {c.link && c.status !== 'ok' ? <Link className="btn text small" to={c.link}>Öffnen</Link> : null}
                </li>
              ))}
            </ul>
          </section>

          <section className="card stack" aria-labelledby="gl-manual">
            <h3 id="gl-manual" className="title-m">Zum Abhaken</h3>
            <ul className="golive-list">
              {d.manual.map((m) => (
                <li key={m.id}>
                  <input type="checkbox" className="golive-check" id={`gl-${m.id}`} checked={m.done} disabled={busy}
                    onChange={(e) => void run(() => api.put('/api/admin/golive/manual', { id: m.id, done: e.target.checked }))} />
                  <label htmlFor={`gl-${m.id}`} className="stack gap-xs grow">
                    <span className="body-l">{m.title}</span>
                    <span className="body-s muted">{m.hint}{m.done && m.by ? ` · erledigt von ${m.by} am ${new Date(m.at!).toLocaleDateString('de-DE')}` : ''}</span>
                  </label>
                </li>
              ))}
            </ul>
          </section>
          </div>
        </>
      ) : null}
    </div>
  );
}

/** Kompakter Hinweis in der Übersicht, bis der Go-live abgeschlossen ist. */
export function GoLiveHint() {
  const s = useApi(() => api.get<{ done: unknown; manualOpen: number }>('/api/admin/golive/status').catch(() => null), []);
  if (!s.data || s.data.done) return null;
  return (
    <div className="banner tone-info"><Icon name="verified" />
      <div className="row between wrap grow">
        <span><strong>Go-live vorbereiten:</strong> Die Checkliste prüft Konten, 2FA, Inhalte, Zertifikat und Sicherheit und führt die organisatorischen Punkte.</span>
        <Link className="btn tonal small" to="/admin/golive">Checkliste öffnen</Link>
      </div>
    </div>
  );
}
