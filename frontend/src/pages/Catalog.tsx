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
    const term = q.trim().toLowerCase();
    return (data?.categories ?? [])
      .filter((c) => !categoryId || c.id === categoryId)
      .map((c) => ({
        ...c,
        items: c.items.filter((i) => !term || `${i.name} ${i.description} ${c.name}`.toLowerCase().includes(term)),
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
      <nav className="cat-chips" aria-label="Kategorie filtern">
        <Link to="/katalog" className="chip filter" aria-pressed={!categoryId}>Alle</Link>
        {data?.categories.map((c) => (
          <Link key={c.id} to={`/katalog/${c.id}`} className="chip filter" aria-pressed={c.id === categoryId}>
            <Icon name={c.icon} size={16} /> {c.name}
          </Link>
        ))}
      </nav>

      <ErrorBanner error={error} />
      {loading ? (
        <div className="cat-tiles">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} height={120} radius={16} />)}</div>
      ) : categories.length === 0 ? (
        <EmptyState icon="search" title="Keine passenden Einträge">
          <p>Nichts gefunden? Nutzen Sie die <Link to="/katalog/general">allgemeine IT-Anfrage</Link>.</p>
        </EmptyState>
      ) : (
        <div className={`cat-sections${categories.length === 1 ? ' single' : ''}`}>
          {categories.map((c) => (
            <section key={c.id} className="cat-section" aria-labelledby={`cat-${c.id}`}>
              <div className="cat-section-head">
                <span className={`tile-icon ${CATEGORY_TONE[c.id] ?? 'tone-primary'}`}><Icon name={c.icon} size={22} /></span>
                <div className="cat-section-title">
                  <h2 id={`cat-${c.id}`} className="title-l">{c.name} <span className="cat-count">{c.items.length}</span></h2>
                  {c.description ? <p className="body-m muted">{c.description}</p> : null}
                </div>
              </div>
              <ul className="cat-tiles">
                {c.items.map((i) => (
                  <li key={i.id}>
                    <Link to={`/anfrage/${i.id}`} className="card cat-tile">
                      <span className="cat-tile-name">{i.name}</span>
                      <span className="cat-tile-desc">{i.description}</span>
                      {i.popular || i.requires_approval ? (
                        <span className="cat-tile-tags">
                          {i.popular ? <span className="cat-tag pop"><Icon name="star" size={14} />Häufig gebraucht</span> : null}
                          {i.requires_approval ? <span className="cat-tag appr"><Icon name="verified" size={14} />Freigabe nötig</span> : null}
                        </span>
                      ) : null}
                      <Icon name="chevron" size={20} />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
