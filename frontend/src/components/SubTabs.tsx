import { useEffect, useRef } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Icon } from './Icon';

export interface SubTab { to: string; label: string; icon: string; end?: boolean; count?: number }
/** Unterseiten eines Bereichs als Reiter; auf schmalen Bildschirmen rückt der aktive ins Bild. */
export function SubTabs({ items, label }: { items: SubTab[]; label: string }) {
  const ref = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  useEffect(() => {
    const el = ref.current, a = el?.querySelector<HTMLElement>('[aria-current="page"]');
    if (el && a) el.scrollLeft = a.offsetLeft - (el.clientWidth - a.offsetWidth) / 2;
  }, [pathname]);
  return (
    <nav ref={ref} className="tabs sub-tabs" aria-label={label}>
      {items.map((t) => <NavLink key={t.to} to={t.to} end={t.end} className="tab"><Icon name={t.icon} size={18} />{t.label}{t.count ? <span className="tab-count" aria-label={`${t.count} offen`}>{t.count}</span> : null}</NavLink>)}
    </nav>
  );
}
