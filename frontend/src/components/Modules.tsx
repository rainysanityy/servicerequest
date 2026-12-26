import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '../api/client';
import type { AreaId, ModuleLevel, ModuleStates, NavId } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { AREAS } from '../util/modules';

/**
 * Bereiche lassen sich von der Administration abschalten, für alle oder je Rolle. Der Stand kommt mit der Anmeldung, danach bei jedem
 * Seitenwechsel mit der Zusammenfassung (AppShell) und sofort, wenn eine Anfrage an einen abgeschalteten Bereich scheitert.
 */
interface Ctx { level: (id: AreaId) => ModuleLevel; inSidebar: (id: AreaId) => boolean; /** hat die Verwalterrolle */ named: (id: AreaId) => boolean; /** Menüpunkt für die eigene Rolle ausgeblendet */ navHidden: (id: NavId) => boolean; setStates: (s: ModuleStates) => void; refresh: () => void }
const ModulesCtx = createContext<Ctx>({ level: () => 'off', inSidebar: () => false, named: () => false, navHidden: () => false, setStates: () => undefined, refresh: () => undefined });
export const useModules = () => useContext(ModulesCtx);
/** Eingeschaltete Buchungsbereiche, auch wenn der Menüpunkt ausgeblendet ist */
export function useAreas() {
  const { level } = useModules();
  return useMemo(() => AREAS.filter((a) => level(a.id) !== 'off'), [level]);
}

export function ModulesProvider({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  const [states, set] = useState<Partial<ModuleStates>>(me.modules ?? {});
  // Gleicher Stand löst kein neues Zeichnen aus
  const setStates = useCallback((s: ModuleStates) => set((cur) => (JSON.stringify(cur) === JSON.stringify(s) ? cur : s)), []);
  const refresh = useCallback(() => { api.get<ModuleStates>('/api/modules').then(setStates).catch(() => undefined); }, [setStates]);
  useEffect(() => {
    window.addEventListener('srp:modules', refresh);
    return () => window.removeEventListener('srp:modules', refresh);
  }, [refresh]);
  const value = useMemo<Ctx>(() => ({
    level: (id) => states[id]?.level ?? 'off', inSidebar: (id) => !!states[id]?.sidebar, named: (id) => !!states[id]?.manager,
    navHidden: (id) => !!states.hiddenNav?.includes(id), setStates, refresh,
  }), [states, setStates, refresh]);
  return <ModulesCtx.Provider value={value}>{children}</ModulesCtx.Provider>;
}
