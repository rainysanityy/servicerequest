import { vi } from 'vitest';
import type { Level, Me, RightArea, Role } from '../src/api/types';

/** Keycloak ersetzen: fester Token, kein Redirect. */
export const keycloakMock = {
  getRuntimeConfig: () => ({ supportPhone: '100' }),
  logout: vi.fn(),
  accountUrl: () => '#',
  getAccessToken: vi.fn(async () => 'test-token'),
  keycloak: vi.fn(() => ({ login: vi.fn(async () => undefined) })),
};

/** Rechte mit überall gleicher Stufe, einzelne Bereiche abweichend. */
export const rights = (level: Level, over: Partial<Record<RightArea, Level>> = {}): Record<RightArea, Level> =>
  ({ accounts: level, approvers: level, stats: level, stock: level, onbehalf: level, transfer: level, links: level, ...over });

export const testUser: Me = {
  sub: 'u-1', username: '61234567', name: 'Anna Müller', email: 'anna.mueller@firma.de', roles: ['user'], links: 'read', multiSite: false, sites: [], rights: rights('none'),
  viewSites: [], seesAllSites: false, homeSite: null, homeChoices: [], chooseSite: false,
};

/** Angemeldete Person für useAuth (Rollen je Test änderbar). */
export const auth = { me: testUser };
export const authMock = {
  useAuth: () => ({ me: auth.me, hasRole: (...roles: Role[]) => auth.me.roles.some((r) => roles.includes(r)), setHomeSite: () => undefined }),
};
