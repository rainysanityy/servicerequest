import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { ModulesProvider } from '../src/components/Modules';
import { ModulesAdmin } from '../src/pages/AdminModules';
import { ThemeProvider } from '../src/theme/ThemeProvider';
import type { AreaId, ModuleId, ModuleLevel, ModuleStates, Role } from '../src/api/types';
import { mockApi, renderRoute } from './helpers';
import { auth, testUser } from './mocks';

vi.mock('../src/auth/keycloak', async () => (await import('./mocks')).keycloakMock);
vi.mock('../src/auth/AuthProvider', async () => ({ ...(await import('./mocks')).authMock, RequireRole: () => null, logout: () => undefined }));

type Levels = Record<ModuleId, ModuleLevel> & Partial<Record<AreaId, ModuleLevel>>;
const REST = { links: 'use', stats: 'use', assistant: 'use', feedback: 'use' } as const;
const states = (l: Levels, hidden: ModuleId[] = []) =>
  Object.fromEntries(Object.entries({ ...REST, ...l }).map(([m, level]) => [m, { level, sidebar: level !== 'off' && !hidden.includes(m as ModuleId) }])) as ModuleStates;
const signIn = (l: Levels, ...roles: Role[]) => { auth.me = { ...testUser, roles: ['user', ...roles], modules: states(l) }; };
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

  it('Links, Statistik, Assistent und Feedback aus: weder Menüpunkt noch Suchfeld noch Seite', async () => {
    const off = { fleet: 'off', rooms: 'off', appointments: 'off' } as const;
    signIn(off);
    mockApi({});
    const first = open('/gibt-es-nicht');
    const names = () => screen.queryAllByRole('link', { name: /^(Links|Statistik)$/ }).length + screen.queryAllByRole('button', { name: /Suchen oder Problem|Feedback/ }).length;
    await screen.findByText('Seite nicht gefunden');
    expect(names()).toBeGreaterThanOrEqual(6);
    first.unmount();
    signIn({ ...off, links: 'off', stats: 'off', assistant: 'off', feedback: 'off' }, 'first-level', 'admin');
    const { calls } = mockApi({});
    for (const path of ['/links', '/statistik']) {
      const page = open(path);
      expect(await screen.findByText('Seite nicht gefunden')).toBeInTheDocument();
      expect(names()).toBe(0);
      expect(screen.queryAllByRole('link', { name: 'Admin' }).length).toBeGreaterThan(0);
      page.unmount();
    }
    expect(calls.some((c) => /^\/api\/(links|stats)/.test(c.path))).toBe(false);
  });
});

describe('Admin → Bereiche je Rolle', () => {
  type S = Record<AreaId, { enabled: boolean; roles: Record<Role, boolean>; sidebar?: boolean; uhdEdits?: boolean; managers?: object[] }>;
  /** Server mit Gedächtnis */
  const server = () => {
    const on = () => ({ enabled: true, roles: { user: true, 'first-level': true, admin: true } });
    const s: S = { fleet: { ...on(), sidebar: true, managers: [] }, rooms: { ...on(), sidebar: true }, appointments: { ...on(), sidebar: true }, links: { ...on(), uhdEdits: true }, stats: on(), assistant: on(), feedback: on() };
    const put = (a: AreaId) => ({ body }: { body: unknown }) => {
      const b = body as { role?: Role; on?: boolean };
      if (b.role) s[a].roles[b.role] = !!b.on; else Object.assign(s[a], b);
      return structuredClone(s);
    };
    signIn({ fleet: 'manage', rooms: 'manage', appointments: 'manage' }, 'first-level', 'admin');
    return mockApi({
      'GET /api/admin/modules': () => structuredClone(s), 'GET /api/modules': states({ fleet: 'manage', rooms: 'manage', appointments: 'manage' }),
      ...Object.fromEntries((Object.keys(s) as AreaId[]).map((a) => [`PUT /api/admin/modules/${a}`, put(a)])),
    });
  };
  const show = () => renderRoute('/admin/bereiche', '*', <ModulesProvider><ModulesAdmin /></ModulesProvider>);
  const sw = (name: string) => screen.getByRole('switch', { name });

  it('schaltet einen Bereich für eine Rolle einzeln', async () => {
    const { calls } = server();
    show();
    await userEvent.click(await screen.findByRole('switch', { name: 'Links für Mitarbeitende' }));
    await waitFor(() => expect(sw('Links für Mitarbeitende')).not.toBeChecked());
    expect(calls.find((c) => c.method === 'PUT')).toMatchObject({ path: '/api/admin/modules/links', body: { role: 'user', on: false } });
    expect(sw('Links für UHD')).toBeChecked();
    expect(sw('Statistik für Mitarbeitende')).toBeChecked();
    await userEvent.click(screen.getByRole('checkbox', { name: /UHD darf Links bearbeiten/ }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'PUT')[1]?.body).toEqual({ uhdEdits: false }));
  });

  it('für alle ausschalten erst nach Rückfrage; die Rollen bleiben gespeichert', async () => {
    const { calls } = server();
    show();
    await userEvent.click(await screen.findByRole('switch', { name: 'Fahrzeugbuchung einschalten' }));
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Fahrzeugbuchung ausschalten?' })).getByRole('button', { name: 'Ausschalten' }));
    await waitFor(() => expect(sw('Fahrzeugbuchung einschalten')).not.toBeChecked());
    expect(calls.find((c) => c.method === 'PUT')).toMatchObject({ path: '/api/admin/modules/fleet', body: { enabled: false } });
    expect(sw('Fahrzeugbuchung für UHD')).toBeDisabled();
    expect(sw('Fahrzeugbuchung für UHD')).toBeChecked();
    expect(sw('Raumbuchung einschalten')).toBeChecked();
  });

  it('warnt, wenn niemand mehr die Termine sieht', async () => {
    server();
    show();
    await userEvent.click(await screen.findByRole('switch', { name: 'Terminbuchung für UHD' }));
    expect(await screen.findByText(/der UHD sieht sie aber nicht/)).toBeInTheDocument();
  });
});
