import { useEffect, useMemo, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { api } from '../../api/client';
import { useModules } from '../../components/Modules';
import { SubTabs } from '../../components/SubTabs';
import { EmptyState, ErrorBanner, ListSkeleton, useApi } from '../../components/ui';
import { BookPage, MyTripsPage } from './Booking';
import { FleetDialogs } from './dialogs';
import { BlocksPage, DamagesPage, FleetHome, PlanPage, TripPage, TripsPage, VehiclePage, VehiclesPage } from './Manage';
import { fleetOf, isLate, type FleetData } from './model';
import { FleetCtx, useRun, type DialogKind } from './shared';

const USER_TABS = [{ to: '/fahrzeuge/buchen', label: 'Buchen', icon: 'car' }, { to: '/fahrzeuge/meine', label: 'Meine Buchungen', icon: 'calendar' }];
const unknown = <EmptyState icon="search" title="Seite nicht gefunden" />;

export default function Fleet() {
  return useModules().level('fleet') === 'manage' ? <Office /> : (
    <>
      <SubTabs label="Fahrzeugbuchung" items={USER_TABS} />
      <Routes>
        <Route index element={<Navigate to="buchen" replace />} />
        <Route path="buchen" element={<BookPage />} />
        <Route path="meine" element={<MyTripsPage />} />
        <Route path="*" element={unknown} />
      </Routes>
    </>
  );
}

/** Ansicht der KFZ-Stelle: ein gemeinsamer Datenstand für alle Unterseiten, jede Minute aufgefrischt. */
function Office() {
  const { data, error, reload } = useApi(() => api.get<FleetData>('/api/fleet/manage'), []);
  const [dialog, setDialog] = useState<DialogKind | null>(null);
  const run = useRun(reload);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') setTick((n) => n + 1); }, 60_000);
    return () => window.clearInterval(t);
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (tick) reload(); }, [tick]);
  const fleet = useMemo(() => (data ? fleetOf(data) : null), [data]);
  const need = data?.trips.filter((t) => t.status === 'requested' || isLate(t)).length ?? 0;
  return (
    <>
      <SubTabs label="Fahrzeugbuchung" items={[
        { to: '/fahrzeuge', label: 'Übersicht', icon: 'home', end: true }, { to: '/fahrzeuge/auftraege', label: 'Fahraufträge', icon: 'ticket', count: need }, { to: '/fahrzeuge/belegung', label: 'Belegung', icon: 'calendar_stats' },
        { to: '/fahrzeuge/bestand', label: 'Bestand', icon: 'garage' }, { to: '/fahrzeuge/schaeden', label: 'Schäden', icon: 'car_crash' }, { to: '/fahrzeuge/sperren', label: 'Sperren', icon: 'lock' }, ...USER_TABS,
      ]} />
      <Routes>
        <Route path="buchen" element={<BookPage />} />
        <Route path="meine" element={<MyTripsPage />} />
        <Route path="*" element={!fleet ? (error ? <ErrorBanner error={error} /> : <ListSkeleton rows={4} />) : (
          <FleetCtx.Provider value={{ fleet, reload, open: setDialog, run }}>
            <ErrorBanner error={error} />
            <Routes>
              <Route index element={<FleetHome />} />
              <Route path="auftraege" element={<TripsPage />} />
              <Route path="auftraege/:id" element={<TripPage />} />
              <Route path="belegung" element={<PlanPage />} />
              <Route path="bestand" element={<VehiclesPage />} />
              <Route path="bestand/:id" element={<VehiclePage />} />
              <Route path="schaeden" element={<DamagesPage />} />
              <Route path="sperren" element={<BlocksPage />} />
              <Route path="*" element={unknown} />
            </Routes>
            {dialog ? <FleetDialogs key={JSON.stringify(dialog)} d={dialog} /> : null}
          </FleetCtx.Provider>
        )} />
      </Routes>
    </>
  );
}
