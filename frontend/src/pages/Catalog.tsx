import { useMemo, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api/client';
import type { Category } from '../api/types';
import { Icon } from '../components/Icon';
import { Flip } from '../motion';
import { useAreas } from '../components/Modules';
import { EmptyState, ErrorBanner, Skeleton, useApi } from '../components/ui';
import { categoryColor, groupCategories } from '../util/format';
import { BOOKINGS, BOOKINGS_COLOR } from '../util/modules';

const matches = (q: string, text: string) => q.toLowerCase().split(/\s+/).filter(Boolean).every((t) => text.toLowerCase().includes(t));

export default function Catalog() {
  const { categoryId } = useParams();
  const [q, setQ] = useState('');
  const { data, error, loading } = useApi(() => api.get<{ categories: Category[] }>('/api/catalog'), []);

  const categories = useMemo(() => {
    return (data?.categories ?? [])
      .filter((c) => !categoryId || c.id === categoryId)
      .map((c) => ({
        ...c,
        items: c.items.filter((i) => matches(q, `${i.name} ${i.description} ${i.keywords} ${c.name}`)),
      }))
      .filter((c) => c.items.length > 0);
  }, [data, q, categoryId]);

  // Buchungsbereiche sind keine Anträge: eigene Kategorie, die Kacheln führen direkt zur Buchung
  const areas = useAreas();
  const bookings = (!categoryId || categoryId === BOOKINGS.id ? areas : []).filter((a) => matches(q, `${a.title} ${a.desc} ${a.keywords} ${BOOKINGS.name}`));
  const active = categoryId === BOOKINGS.id && areas.length ? BOOKINGS : data?.categories.find((c) => c.id === categoryId);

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
      ) : categories.length + bookings.length === 0 ? (
        <EmptyState icon="search" title="Keine passenden Einträge">
          <p>Nichts gefunden? Nutzen Sie die <Link to="/katalog/general" onClick={() => setQ('')}>allgemeine IT-Anfrage</Link>.</p>
        </EmptyState>
      ) : (
        <Flip exit className="cat-groups" items=".cat-tiles > li, .cat-section > h2">
          {bookings.length ? (
            <Section id={BOOKINGS.id} title={BOOKINGS.name} heading={!categoryId}>
              {bookings.map((a) => <Tile key={a.id} to={a.to} icon={a.icon} tone={BOOKINGS_COLOR} name={a.title} desc={a.desc} />)}
            </Section>
          ) : null}
          {groupCategories(categories).map((g) => (
            <Section key={g.id} id={g.id} title={g.name} heading={!categoryId}>
              {g.categories.flatMap((c) => c.items.map((i) => (
                <Tile key={i.id} to={`/anfrage/${i.id}`} icon={i.icon || c.icon} tone={categoryColor(c.id)} name={i.name} desc={i.description}>
                  {i.requires_approval ? <span className="cat-tile-appr"><Icon name="verified" size={14} />Freigabe nötig</span> : null}
                </Tile>
              )))}
            </Section>
          ))}
        </Flip>
      )}
    </>
  );
}

function Section({ id, title, heading, children }: { id: string; title: string; heading: boolean; children: ReactNode }) {
  return (
    <section className={`cat-section cat-group-${id}`} aria-label={title}>
      {heading ? <h2 className="title-l">{title}</h2> : null}
      <ul className="cat-tiles">{children}</ul>
    </section>
  );
}

function Tile({ to, icon, tone, name, desc, children }: { to: string; icon: string; tone: string; name: string; desc: string; children?: ReactNode }) {
  return (
    <li>
      <Link to={to} className="card cat-tile">
        <span className={`tile-icon ${tone}`}><Icon name={icon} size={20} /></span>
        <span className="cat-tile-text">
          <span className="cat-tile-name">{name}</span>
          <span className="cat-tile-desc">{desc}</span>
          {children}
        </span>
      </Link>
    </li>
  );
}
