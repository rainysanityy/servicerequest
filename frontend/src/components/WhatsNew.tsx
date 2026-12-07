import { useMemo, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { CHANGELOG, LATEST_CHANGE, type Audience } from '../changelog';
import { fmtDate } from '../util/format';
import { Icon } from './Icon';
import { Dialog } from './ui';

const KEY = 'srp.changelog.seen';
const read = () => { try { return localStorage.getItem(KEY) ?? ''; } catch { return ''; } };
const write = (v: string) => { try { localStorage.setItem(KEY, v); } catch { /* privater Modus */ } };

/** Kleiner Knopf „Neuigkeiten“ mit Hinweis-Punkt, solange es Neues seit dem letzten Öffnen gibt. */
export function WhatsNew() {
  const { hasRole } = useAuth();
  const [seen, setSeen] = useState(read);
  const [open, setOpen] = useState(false);
  const visible = (a?: Audience) => !a || a === 'all' || (a === 'support' && hasRole('first-level', 'admin')) || (a === 'admin' && hasRole('admin'));
  const entries = useMemo(
    () => CHANGELOG.map((e) => ({ ...e, items: e.items.filter((i) => visible(i.for)) })).filter((e) => e.items.length > 0),
    [],
  );
  const hasNew = !!entries[0] && entries[0].date > seen;

  const show = () => { setOpen(true); };
  const close = () => { setOpen(false); write(LATEST_CHANGE); setSeen(LATEST_CHANGE); };

  return (
    <>
      <div className="whats-new no-print">
        <button className="btn text small" onClick={show} aria-haspopup="dialog">
          <Icon name="history" size={16} />Neuigkeiten{hasNew ? <span className="new-dot" aria-label="neu" /> : null}
        </button>
      </div>
      <Dialog open={open} title="Neuigkeiten im Portal" onClose={close}
        actions={<button className="btn filled" onClick={close}>Schließen</button>}>
        <div className="stack changelog">
          {entries.map((e) => {
            const isNew = e.date > seen;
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
