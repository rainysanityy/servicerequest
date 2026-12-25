import { useEffect, useId, useState } from 'react';
import { api } from '../api/client';
import { Icon } from './Icon';
import { ErrorBanner } from './ui';

export interface Person { sub: string; name: string; username: string }

/** Personen suchen und auswählen (nur Administration, die Suche läuft über Benutzer & Rollen). */
export function PeoplePicker({ label, hint, value, onChange }: { label: string; hint: string; value: Person[]; onChange: (p: Person[]) => void }) {
  const id = useId();
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Person[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const term = q.trim();
  useEffect(() => {
    setFound(null); setError(null);
    if (term.length < 2) return;
    let alive = true;
    const t = window.setTimeout(() => {
      api.get<{ items: { id: string; name: string; username: string }[] }>('/api/admin/users', { q: term, pageSize: 8 })
        .then((r) => { if (alive) setFound(r.items.map((u) => ({ sub: u.id, name: u.name, username: u.username }))); })
        .catch((e: unknown) => { if (alive) setError(e); });
    }, 250);
    return () => { alive = false; window.clearTimeout(t); };
  }, [term]);
  const hits = found?.filter((p) => !value.some((v) => v.sub === p.sub));
  return (
    <div className="field span-all people-picker">
      <label htmlFor={id}>{label}</label>
      {value.length ? (
        <ul className="row gap-sm people-chosen" aria-label="Zugewiesen">{value.map((p) => (
          <li key={p.sub} className="chip tone-secondary">{p.name}
            <button type="button" aria-label={`${p.name} entfernen`} title="Entfernen" onClick={() => onChange(value.filter((v) => v.sub !== p.sub))}><Icon name="close" size={14} /></button></li>))}</ul>
      ) : null}
      {/* Enter soll nicht das ganze Formular absenden */}
      <input id={id} className="input" type="search" autoComplete="off" maxLength={100} placeholder="Name oder Personalnummer" value={q}
        onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} />
      <div role="status">
        {hits?.length ? (
          <ul className="people-hits">{hits.map((p) => (
            <li key={p.sub}><button type="button" onClick={() => { onChange([...value, p]); setQ(''); }}><Icon name="add" size={16} /><span>{p.name}</span><span className="muted">{p.username}</span></button></li>))}</ul>
        ) : hits ? <span className="supporting">{found?.length ? 'Schon zugewiesen.' : 'Niemand gefunden.'}</span> : null}
      </div>
      <ErrorBanner error={error} />
      <span className="supporting">{hint}</span>
    </div>
  );
}
