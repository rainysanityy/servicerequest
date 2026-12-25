import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api/client';
import type { Category } from '../api/types';
import { Icon } from '../components/Icon';
import { EmptyState, ErrorBanner, Skeleton, useApi } from '../components/ui';
import { CATEGORY_TONE } from '../util/format';

export default function Catalog() {
  const { categoryId } = useParams();
  const [q, setQ] = useState('');
  const { data, error, loading } = useApi(() => api.get<{ categories: Category[] }>('/api/catalog'), []);

  const categories = useMemo(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    return (data?.categories ?? [])
      .filter((c) => !categoryId || c.id === categoryId)
      .map((c) => ({
        ...c,
        items: c.items.filter((i) => {
          const text = `${i.name} ${i.description} ${i.keywords} ${c.name}`.toLowerCase();
          return terms.every((t) => text.includes(t));
        }),
      }))
      .filter((c) => c.items.length > 0);
  }, [data, q, categoryId]);

  const active = data?.categories.find((c) => c.id === categoryId);

  return (
    <>
      <div className="page-head compact">
        <div>
          <h1 className="headline-l">{active ? active.name : 'Service-Katalog'}</h1>
          <p className="muted body-m">{active ? active.description : 'Passende Anfrage wählen – das Formular führt Sie durch alle Angaben.'}</p>
        </div>
      </div>

      <div className="cat-toolbar">
        <div className="search">
          <Icon name="search" />
          <label className="sr-only" htmlFor="cat-search">Katalog durchsuchen</label>
          <input id="cat-search" className="input" type="search" placeholder="Suchen, z. B. Monitor, Lizenz, Laufwerk"
            value={q} onChange={(e) => setQ(e.target.value)} maxLength={100} autoFocus={!categoryId} />
        </div>
      </div>
      {categoryId ? <Link to="/katalog" className="btn text small cat-all">Alle Anträge anzeigen</Link> : null}

      <ErrorBanner error={error} />
      {loading ? (
        <div className="cat-tiles">{Array.from({ length: 9 }, (_, i) => <Skeleton key={i} height={122} radius={18} />)}</div>
      ) : categories.length === 0 ? (
        <EmptyState icon="search" title="Keine passenden Einträge">
          <p>Nichts gefunden? Nutzen Sie die <Link to="/katalog/general" onClick={() => setQ('')}>allgemeine IT-Anfrage</Link>.</p>
        </EmptyState>
      ) : (
        <ul className="cat-tiles">
          {categories.flatMap((c) => c.items.map((i) => (
            <li key={i.id}>
              <Link to={`/anfrage/${i.id}`} className="card cat-tile">
                <span className={`tile-icon ${CATEGORY_TONE[c.id] ?? 'tone-primary'}`}><Icon name={c.icon} size={20} /></span>
                <span className="cat-tile-text">
                  <span className="cat-tile-name">{i.name}</span>
                  <span className="cat-tile-desc">{i.description}</span>
                  {i.requires_approval ? <span className="cat-tile-appr"><Icon name="verified" size={14} />Freigabe nötig</span> : null}
                </span>
              </Link>
            </li>
          )))}
        </ul>
      )}
    </>
  );
}
