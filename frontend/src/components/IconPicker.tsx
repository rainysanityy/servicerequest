import { useState, type ReactNode } from 'react';
import { Icon } from './Icon';
import { TABLER } from './tabler-icons';

// Symbole aus dem Symbolsatz des Portals (häufige zuerst)
const PREFERRED = ['world', 'mail', 'calendar', 'chat', 'phone', 'phone_call', 'headset', 'support', 'ticket', 'person', 'users_group', 'briefcase', 'beach', 'plane', 'school',
  'presentation', 'book', 'wiki', 'folder', 'file_text', 'clipboard_list', 'table', 'chart', 'laptop', 'desktop', 'monitor', 'printer2', 'wifi', 'vpn', 'cloud', 'server',
  'database', 'key', 'lock', 'shield_check', 'certificate', 'settings', 'apps', 'package', 'building', 'map_pin', 'camera', 'video', 'bookmark', 'link'];
const ALL_ICONS = [...PREFERRED.filter((n) => TABLER[n]), ...Object.keys(TABLER).filter((n) => !PREFERRED.includes(n)).sort()];

/** Auswahl aus dem Symbolsatz mit Suche. empty: zusätzliche Wahl „kein eigenes Symbol“ (Wert ''). */
export function IconPicker({ id, value, onChange, empty }: {
  id: string; value: string; onChange: (v: string) => void; empty?: { content: ReactNode; title: string };
}) {
  const [q, setQ] = useState('');
  const shown = ALL_ICONS.filter((n) => !q || n.includes(q.toLowerCase().trim()));
  return (
    <div className="field">
      <label htmlFor={id}>Symbol</label>
      <input id={id} className="input" type="search" placeholder="Symbol suchen (englisch, z. B. server, mail, lock)" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="icon-pick" role="radiogroup" aria-label="Symbol">
        {empty ? <button type="button" role="radio" aria-checked={value === ''} aria-label={empty.title} className="icon-opt letter" title={empty.title} onClick={() => onChange('')}>{empty.content}</button> : null}
        {shown.map((n) => (
          <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={n} title={n} className="icon-opt" onClick={() => onChange(n)}><Icon name={n} size={20} /></button>
        ))}
      </div>
    </div>
  );
}
