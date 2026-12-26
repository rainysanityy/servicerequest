import { useMemo, useState } from 'react';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthProvider';
import { CHANGELOG, LATEST_CHANGE, stampOf, type Audience } from '../changelog';
import { fmtDate } from '../util/format';
import { Icon } from './Icon';
import { Dialog, useApi } from './ui';

const KEY = 'srp.changelog.seen';
const read = () => { try { return localStorage.getItem(KEY) ?? ''; } catch { return ''; } };
const write = (v: string) => { try { localStorage.setItem(KEY, v); } catch { /* privater Modus */ } };

/** Knopf „Neuigkeiten“ mit Hinweis-Punkt, solange es Neues seit dem letzten Öffnen gibt.
 *  variant="rail": unten in der Seitenleiste; variant="menu": im Kontomenü (mobile Ansicht, mit always auch am Desktop). */
export function WhatsNew({ variant = 'rail', always }: { variant?: 'rail' | 'menu'; always?: boolean }) {
  const { hasRole } = useAuth();
  const [seen, setSeen] = useState(read);
  const [open, setOpen] = useState(false);
  const visible = (a?: Audience) => !a || a === 'all' || (a === 'support' && hasRole('first-level', 'admin')) || (a === 'admin' && hasRole('admin'));
  // Anzeigezeitraum stellt die Administration ein (Administration → Mitteilungen → Neuigkeiten), 0 = alle
  const cfg = useApi(() => api.get<{ changelogDays?: number }>('/api/announcement'), []);
  const days = cfg.data?.changelogDays ?? 60;
  const entries = useMemo(() => {
    const cutoff = days > 0 ? new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10) : '';
    return CHANGELOG.filter((e) => e.date >= cutoff)
      .map((e) => ({ ...e, stamp: stampOf(e), items: e.items.filter((i) => visible(i.for)) })).filter((e) => e.items.length > 0);
  }, [days]);
  const hasNew = !!entries[0] && entries[0].stamp > seen;

  const show = () => { setOpen(true); };
  const close = () => { setOpen(false); write(LATEST_CHANGE); setSeen(LATEST_CHANGE); };

  return (
    <>
      {variant === 'rail' ? (
        <button type="button" className="nav-item whats-new-rail no-print" onClick={show} aria-haspopup="dialog" title="Neuigkeiten im Portal">
          <span className="indicator"><Icon name="history" size={18} />{hasNew ? <span className="new-dot rail" aria-label="neu" /> : null}</span>
          <span>Neuigkeiten</span>
        </button>
      ) : (
        <button type="button" className={`menu-item${always ? '' : ' menu-only-mobile'}`} role="menuitem" onClick={show} aria-haspopup="dialog">
          <Icon name="history" /> Neuigkeiten{hasNew ? <span className="new-dot" aria-label="neu" /> : null}
        </button>
      )}
      <Dialog open={open} title="Neuigkeiten im Portal" onClose={close} closeOnBackdrop
        actions={<button className="btn filled" onClick={close}>Schließen</button>}>
        <div className="stack changelog">
          {entries.length === 0 ? <p className="body-m muted">Zurzeit keine Neuigkeiten.</p> : null}
          {entries.map((e) => {
            const isNew = e.stamp > seen;
            return (
              <section key={e.date} className="stack gap-sm">
                <h3 className="title-m row">{fmtDate(e.date)}{isNew ? <span className="chip tone-tertiary chip-inline">neu</span> : null}</h3>
                <ul>{e.items.map((i) => <li key={i.text} className="body-m">{i.text}</li>)}</ul>
              </section>
            );
          })}
        </div>
      </Dialog>
    </>
  );
}
