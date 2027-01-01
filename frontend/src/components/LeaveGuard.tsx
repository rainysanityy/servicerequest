import { useEffect, useRef, type ReactNode } from 'react';
import { useBlocker } from 'react-router-dom';
import { Dialog } from './ui';

/**
 * Fragt nach, bevor ungesendete Eingaben verloren gehen: im Portal mit eigenem Fenster, beim Schließen
 * oder Neuladen des Tabs mit der Nachfrage des Browsers. `release` vor dem gewollten Seitenwechsel aufrufen.
 */
export function useLeaveGuard(dirty: boolean, text: { title: string; text: string; leave: string; stay: string }): { dialog: ReactNode; release: () => void } {
  const released = useRef(false);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && !released.current && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (!dirty) return;
    const ask = (e: BeforeUnloadEvent) => { if (!released.current) e.preventDefault(); };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [dirty]);
  const stay = () => { if (blocker.state === 'blocked') blocker.reset(); };
  return {
    release: () => { released.current = true; },
    dialog: (
      <Dialog open={blocker.state === 'blocked'} title={text.title} onClose={stay} actions={<>
        <button type="button" className="btn text" onClick={() => { if (blocker.state === 'blocked') blocker.proceed(); }}>{text.leave}</button>
        <button type="button" className="btn filled" onClick={stay}>{text.stay}</button>
      </>}><p className="body-m mt-0 mb-0">{text.text}</p></Dialog>
    ),
  };
}
