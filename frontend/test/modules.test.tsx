import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { ModulesProvider } from '../src/components/Modules';
import { ModulesAdmin } from '../src/pages/AdminModules';
import { ThemeProvider } from '../src/theme/ThemeProvider';
import type { ModuleId, ModuleLevel, ModuleStates, Role } from '../src/api/types';
import { mockApi, renderRoute } from './helpers';
import { auth, testUser } from './mocks';

vi.mock('../src/auth/keycloak', async () => (await import('./mocks')).keycloakMock);
vi.mock('../src/auth/AuthProvider', async () => ({ ...(await import('./mocks')).authMock, RequireRole: () => null, logout: () => undefined }));

const states = (l: Record<ModuleId, ModuleLevel>, hidden: ModuleId[] = []) =>
  Object.fromEntries(Object.entries(l).map(([m, level]) => [m, { level, sidebar: level !== 'off' && !hidden.includes(m as ModuleId) }])) as ModuleStates;
const signIn = (l: Record<ModuleId, ModuleLevel>, ...roles: Role[]) => { auth.me = { ...testUser, roles: ['user', ...roles], modules: states(l) }; };
afterEach(() => { auth.me = testUser; });
const open = (path: string) => renderRoute(path, '*', <ThemeProvider><ModulesProvider><App /></ModulesProvider></ThemeProvider>);

describe('Fahrzeugbuchung und Raumbuchung abschalten', () => {
  it.each([['/fahrzeuge/buchen'], ['/raeume']])('ausgeschaltet: %s gibt es auch für die Administration nicht', async (path) => {
    signIn({ fleet: 'off', rooms: 'off', appointments: 'off' }, 'first-level', 'admin');
    const { calls } = mockApi({});
    open(path);
    expect(await screen.findByText('Seite nicht gefunden')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Fahrzeugbuchung|Raumbuchung/ })).not.toBeInTheDocument();
    expect(calls.some((c) => /^\/api\/(fleet|rooms)/.test(c.path))).toBe(false);
  });

  it('jeder Bereich hat seinen eigenen Menüpunkt', async () => {
    signIn({ fleet: 'off', rooms: 'use', appointments: 'off' });
    mockApi({});
    open('/gibt-es-nicht');
    expect((await screen.findAllByRole('link', { name: 'Raumbuchung' })).length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: 'Fahrzeugbuchung' })).not.toBeInTheDocument();
  });

  it('aus der Seitenleiste ausgeblendet bleibt ein Bereich im Katalog, ausgeschaltet nicht', async () => {
    signIn({ fleet: 'use', rooms: 'off', appointments: 'off' });
    auth.me = { ...auth.me, modules: states({ fleet: 'use', rooms: 'off', appointments: 'off' }, ['fleet']) };
    const items = [{ id: 'maus', category_id: 'hardware', name: 'Maus', description: '', requires_approval: false, allow_group: false, popular: false, keywords: '' }];
    mockApi({ 'GET /api/catalog': { categories: [{ id: 'hardware', name: 'Hardware', description: '', icon: 'devices', items }] } });
    open('/katalog');
    const bookings = await screen.findByRole('region', { name: 'Buchungen' });
    expect(within(bookings).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/fahrzeuge']);
    expect(within(screen.getByRole('region', { name: 'IT-Anfragen' })).getByRole('link', { name: /Maus/ })).toBeInTheDocument();
    for (const nav of screen.getAllByRole('navigation')) expect(within(nav).queryByRole('link', { name: 'Fahrzeugbuchung' })).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Katalog durchsuchen'), 'auto');
    expect(screen.getByRole('link', { name: /Fahrzeugbuchung/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Maus/ })).not.toBeInTheDocument();
  });

  it('Ausschalten erst nach Rückfrage', async () => {
    signIn({ fleet: 'manage', rooms: 'manage', appointments: 'manage' }, 'admin');
    const state = (fleet: boolean) => ({ fleet: { enabled: fleet, sidebar: true, managers: [] }, rooms: { enabled: true, sidebar: true }, appointments: { enabled: true, sidebar: true } });
    const { calls } = mockApi({
      'GET /api/admin/modules': state(true), 'PUT /api/admin/modules/fleet': state(false), 'GET /api/modules': states({ fleet: 'off', rooms: 'manage', appointments: 'manage' }),
    });
    renderRoute('/admin/bereiche', '*', <ModulesProvider><ModulesAdmin /></ModulesProvider>);
    await userEvent.click(await screen.findByRole('switch', { name: 'Fahrzeugbuchung einschalten' }));
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Fahrzeugbuchung ausschalten?' })).getByRole('button', { name: 'Ausschalten' }));
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Fahrzeugbuchung einschalten' })).not.toBeChecked());
    expect(calls.find((c) => c.method === 'PUT')).toMatchObject({ path: '/api/admin/modules/fleet', body: { enabled: false } });
    expect(screen.getByRole('switch', { name: 'Raumbuchung einschalten' })).toBeChecked();
  });
});
