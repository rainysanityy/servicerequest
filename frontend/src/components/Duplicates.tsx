import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { Icon } from './Icon';
import { Dialog, ErrorBanner, useApi, useSnackbar } from './ui';

interface Candidate {
  id: string; number: string; title: string; requester_name: string | null; status_label: string; created_at: string;
  score: number; sameRequester: boolean; sameItem: boolean;
}

/** Support: mögliche Duplikate und „in anderes Ticket zusammenführen“. */
export function DuplicatesPanel({ ticketId, version, onMerged }: { ticketId: string; version: number; onMerged: () => void }) {
  const sim = useApi(() => api.get<{ items: Candidate[] }>(`/api/support/tickets/${ticketId}/similar`).catch(() => ({ items: [] as Candidate[] })), [ticketId]);
  const [target, setTarget] = useState<{ id: string; number: string; title: string } | null>(null);
  const [manual, setManual] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const snack = useSnackbar();

  const lookup = async () => {
    setError(null);
    const n = manual.trim().toUpperCase().replace(/^SR-?/, '');
    if (!/^\d{1,6}$/.test(n)) { setError(new Error('Bitte eine Ticketnummer wie SR-001234 eingeben')); return; }
    const number = `SR-${n.padStart(6, '0')}`;
    try {
      const r = await api.get<{ items: { id: string; number: string; title: string }[] }>('/api/support/tickets', { q: number, view: 'open', pageSize: 5 });
      const hit = r.items.find((x) => x.number === number);
      if (!hit) { setError(new Error(`${number} wurde unter den offenen Tickets nicht gefunden`)); return; }
      if (hit.id === ticketId) { setError(new Error('Das ist dieses Ticket')); return; }
      setTarget(hit);
    } catch (e) { setError(e); }
  };
  const merge = async () => {
    if (!target) return;
    setBusy(true); setError(null);
    try {
      await api.post(`/api/support/tickets/${ticketId}/merge`, { targetId: target.id, version });
      snack(`Zusammengeführt mit ${target.number}`);
      setTarget(null);
      onMerged();
    } catch (e) { setError(e); } finally { setBusy(false); }
  };

  const items = sim.data?.items ?? [];
  return (
    <section className="card stack" aria-labelledby="dup-title">
      <h2 id="dup-title" className="title-m row"><Icon name="filter" /> Mögliche Duplikate</h2>
      {sim.loading ? <span className="body-s muted">Suche ähnliche Tickets …</span> : items.length ? (
        <ul className="dup-list">
          {items.map((c) => (
            <li key={c.id}>
              <div className="stack gap-xs">
                <Link to={`/support/tickets/${c.id}`}><span className="mono">{c.number}</span> {c.title}</Link>
                <span className="body-s muted">
                  {Math.round(c.score * 100)} % ähnlich · {c.status_label}
                  {c.sameRequester ? ' · gleiche Person' : c.requester_name ? ` · ${c.requester_name}` : ''}
                  {c.sameItem ? ' · gleicher Antrag' : ''}
                </span>
              </div>
              <button className="btn text small" onClick={() => { setError(null); setTarget(c); }} title={`Dieses Ticket in ${c.number} zusammenführen`}>
                Hierhin zusammenführen
              </button>
            </li>
          ))}
        </ul>
      ) : <span className="body-s muted">Keine ähnlichen offenen Tickets gefunden.</span>}
      <div className="row wrap">
        <input className="input grow" aria-label="Ticketnummer zum Zusammenführen" placeholder="SR-…" value={manual}
          onChange={(e) => setManual(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void lookup(); } }} />
        <button className="btn tonal small" disabled={!manual.trim()} onClick={() => void lookup()}>Zusammenführen …</button>
      </div>
      {!target ? <ErrorBanner error={error} /> : null}
      <Dialog open={!!target} title="Als Duplikat zusammenführen?" onClose={() => setTarget(null)}
        actions={<>
          <button className="btn text" onClick={() => setTarget(null)}>Abbrechen</button>
          <button className="btn filled" disabled={busy} onClick={() => void merge()}>Zusammenführen</button>
        </>}>
        <ErrorBanner error={error} />
        {target ? (
          <div className="stack gap-sm body-m">
            <p>Dieses Ticket wird <strong>geschlossen</strong> und in <strong>{target.number}</strong> „{target.title}“ überführt:</p>
            <ul>
              <li>Die anfragende Person erhält eine Nachricht, dass ihr Anliegen unter {target.number} bearbeitet wird.</li>
              <li>{target.number} bekommt eine interne Notiz mit Titel und Beschreibung dieses Tickets.</li>
              <li>Beide Tickets verweisen aufeinander; die Aktion steht im Audit-Log.</li>
            </ul>
          </div>
        ) : null}
      </Dialog>
    </section>
  );
}
