import { lazy, Suspense, type ReactNode } from 'react';
import { Link, Route, Routes } from 'react-router-dom';
import { RequireRole } from './auth/AuthProvider';
import { AppShell } from './components/AppShell';
import { useModules } from './components/Modules';
import type { AreaId } from './api/types';
import { EmptyState, PageLoader } from './components/ui';
import Home from './pages/Home';

// Code-Splitting: Support- und Admin-Bereich werden nur bei Bedarf geladen
const Catalog = lazy(() => import('./pages/Catalog'));
const RequestForm = lazy(() => import('./pages/RequestForm'));
const MyTickets = lazy(() => import('./pages/MyTickets'));
const TicketDetail = lazy(() => import('./pages/TicketDetail'));
const SupportQueue = lazy(() => import('./pages/SupportQueue'));
const SupportUsers = lazy(() => import('./pages/SupportUsers'));
const Approvals = lazy(() => import('./pages/Approvals'));
const Admin = lazy(() => import('./pages/Admin'));
const Links = lazy(() => import('./pages/Links'));
const Statistics = lazy(() => import('./pages/Statistics'));
const Fleet = lazy(() => import('./pages/fleet/Fleet'));
const Rooms = lazy(() => import('./pages/Rooms'));
const Appointments = lazy(() => import('./pages/Appointments'));
const PrivacyPage = lazy(() => import('./components/Privacy').then((m) => ({ default: m.PrivacyPage })));

function Forbidden() {
  return (
    <EmptyState icon="lock" title="Kein Zugriff">
      <p>Für diesen Bereich fehlt Ihnen die erforderliche Rolle. Wenden Sie sich bei Bedarf an die IT-Administration.</p>
      <Link className="btn tonal" to="/">Zur Startseite</Link>
    </EmptyState>
  );
}

function NotFound() {
  return (
    <EmptyState icon="search" title="Seite nicht gefunden">
      <Link className="btn tonal" to="/">Zur Startseite</Link>
    </EmptyState>
  );
}

/** Ausgeschaltete Bereiche sehen aus wie eine Adresse, die es nicht gibt. */
function IfModule({ id, children }: { id: AreaId; children: ReactNode }) {
  return useModules().level(id) === 'off' ? <NotFound /> : <>{children}</>;
}

export default function App() {
  return (
    <AppShell>
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/katalog" element={<Catalog />} />
          <Route path="/katalog/:categoryId" element={<Catalog />} />
          <Route path="/anfrage/:itemId" element={<RequestForm />} />
          <Route path="/tickets" element={<MyTickets />} />
          <Route path="/tickets/:id" element={<TicketDetail />} />
          <Route path="/links" element={<IfModule id="links"><Links /></IfModule>} />
          <Route path="/fahrzeuge/*" element={<IfModule id="fleet"><Fleet /></IfModule>} />
          <Route path="/termine/*" element={<IfModule id="appointments"><Appointments /></IfModule>} />
          <Route path="/raeume/*" element={<IfModule id="rooms"><Rooms /></IfModule>} />
          <Route path="/statistik" element={<IfModule id="stats"><Statistics /></IfModule>} />
          <Route path="/support" element={<RequireRole roles={['first-level', 'admin']}><SupportQueue /></RequireRole>} />
          <Route path="/freigaben" element={<Approvals />} />
          <Route path="/konten" element={<RequireRole roles={['first-level', 'admin']}><SupportUsers /></RequireRole>} />
          <Route path="/support/tickets/:id" element={<RequireRole roles={['first-level', 'admin']}><TicketDetail supportView /></RequireRole>} />
          <Route path="/admin/*" element={<RequireRole roles={['admin']}><Admin /></RequireRole>} />
          <Route path="/datenschutz" element={<PrivacyPage />} />
          <Route path="/403" element={<Forbidden />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </AppShell>
  );
}
