import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { ModulesProvider } from '../src/components/Modules';
import { ModulesAdmin } from '../src/pages/AdminModules';
import { ThemeProvider } from '../src/theme/ThemeProvider';
import type { ModuleLevels, Role } from '../src/api/types';
import { mockApi, renderRoute } from './helpers';
import { auth, testUser } from './mocks';

vi.mock('../src/auth/keycloak', async () => (await import('./mocks')).keycloakMock);
vi.mock('../src/auth/AuthProvider', async () => ({ ...(await import('./mocks')).authMock, RequireRole: () => null, logout: () => undefined }));

const signIn = (modules: ModuleLevels, ...roles: Role[]) => { auth.me = { ...testUser, roles: ['user', ...roles], modules }; };
afterEach(() => { auth.me = testUser; });
const open = (path: string) => renderRoute(path, '*', <ThemeProvider><ModulesProvider><App /></ModulesProvider></ThemeProvider>);

describe('Fahrzeugbuchung und Raumbuchung abschalten', () => {
  it.each([['/fahrzeuge/buchen'], ['/raeume']])('ausgeschaltet: %s gibt es auch für die Administration nicht', async (path) => {
    signIn({ fleet: 'off', rooms: 'off' }, 'first-level', 'admin');
    const { calls } = mockApi({});
    open(path);
    expect(await screen.findByText('Seite nicht gefunden')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Fahrzeugbuchung|Raumbuchung/ })).not.toBeInTheDocument();
    expect(calls.some((c) => /^\/api\/(fleet|rooms)/.test(c.path))).toBe(false);
  });

  it('jeder Bereich hat seinen eigenen Menüpunkt', async () => {
    signIn({ fleet: 'off', rooms: 'use' });
    mockApi({});
    open('/gibt-es-nicht');
    expect((await screen.findAllByRole('link', { name: 'Raumbuchung' })).length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: 'Fahrzeugbuchung' })).not.toBeInTheDocument();
  });

  it('Ausschalten erst nach Rückfrage', async () => {
    signIn({ fleet: 'manage', rooms: 'manage' }, 'admin');
    const state = (fleet: boolean) => ({ fleet: { enabled: fleet, managers: [] }, rooms: { enabled: true, managers: [] } });
    const { calls } = mockApi({
      'GET /api/admin/modules': state(true), 'PUT /api/admin/modules/fleet': state(false), 'GET /api/modules': { fleet: 'off', rooms: 'manage' },
    });
    renderRoute('/admin/bereiche', '*', <ModulesProvider><ModulesAdmin /></ModulesProvider>);
    await userEvent.click(await screen.findByRole('switch', { name: 'Fahrzeugbuchung für alle sichtbar' }));
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Fahrzeugbuchung ausschalten?' })).getByRole('button', { name: 'Ausschalten' }));
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Fahrzeugbuchung für alle sichtbar' })).not.toBeChecked());
    expect(calls.find((c) => c.method === 'PUT')).toMatchObject({ path: '/api/admin/modules/fleet', body: { enabled: false } });
    expect(screen.getByRole('switch', { name: 'Raumbuchung für alle sichtbar' })).toBeChecked();
  });
});
