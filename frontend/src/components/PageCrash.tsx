import { useEffect } from 'react';
import { useRouteError } from 'react-router-dom';
import { Icon } from './Icon';

/** Statt einer leeren Seite, wenn die Oberfläche unerwartet abbricht (z. B. alter Stand im Tab nach einem Update). */
export function PageCrash() {
  const error = useRouteError();
  useEffect(() => { console.error(error); }, [error]);
  return (
    <main className="content"><div className="banner tone-error" role="alert"><Icon name="warning" />
      <div className="stack gap-sm"><span>Die Seite konnte nicht angezeigt werden. Bitte laden Sie sie neu.</span>
        <div><button type="button" className="btn filled" onClick={() => window.location.reload()}>Neu laden</button></div></div>
    </div></main>
  );
}
