import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '../api/client';
import type { ModuleLevels } from '../api/types';
import { useAuth } from '../auth/AuthProvider';

/**
 * Fahrzeuge und Räume lassen sich von der Administration abschalten. Der Stand kommt mit der Anmeldung, danach bei jedem
 * Seitenwechsel mit der Zusammenfassung (AppShell) und sofort, wenn eine Anfrage an einen abgeschalteten Bereich scheitert.
 */
const OFF: ModuleLevels = { fleet: 'off', rooms: 'off' };
interface Ctx { levels: ModuleLevels; setLevels: (l: ModuleLevels) => void; refresh: () => void }
const ModulesCtx = createContext<Ctx>({ levels: OFF, setLevels: () => undefined, refresh: () => undefined });
export const useModules = () => useContext(ModulesCtx);

export function ModulesProvider({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  const [levels, set] = useState<ModuleLevels>(me.modules ?? OFF);
  // Gleicher Stand löst kein neues Zeichnen aus
  const setLevels = useCallback((l: ModuleLevels) => set((cur) => (cur.fleet === l.fleet && cur.rooms === l.rooms ? cur : l)), []);
  const refresh = useCallback(() => { api.get<ModuleLevels>('/api/modules').then(setLevels).catch(() => undefined); }, [setLevels]);
  useEffect(() => {
    window.addEventListener('srp:modules', refresh);
    return () => window.removeEventListener('srp:modules', refresh);
  }, [refresh]);
  const value = useMemo(() => ({ levels, setLevels, refresh }), [levels, setLevels, refresh]);
  return <ModulesCtx.Provider value={value}>{children}</ModulesCtx.Provider>;
}
