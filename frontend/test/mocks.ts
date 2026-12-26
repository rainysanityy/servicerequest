import { vi } from 'vitest';
import type { Me, Role } from '../src/api/types';

/** Keycloak ersetzen: fester Token, kein Redirect. */
export const keycloakMock = {
  accountUrl: () => '#',
  logout: () => undefined,
  getAccessToken: vi.fn(async () => 'test-token'),
  keycloak: vi.fn(() => ({ login: vi.fn(async () => undefined) })),
};

export const testUser: Me = {
  sub: 'u-1', username: '61234567', name: 'Anna Müller', email: 'anna.mueller@firma.de', roles: ['user'],
};

/** Angemeldete Person für useAuth (Rollen je Test änderbar). */
export const auth = { me: testUser };
export const authMock = {
  useAuth: () => ({ me: auth.me, hasRole: (...roles: Role[]) => auth.me.roles.some((r) => roles.includes(r)) }),
};
