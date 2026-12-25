import { createContext, Fragment, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { api, ApiError } from '../api/client';
import type { Me, Role, SiteRef } from '../api/types';
import { SessionBanner } from '../components/SessionBanner';
import { HomeSiteGate } from '../components/HomeSite';
import { PageLoader } from '../components/ui';
import { PrivacyGate, type PrivacyInfo } from '../components/Privacy';
import { accountUrl, initKeycloak, loadRuntimeConfig, logout } from './keycloak';

interface AuthState {
  me: Me;
  hasRole: (...roles: Role[]) => boolean;
  /** nach dem Ändern der eigenen Dienststelle */
  setHomeSite: (site: SiteRef) => void;
}

const AuthCtx = createContext<AuthState | null>(null);

// Einmalige Initialisierung (StrictMode führt Effekte in der Entwicklung doppelt aus)
let bootstrap: Promise<Me> | null = null;
function bootstrapOnce(): Promise<Me> {
  bootstrap ??= (async () => {
    const cfg = await loadRuntimeConfig();
    await initKeycloak(cfg);
    // Rollen kommen aus der serverseitig validierten Sicht (/api/me).
    // Die UI blendet nur aus – die Durchsetzung erfolgt ausschließlich im Backend.
    return api.get<Me>('/api/me');
  })();
  return bootstrap;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  // Datenschutzerklärung beim ersten Login bzw. nach neuer Version bestätigen lassen
  const [privacy, setPrivacy] = useState<PrivacyInfo | null>(null);

  useEffect(() => {
    bootstrapOnce().then(async (me) => {
      const p = await api.get<PrivacyInfo>('/api/privacy').catch(() => null);
      if (p?.required) setPrivacy(p);
      setMe(me);
    }).catch((e: unknown) => {
      setError(e instanceof Error ? e.message : 'Anmeldung fehlgeschlagen');
      setCode(e instanceof ApiError ? e.code : null);
    });
    const onLocked = (e: Event) => {
      setError((e as CustomEvent<string>).detail || 'Das Portal ist vorübergehend gesperrt.');
      setCode('portal_locked');
    };
    window.addEventListener('srp:portal-locked', onLocked);
    return () => window.removeEventListener('srp:portal-locked', onLocked);
  }, []);

  const state = useMemo<AuthState | null>(() => me && {
    me, hasRole: (...roles) => me.roles.some((r) => roles.includes(r)),
    setHomeSite: (homeSite) => setMe({ ...me, homeSite, chooseSite: false }),
  }, [me]);

  if (error && code === 'portal_locked') {
    return (
      <main className="loader-wavy">
        <div className="card stack" role="alert">
          <h1 className="headline-s">Portal vorübergehend gesperrt</h1>
          <p className="body-l locked-message">{error}</p>
          <p className="body-s muted">Dringende Störungen melden Sie bitte telefonisch beim Service Desk.</p>
          <div className="row">
            <button className="btn filled" onClick={() => window.location.reload()}>Erneut versuchen</button>
            <button className="btn outlined" onClick={() => { try { logout(); } catch { window.location.assign('/'); } }}>Abmelden</button>
          </div>
        </div>
      </main>
    );
  }

  if (error) {
    return (
      <main className="loader-wavy">
        <div className="card stack" role="alert">
          <h1 className="headline-s">Anmeldung nicht möglich</h1>
          <p className="muted">{error}</p>
          {code === 'email_domain' ? (
            <p className="body-m">
              Ihr Konto ist mit einer privaten E-Mail-Adresse angelegt. Hinterlegen Sie unter <strong>E-Mail-Adresse ändern</strong> Ihre
              dienstliche Adresse oder melden Sie sich ab und verwenden Sie ein anderes Konto.
            </p>
          ) : null}
          <div className="row">
            {code === 'email_domain'
              ? <a className="btn filled" href={accountUrl()}>E-Mail-Adresse ändern</a>
              : <button className="btn filled" onClick={() => window.location.reload()}>Erneut versuchen</button>}
            {/* Ohne Abmelden bliebe die Keycloak-Sitzung bestehen – "Erneut versuchen" liefe in dieselbe Sperre */}
            <button className="btn outlined" onClick={() => { try { logout(); } catch { window.location.assign('/'); } }}>Abmelden</button>
          </div>
        </div>
      </main>
    );
  }
  if (!state) return <PageLoader label="Anmeldung über Keycloak …" />;
  if (privacy) return <PrivacyGate info={privacy} onAccepted={() => setPrivacy(null)} />;
  if (state.me.chooseSite) return <HomeSiteGate sites={state.me.homeChoices} onChosen={state.setHomeSite} />;
  // key: nach einem Wechsel der Dienststelle laden alle Seiten ihre Daten neu
  return <AuthCtx.Provider value={state}><Fragment key={state.me.homeSite?.id}>{children}</Fragment><SessionBanner /></AuthCtx.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthCtx);
  if (!ctx) throw new Error('AuthProvider fehlt');
  return ctx;
}

export function RequireRole({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { hasRole } = useAuth();
  if (!hasRole(...roles)) return <Navigate to="/403" replace />;
  return <>{children}</>;
}
