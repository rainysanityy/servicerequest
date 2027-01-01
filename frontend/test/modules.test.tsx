import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { ModulesProvider } from '../src/components/Modules';
import { ModulesAdmin } from '../src/pages/AdminModules';
import { ThemeProvider } from '../src/theme/ThemeProvider';
import themeScript from '../public/theme.js?raw';
import palette from '../src/theme/prism-palette.json';
import type { AreaId, ModuleId, ModuleLevel, ModuleStates, NavId, Role } from '../src/api/types';
import { mockApi, renderRoute } from './helpers';
import { auth, testUser } from './mocks';

vi.mock('../src/auth/keycloak', async () => (await import('./mocks')).keycloakMock);
vi.mock('../src/auth/AuthProvider', async () => ({ ...(await import('./mocks')).authMock, RequireRole: () => null, logout: () => undefined }));

type Levels = Record<ModuleId, ModuleLevel> & Partial<Record<AreaId, ModuleLevel>>;
const REST = { links: 'use', stats: 'use', assistant: 'use', feedback: 'use' } as const;
const states = (l: Levels, hidden: ModuleId[] = [], named: ModuleId[] = []) =>
  Object.fromEntries(Object.entries({ ...REST, ...l }).map(([m, level]) => [m, { level, sidebar: level !== 'off' && !hidden.includes(m as ModuleId), manager: named.includes(m as ModuleId) }])) as unknown as ModuleStates;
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

  it('Terminverwalter: Menüpunkt und Kalender, aber kein Support', async () => {
    signIn({ fleet: 'off', rooms: 'off', appointments: 'manage' });
    auth.me = { ...auth.me, modules: states({ fleet: 'off', rooms: 'off', appointments: 'manage' }, [], ['appointments']) };
    mockApi({ 'GET /api/appointments': { minutes: 30, place: '', hint: '', maxOpen: 2, mine: [], days: [] } });
    open('/termine');
    expect((await screen.findAllByRole('link', { name: 'Terminbuchung' })).length).toBeGreaterThan(0);
    expect(await screen.findByRole('link', { name: 'Kalender des UHD' })).toBeInTheDocument();
    for (const name of ['Einstellungen', 'Support', 'Admin']) expect(screen.queryByRole('link', { name })).not.toBeInTheDocument();
  });

  it('aus der Seitenleiste ausgeblendet bleibt ein Bereich im Katalog, ausgeschaltet nicht', async () => {
    signIn({ fleet: 'use', rooms: 'off', appointments: 'off' });
    auth.me = { ...auth.me, modules: states({ fleet: 'use', rooms: 'off', appointments: 'off' }, ['fleet']) };
    const items = [{ id: 'maus', category_id: 'hardware', name: 'Maus', description: '', requires_approval: false, allow_group: false, popular: false, keywords: '', icon: '' }];
    mockApi({ 'GET /api/catalog': { categories: [{ id: 'hardware', name: 'Hardware', description: '', icon: 'devices', items }] } });
    open('/katalog');
    const bookings = await screen.findByRole('region', { name: 'Buchungen' });
    expect(within(bookings).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/fahrzeuge']);
    expect(within(screen.getByRole('region', { name: 'Geräte & Telefonie' })).getByRole('link', { name: /Maus/ })).toBeInTheDocument();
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

describe('Menüpunkte ausblenden', () => {
  const none = { fleet: 'off', rooms: 'off', appointments: 'off' } as const;
  it('ausgeblendete Punkte fehlen links und stehen im Kontomenü, Admin bleibt', async () => {
    signIn(none, 'first-level', 'admin');
    auth.me = { ...auth.me, modules: { ...states(none), hiddenNav: ['start', 'links', 'support', 'accounts', 'news'] } };
    mockApi({ 'GET /api/tickets/summary': { approver_requests: '2' } });
    open('/gibt-es-nicht');
    await screen.findByText('Seite nicht gefunden');
    const names = within(screen.getByRole('navigation', { name: 'Hauptnavigation' })).getAllByRole('link').map((a) => a.textContent);
    expect(names).toEqual(['', 'Katalog', 'Meine Tickets', 'Statistik', 'Admin']);
    expect(screen.queryByRole('button', { name: 'Neuigkeiten' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Benutzermenü/ }));
    const menu = within(screen.getByRole('menu'));
    for (const [name, to] of [[/^Start/, '/'], [/^Links/, '/links'], [/^Support/, '/support'], [/^Konten/, '/konten']] as const) expect(menu.getByRole('menuitem', { name })).toHaveAttribute('href', to);
    expect(await menu.findByLabelText('2 offen')).toBeInTheDocument();
    expect(menu.queryByRole('menuitem', { name: /^(Katalog|Statistik)/ })).not.toBeInTheDocument();
    expect(menu.getByRole('menuitem', { name: /^Neuigkeiten/ })).not.toHaveClass('menu-only-mobile');
  });
});

describe('Admin → Bereiche je Rolle', () => {
  type S = Record<AreaId, { enabled: boolean; roles: Record<Role, boolean>; uhdEdits?: boolean; manager?: boolean; managers?: object[] }> & { hiddenNav: Record<Role, NavId[]> };
  /** Server mit Gedächtnis */
  const server = () => {
    const on = () => ({ enabled: true, roles: { user: true, 'first-level': true, admin: true } });
    const booking = () => ({ manager: true, managers: [] });
    const s: S = { fleet: { ...on(), ...booking() }, rooms: { ...on(), ...booking() }, appointments: { ...on(), ...booking() }, links: { ...on(), uhdEdits: true }, stats: on(), assistant: on(), feedback: on(), hiddenNav: { user: [], 'first-level': [], admin: [] } };
    const areas = (Object.keys(s) as (keyof S)[]).filter((k): k is AreaId => k !== 'hiddenNav');
    const put = (a: AreaId) => ({ body }: { body: unknown }) => {
      const b = body as { role?: Role | 'manager'; on?: boolean };
      if (b.role === 'manager') s[a].manager = !!b.on; else if (b.role) s[a].roles[b.role] = !!b.on; else Object.assign(s[a], b);
      return structuredClone(s);
    };
    signIn({ fleet: 'manage', rooms: 'manage', appointments: 'manage' }, 'first-level', 'admin');
    return mockApi({
      'GET /api/admin/modules': () => structuredClone(s), 'GET /api/modules': states({ fleet: 'manage', rooms: 'manage', appointments: 'manage' }),
      ...Object.fromEntries(areas.map((a) => [`PUT /api/admin/modules/${a}`, put(a)])),
      'PUT /api/admin/navigation/tickets': ({ body }: { body: unknown }) => {
        const b = body as { role: Role; on: boolean };
        s.hiddenNav[b.role] = b.on ? [] : ['tickets'];
        return structuredClone(s);
      },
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

  it('Verwalter haben nur bei den Buchungen einen Schalter', async () => {
    const { calls } = server();
    show();
    await userEvent.click(await screen.findByRole('switch', { name: 'Terminbuchung für Verwalter' }));
    await waitFor(() => expect(sw('Terminbuchung für Verwalter')).not.toBeChecked());
    expect(calls.find((c) => c.method === 'PUT')).toMatchObject({ path: '/api/admin/modules/appointments', body: { role: 'manager', on: false } });
    expect(screen.getAllByRole('switch', { name: /für Verwalter$/ })).toHaveLength(3);
    expect(screen.getByText('Terminverwalter: noch niemand.')).toBeInTheDocument();
  });

  it('blendet einen Menüpunkt für eine Rolle aus', async () => {
    const { calls } = server();
    show();
    await userEvent.click(await screen.findByRole('switch', { name: 'Menüpunkt Meine Tickets für Mitarbeitende' }));
    await waitFor(() => expect(sw('Menüpunkt Meine Tickets für Mitarbeitende')).not.toBeChecked());
    expect(calls.find((c) => c.method === 'PUT')).toMatchObject({ path: '/api/admin/navigation/tickets', body: { role: 'user', on: false } });
    expect(sw('Menüpunkt Meine Tickets für UHD')).toBeChecked();
    expect(screen.queryByRole('switch', { name: /Menüpunkt (Admin|Support für Mitarbeitende)/ })).not.toBeInTheDocument();
    // Ist der Bereich für die Rolle aus, gibt es auch keinen Menüpunkt
    await userEvent.click(sw('Links für UHD'));
    await waitFor(() => expect(sw('Menüpunkt Links für UHD')).toBeDisabled());
    // Buchungen stehen in derselben Tabelle, das frühere Häkchen gibt es nicht mehr
    expect(sw('Menüpunkt Raumbuchung für UHD')).toBeEnabled();
    expect(screen.queryByRole('checkbox', { name: /Menüpunkt für alle/ })).not.toBeInTheDocument();
  });

  it('warnt, wenn niemand mehr die Termine sieht', async () => {
    server();
    show();
    await userEvent.click(await screen.findByRole('switch', { name: 'Terminbuchung für UHD' }));
    expect(await screen.findByText(/weder UHD noch Terminverwalter sehen sie/)).toBeInTheDocument();
  });
});

describe('Blur-Effekt', () => {
  const none = { fleet: 'off', rooms: 'off', appointments: 'off' } as const;
  const blur = () => document.documentElement.dataset['blur'];
  const toggle = async () => {
    await userEvent.click(await screen.findByRole('button', { name: /^Benutzermenü/ }));
    return screen.getByRole('switch', { name: 'Blur-Effekt' });
  };
  afterEach(() => localStorage.clear());

  it('ist eingeschaltet, lässt sich im Kontomenü ausschalten und bleibt nach dem Neuladen aus', async () => {
    signIn(none);
    mockApi({});
    const first = open('/gibt-es-nicht');
    const sw = await toggle();
    expect(sw).toBeChecked();
    expect(blur()).toBe('on');
    await userEvent.click(sw);
    expect(blur()).toBeUndefined();
    first.unmount();
    open('/gibt-es-nicht');
    expect(await toggle()).not.toBeChecked();
    expect(blur()).toBeUndefined();
  });

  it('Acryl und Körnung sind an, einzeln abschaltbar und bleiben nach dem Neuladen aus', async () => {
    signIn(none);
    mockApi({});
    const data = document.documentElement.dataset;
    const first = open('/gibt-es-nicht');
    await toggle();
    expect([data['acrylic'], data['grain']]).toEqual(['on', 'on']);
    await userEvent.click(screen.getByRole('switch', { name: 'Acryl-Effekt' }));
    expect([data['blur'], data['acrylic'], data['grain']]).toEqual(['on', undefined, 'on']);
    await userEvent.click(screen.getByRole('switch', { name: 'Körnung' }));
    first.unmount();
    open('/gibt-es-nicht');
    await toggle();
    expect([data['blur'], data['acrylic'], data['grain']]).toEqual(['on', undefined, undefined]);
  });

  it('wer den Blur-Effekt früher ausgeschaltet hat, bekommt weder Acryl noch Körnung; Körnung geht auch allein', async () => {
    localStorage.setItem('srp.theme.v1', JSON.stringify({ theme: 'light', blur: false }));
    signIn(none);
    mockApi({});
    const data = document.documentElement.dataset;
    open('/gibt-es-nicht');
    await toggle();
    expect([data['blur'], data['acrylic'], data['grain']]).toEqual([undefined, undefined, undefined]);
    expect(screen.getByRole('switch', { name: 'Acryl-Effekt' })).toBeDisabled();
    await userEvent.click(screen.getByRole('switch', { name: 'Körnung' }));
    expect([data['blur'], data['grain']]).toEqual([undefined, 'on']);
  });

  /** Betriebssystem mit umschaltbarem Farbmodus */
  function osScheme(dark: boolean) {
    const mq = Object.assign(new EventTarget(), { matches: dark });
    vi.stubGlobal('matchMedia', (q: string) => (q.includes('prefers-color-scheme') ? mq : Object.assign(new EventTarget(), { matches: false })));
    return (d: boolean) => act(() => { mq.matches = d; mq.dispatchEvent(Object.assign(new Event('change'), { matches: d })); });
  }
  const theme = () => document.documentElement.dataset['theme'];

  it('Hell/Dunkel folgt dem Betriebssystem, auch bei offener Seite; der Knopf wechselt und führt zurück zu „Automatisch“', async () => {
    localStorage.clear();
    const setOs = osScheme(true);
    signIn(none);
    mockApi({});
    open('/gibt-es-nicht');
    await userEvent.click(await screen.findByRole('button', { name: /^Farbmodus: Automatisch \(aktiv: dunkel\)\. Wechseln zu Hell$/ }));
    expect(theme()).toBe('light');
    setOs(false); setOs(true);
    expect(theme()).toBe('light');
    await userEvent.click(screen.getByRole('button', { name: /^Farbmodus: Hell .*Wechseln zu Automatisch$/ }));
    expect(theme()).toBe('dark');
    setOs(false);
    expect(theme()).toBe('light');
  });

  it('alte Einträge mit „mode“ beginnen wieder mit „Automatisch“, eine neue feste Wahl bleibt', async () => {
    localStorage.setItem('srp.theme.v1', JSON.stringify({ mode: 'light', look: 'apple', blur: false, v: 5 }));
    osScheme(true);
    signIn(none);
    mockApi({});
    const first = open('/gibt-es-nicht');
    await waitFor(() => expect(document.documentElement.dataset).toMatchObject({ theme: 'dark', look: 'prism' }));
    expect(document.documentElement.dataset['blur']).toBeUndefined();
    first.unmount();
    localStorage.setItem('srp.theme.v1', JSON.stringify({ theme: 'light' }));
    open('/gibt-es-nicht');
    await waitFor(() => expect(theme()).toBe('light'));
  });

  it('theme.js setzt vor dem ersten Zeichnen denselben Modus und Hintergrund wie das Portal', () => {
    const root = document.documentElement;
    for (const [dark, stored, want] of [[true, null, 'dark'], [false, null, 'light'], [true, 'light', 'light'], [false, 'dark', 'dark'], [false, 'system', 'light']] as const) {
      localStorage.setItem('srp.theme.v1', JSON.stringify({ theme: stored }));
      osScheme(dark);
      new Function(themeScript)();
      expect(root.dataset['theme']).toBe(want);
      expect(root.style.getPropertyValue('--md-sys-color-surface')).toBe(palette[want].bg);
    }
  });
});
