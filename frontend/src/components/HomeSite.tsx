import { useState } from 'react';
import { api } from '../api/client';
import type { SiteRef } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { logout } from '../auth/keycloak';
import { Icon } from './Icon';
import { Dialog, ErrorBanner, useSaver } from './ui';

function SiteChoice({ sites, value, onChange }: { sites: SiteRef[]; value: string; onChange: (id: string) => void }) {
  return (
    <fieldset className="plain-fieldset site-choice">
      <legend className="sr-only">Dienststelle</legend>
      {sites.map((x) => (
        <label key={x.id}><input type="radio" name="home-site" value={x.id} checked={value === x.id} onChange={() => onChange(x.id)} />
          <Icon name="building" size={20} /><span>{x.name}</span></label>
      ))}
    </fieldset>
  );
}

/** Speichert die Auswahl und gibt sie an die Anmeldung zurück (dort steht sie für die ganze Oberfläche). */
function useHomeSiteSaver(onSaved: (site: SiteRef) => void) {
  const s = useSaver();
  const save = (siteId: string) => void s.save(async () => {
    onSaved((await api.put<{ homeSite: SiteRef }>('/api/me/site', { siteId })).homeSite);
  }, 'Dienststelle gespeichert');
  return { busy: s.busy, error: s.error, save };
}

/** Einmalige Auswahl der eigenen Dienststelle, bevor das Portal erscheint. */
export function HomeSiteGate({ sites, onChosen }: { sites: SiteRef[]; onChosen: (site: SiteRef) => void }) {
  const [id, setId] = useState('');
  const { busy, error, save } = useHomeSiteSaver(onChosen);
  return (
    <main className="loader-wavy privacy-gate">
      <form className="card stack" aria-labelledby="hs-title" onSubmit={(e) => { e.preventDefault(); if (id && !busy) save(id); }}>
        <h1 id="hs-title" className="headline-s row"><Icon name="building" /> Zu welcher Dienststelle gehören Sie?</h1>
        <p className="body-m muted">Sie sehen dann Servicezeiten, Hinweise und Links Ihrer Dienststelle, und Ihre Anfragen gehen an den Service Desk dort. Sie können die Auswahl später im Benutzermenü ändern.</p>
        <SiteChoice sites={sites} value={id} onChange={setId} />
        <ErrorBanner error={error} />
        <div className="row wrap">
          <button className="btn filled" type="submit" disabled={busy || !id}>Übernehmen</button>
          <button className="btn outlined" type="button" onClick={() => { try { logout(); } catch { window.location.assign('/'); } }}>Abmelden</button>
        </div>
      </form>
    </main>
  );
}

/** Ändern der eigenen Dienststelle (Benutzermenü). */
export function HomeSiteDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { me, setHomeSite } = useAuth();
  const [id, setId] = useState(me.homeSite?.id ?? '');
  const { busy, error, save } = useHomeSiteSaver((site) => { onClose(); setHomeSite(site); });
  return (
    <Dialog open={open} title="Meine Dienststelle" onClose={onClose}
      actions={<>
        <button className="btn text" onClick={onClose}>Abbrechen</button>
        <button className="btn filled" disabled={busy || !id || id === me.homeSite?.id} onClick={() => save(id)}>Speichern</button>
      </>}>
      <ErrorBanner error={error} />
      <SiteChoice sites={me.homeChoices} value={id} onChange={setId} />
      <p className="body-m muted">Servicezeiten, Hinweise und Links richten sich danach. Vorhandene Tickets bleiben, wo sie sind.</p>
    </Dialog>
  );
}
