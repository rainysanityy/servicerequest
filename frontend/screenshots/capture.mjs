// =============================================================================
// Erzeugt README-Screenshots der Oberfläche mit Playwright.
// Keycloak (OIDC) und die API werden per Request-Interception mit Beispieldaten
// simuliert – der Produktionscode bleibt unverändert, es läuft kein Backend.
//
//   npm run build && npx vite preview --port 4173 &
//   node screenshots/capture.mjs http://localhost:4173 ../docs/screenshots
// =============================================================================
import { chromium } from 'playwright';
import { mkdirSync, readFileSync } from 'node:fs';

const BASE = process.argv[2] ?? 'http://localhost:4173';
const OUT = process.argv[3] ?? '../docs/screenshots';
mkdirSync(OUT, { recursive: true });

const now = Date.now();
const ago = (h) => new Date(now - h * 3600_000).toISOString();
const inH = (h) => new Date(now + h * 3600_000).toISOString();

// ------------------------------------------------------------------ Personen
const SITES = [{ id: 's1', name: 'Hauptstandort' }, { id: 's2', name: 'Nebenstandort' }];
const RIGHTS = (level, over = {}) => ({ accounts: level, approvers: level, stats: level, stock: level, onbehalf: level, transfer: level, links: level, ...over });
const HOME = { homeSite: SITES[0], homeChoices: SITES, chooseSite: false, viewSites: [], seesAllSites: false };
const PERSONAS = {
  anna: { sub: 'u-anna', username: 'anna.mueller', name: 'Anna Müller', email: 'anna.mueller@example.com', roles: ['user'], links: 'read', sites: [], rights: RIGHTS('none'), ...HOME },
  uwe: { sub: 'u-uwe', username: 'uwe.helpdesk', name: 'Uwe Helpdesk', email: 'uwe.helpdesk@example.com', roles: ['user', 'first-level'], links: 'write', sites: [SITES[0]], rights: RIGHTS('write'), ...HOME, seesAllSites: true },
  alex: { sub: 'u-alex', username: 'alex.admin', name: 'Alex Admin', email: 'alex.admin@example.com', roles: ['user', 'first-level', 'admin'], links: 'write', sites: [SITES[0]], rights: RIGHTS('write'), ...HOME, seesAllSites: true },
};

// ------------------------------------------------------------------ Stammdaten
const STATUS = {
  new: ['Neu', 'primary', false], in_progress: ['In Bearbeitung', 'tertiary', false],
  waiting_for_user: ['Rückfrage', 'warning', false], waiting_for_approval: ['Wartet auf Freigabe', 'secondary', false],
  resolved: ['Gelöst', 'success', false], closed: ['Geschlossen', 'neutral', true],
  rejected: ['Abgelehnt', 'error', true], withdrawn: ['Zurückgezogen', 'neutral', true],
};
const statuses = Object.entries(STATUS).map(([code, [label, color_role, is_final]], i) => ({
  code, label, color_role, is_final, description: '', sort_order: (i + 1) * 10,
}));

// Katalog direkt aus den SQL-Migrationen lesen (bleibt automatisch synchron)
const MIG = new URL('../../backend/migrations/', import.meta.url);
const sql = ['002_seed.sql', '003_catalog_v2.sql', '004_catalog_v3.sql'].map((f) => readFileSync(new URL(f, MIG), 'utf8')).join('\n');
const CATS = [
  ['accounts', 'Onboarding', 'Neue Mitarbeitende: Hardware und Berechtigungen in einem Antrag', 'person_add'],
  ['hardware', 'Hardware', 'Hardware und Zubehör, neues Notebook, Neuinstallation', 'laptop'],
  ['workplace', 'Arbeitsplatz & Netzwerk', 'Umzug (Bürowechsel) melden, LAN-Port beantragen', 'lan'],
  ['software', 'Software', 'Beliebige Software per Freitext anfragen', 'apps'],
  ['telephony', 'Telefonie', 'Softphone oder Hardphone, neue Rufnummer oder Wunschnummer', 'call'],
  ['access', 'Berechtigungen & VPN', 'Mail-Postfächer, Fileservice (Laufwerke), VPN-Zugang', 'key'],
  ['vm', 'Server & VMs', 'Virtuelle Maschinen mit individuellen Ressourcen', 'dns'],
  ['certificates', 'Zertifikate', 'SSL/TLS- und Mail-Verschlüsselungszertifikate: neu, sperren, Verlust melden', 'verified'],
  ['general', 'Allgemeine IT-Anfrage', 'Fragen, Störungen und alles Weitere', 'help'],
];
const OLD = new Set(['Notebook anfordern', 'Monitor / Dockingstation', 'Zubehör', 'Software installieren', 'Gruppenmitgliedschaft / Share-Zugriff',
  // durch Katalog v3 (004) abgelöst
  'Hardware-Bundle (mehrere Geräte)', 'APC', 'Monitor', 'Mobiltelefon', 'Tablet', 'Maus', 'Tastatur', 'Webcam', 'Netzlaufwerk-Zugriff',
  'Mail-Postfach-Zugriff', 'Neues Benutzerkonto', 'Telefon bestellen (Softphone / Hardphone)', 'SSL/TLS-Serverzertifikat', 'E-Mail-Zertifikat (S/MIME)']);
const ITEM_RE = /\('([a-z-]+)', '([^']+)', '([^']*)', '(\w+)', (TRUE|FALSE), (TRUE|FALSE), (\d+),\s*'(\{[\s\S]*?\})'::jsonb\)/g;
let k = 0;
const allItems = [...sql.matchAll(ITEM_RE)]
  .filter((m) => !OLD.has(m[2]))
  .map((m) => ({
    id: `bbbbbbbb-0000-4000-8000-${String(++k).padStart(12, '0')}`, category_id: m[1], name: m[2], description: m[3],
    default_priority: m[4], requires_approval: m[5] === 'TRUE', popular: m[6] === 'TRUE', sort_order: Number(m[7]), keywords: '',
    form_schema: JSON.parse(m[8].replace(/''/g, "'")), active: true,
  }));
const byName = (n) => allItems.find((i) => i.name === n);
const catalog = { categories: CATS.map(([id, name, description, icon]) => ({
  id, name, description, icon,
  items: allItems.filter((i) => i.category_id === id).sort((a, b) => a.sort_order - b.sort_order)
    .map(({ form_schema, default_priority, sort_order, active, ...rest }) => rest),
})) };
const HW = byName('Hardware beantragen'), ONBOARD = byName('Onboarding'), VM = byName('Virtuelle Maschine'),
  PHONE = byName('Telefonie beantragen'), PERM = byName('Berechtigungen Mail & Fileservice');

// ------------------------------------------------------------------ Tickets
const P = PERSONAS;
let seq = 1040;
function ticket(title, status, priority, cat, item, requester, assignee, createdH, updatedH, extra = {}) {
  const [label, color, final] = STATUS[status];
  const n = seq++;
  return {
    id: `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, '0')}`, number: `SR-00${n}`, title, status,
    status_label: label, status_color: color, is_final: final, priority, category_id: cat,
    category_name: CATS.find((c) => c[0] === cat)[1], item_name: item,
    requester_sub: requester.sub, requester_name: requester.name,
    assignee_sub: assignee?.sub ?? null, assignee_name: assignee?.name ?? null,
    response_due_at: inH(2), due_at: inH(30), created_at: ago(createdH), updated_at: ago(updatedH),
    resolved_at: status === 'resolved' || final ? ago(updatedH) : null, closed_at: final ? ago(updatedH) : null,
    version: 3, overdue: false, site_id: SITES[0].id, site_name: SITES[0].name, ...extra,
  };
}
const lisa = { sub: 'u-lisa', name: 'Lisa Schneider' }, jonas = { sub: 'u-jonas', name: 'Jonas Weber' },
  mira = { sub: 'u-mira', name: 'Mira Kaya' }, tom = { sub: 'u-tom', name: 'Tom Becker' };

const annaTickets = [
  ticket('Headset und Dockingstation für Notebook', 'resolved', 'medium', 'hardware', 'Hardware beantragen', P.anna, P.uwe, 50, 1.5),
  ticket('Zugriff auf Laufwerk Vertrieb/Angebote', 'waiting_for_user', 'medium', 'access', 'Berechtigungen Mail & Fileservice', P.anna, P.uwe, 26, 3),
  ticket('Onboarding neue Kollegin Vertrieb', 'waiting_for_approval', 'high', 'accounts', 'Onboarding', P.anna, P.uwe, 72, 20),
  ticket('Softphone mit Headset', 'in_progress', 'low', 'telephony', 'Telefonie beantragen', P.anna, P.uwe, 6, 2),
  ticket('VPN-Zugang für Außendienst', 'new', 'medium', 'access', 'VPN-Zugang', P.anna, null, 0.4, 0.4),
  ticket('Zugriff Funktionspostfach vertrieb@', 'closed', 'low', 'access', 'Berechtigungen Mail & Fileservice', P.anna, P.uwe, 400, 380),
];
const queue = [
  ticket('Drucker 3. OG druckt nur leere Seiten', 'new', 'critical', 'general', 'Allgemeine Anfrage / Störung', jonas, null, 0.3, 0.3),
  ticket('Onboarding M. Yilmaz, Einkauf', 'new', 'high', 'accounts', 'Onboarding', lisa, null, 1, 1),
  ticket('VM für Build-Server (8 vCPU / 32 GB)', 'in_progress', 'high', 'vm', 'Virtuelle Maschine', mira, P.uwe, 9, 1, { overdue: true, due_at: ago(1) }),
  ticket('SSL-Zertifikat intranet.example.com', 'waiting_for_approval', 'medium', 'certificates', 'Zertifikat beantragen, sperren oder Verlust melden', tom, P.uwe, 30, 5),
  annaTickets[4],
  annaTickets[1],
  ticket('Mail-Zertifikat verloren (Notebook gestohlen)', 'new', 'high', 'certificates', 'Zertifikat beantragen, sperren oder Verlust melden', jonas, null, 2, 2),
  annaTickets[3],
];

const SR_DETAIL = annaTickets[0];
function detail(t, persona, support) {
  const transitions = support
    ? [['waiting_for_user', 'Rückfrage'], ['waiting_for_approval', 'Wartet auf Freigabe'], ['resolved', 'Gelöst'], ['rejected', 'Abgelehnt']]
    : t.status === 'resolved' ? [['closed', 'Geschlossen'], ['in_progress', 'In Bearbeitung']] : [];
  const tt = support ? { ...t, status: 'in_progress', status_label: 'In Bearbeitung', status_color: 'tertiary', resolved_at: null } : t;
  return {
    ticket: { ...tt, description: 'Für Videokonferenzen am Arbeitsplatz B2.14 und im Homeoffice.',
      form_schema: HW.form_schema, first_response_at: ago(47), anonymized: false, requester_email: support ? P.anna.email : undefined,
      form_data: { personnelNo: '104711', requesterEmail: P.anna.email, department: 'Vertrieb Süd', requestType: 'accessory', currentSerial: 'PF3K9Z21', accHeadset: true, accDock: true, site: 'Hauptverwaltung', building: 'B', room: '2.14', lanPort: 'B2.14-03' } },
    comments: [
      { id: 'c1', body: 'Danke für die Anfrage! Headset und Dockingstation sind bestellt.', internal: false, author_role: 'first-level', author_name: 'Uwe Helpdesk', created_at: ago(46), mine: persona === P.uwe },
      ...(support ? [{ id: 'c2', body: 'Freigabe durch K. Vogel erteilt, Dockingstation aus Lagerbestand reserviert (Inventar DS-31877).', internal: true, author_role: 'first-level', author_name: 'Uwe Helpdesk', created_at: ago(30), mine: true }] : []),
      { id: 'c3', body: 'Super, kann ich beides morgen ab 9 Uhr abholen?', internal: false, author_role: 'user', author_name: 'Anna Müller', created_at: ago(20), mine: persona === P.anna },
      { id: 'c4', body: 'Headset und Dockingstation liegen zu den Servicezeiten am IT-Service-Point zur Abholung bereit.', internal: false, author_role: 'first-level', author_name: 'Uwe Helpdesk', created_at: ago(1.5), mine: persona === P.uwe },
    ],
    events: [
      { event_type: 'created', from_value: null, to_value: 'new', created_at: ago(50), actor_name: 'Anna Müller' },
      { event_type: 'assigned', from_value: null, to_value: 'u-uwe', created_at: ago(47.5), actor_name: 'Uwe Helpdesk' },
      { event_type: 'status', from_value: 'new', to_value: 'in_progress', created_at: ago(47.5), actor_name: 'Uwe Helpdesk' },
      ...(support ? [] : [{ event_type: 'status', from_value: 'in_progress', to_value: 'resolved', created_at: ago(1.5), actor_name: 'Uwe Helpdesk' }]),
    ],
    allowedTransitions: transitions.map(([code, label]) => ({ code, label })),
    viewer: support ? 'support' : 'requester',
    beneficiaries: [],
    approval: null,
    canComment: true,
    canInternalComment: support,
    support: support ? { stock: 'write', transfer: 'write' } : null,
  };
}

const workflow = {
  statuses,
  transitions: [
    ['new', 'withdrawn', 'user'], ['waiting_for_user', 'in_progress', 'user'], ['resolved', 'closed', 'user'], ['resolved', 'in_progress', 'user'],
    ...[['new', 'in_progress'], ['new', 'waiting_for_approval'], ['new', 'rejected'], ['in_progress', 'waiting_for_user'], ['in_progress', 'waiting_for_approval'],
      ['in_progress', 'resolved'], ['in_progress', 'rejected'], ['waiting_for_user', 'in_progress'], ['waiting_for_user', 'resolved'],
      ['waiting_for_approval', 'in_progress'], ['waiting_for_approval', 'rejected'], ['resolved', 'in_progress'], ['resolved', 'closed']]
      .flatMap(([f, t]) => [[f, t, 'first-level'], [f, t, 'admin']]),
    ['closed', 'in_progress', 'admin'], ['rejected', 'in_progress', 'admin'],
  ].map(([from, to, role]) => ({ from, to, role })),
};

const audit = { page: 1, pageSize: 25, total: 1284, items: [
  ['ticket.status', 'ticket', 'SR-001040', 'success', P.uwe, { from: 'in_progress', to: 'resolved', withComment: true }, '10.20.4.17'],
  ['ticket.assign', 'ticket', 'SR-001046', 'success', P.uwe, { from: null, to: 'u-uwe' }, '10.20.4.17'],
  ['authz.denied', 'route', 'GET /api/admin/audit', 'denied', P.anna, { required: ['admin'] }, '10.20.8.53'],
  ['admin.sla.update', 'sla', 'high', 'success', P.alex, { name: 'Hoch – starke Einschränkung', responseMinutes: 60, resolutionMinutes: 480 }, '10.10.0.12'],
  ['ticket.create', 'ticket', 'SR-001044', 'success', P.anna, { category: 'general', priority: 'high' }, '10.20.8.53'],
  ['admin.workflow.update', 'workflow', 'transitions', 'success', P.alex, { before: 45, after: 47 }, '10.10.0.12'],
  ['system.retention', 'system', 'retention', 'success', null, { anonymized_tickets: 12, deleted_audit: 340, cleared_ips: 918, anonymized_users: 3 }, null],
].map(([action, entity_type, entity_id, outcome, actor, details, ip], i) => ({
  id: String(9000 - i), ts: ago(i * 1.7 + 0.2), request_id: `req-${i}`, actor_sub: actor?.sub ?? null, actor_name: actor?.name ?? null,
  actor_roles: actor?.roles ?? [], action, entity_type, entity_id, outcome, client_ip: ip, details,
})) };

// ------------------------------------------------------------------ Statistik-Beispieldaten
function wave(n, base, amp, seed) { return Array.from({ length: n }, (_, i) => Math.max(0, Math.round(base + amp * Math.sin((i + seed) / 2.2) + ((i * 7 + seed * 3) % 5) - 2))); }
function statsFixture(persona) {
  const weeks = Array.from({ length: 12 }, (_, i) => new Date(now - (11 - i) * 7 * 86400_000).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }));
  const days30 = Array.from({ length: 30 }, (_, i) => new Date(now - (29 - i) * 86400_000).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }));
  const resolvedW = wave(12, 62, 14, 1), created = wave(30, 13, 5, 0), resolvedD = wave(30, 12, 4, 2);
  const st = (code, value) => ({ code, label: STATUS[code][0], value });
  const out = { scope: persona.roles.includes('admin') ? 'admin' : persona.roles.includes('first-level') ? 'support' : 'user', days: 30,
    ...(persona.seesAllSites ? { site: 'all', siteName: 'Alle Dienststellen', sites: [{ id: 'all', name: 'Alle Dienststellen' }, ...SITES] }
      : { site: SITES[0].id, siteName: SITES[0].name, sites: [SITES[0]] }), hidden: false,
    general: { openNow: 87, resolved: 274, slaPct: 92.4, avgResolutionHours: 19.6, medianFirstResponseHours: 1.3,
      resolvedWeekly: weeks.map((label, i) => ({ label, value: resolvedW[i] })),
      resolutionByCategory: [['Hardware', 41.2, 88], ['Software', 9.8, 61], ['Telefonie', 22.5, 14], ['Berechtigungen & VPN', 6.1, 57], ['Onboarding', 30.4, 12], ['Server & VMs', 52.0, 9], ['Zertifikate', 14.7, 11], ['Allgemeine IT-Anfrage', 3.2, 22]]
        .map(([label, value, n]) => ({ label, value, n })),
      mine: [st('new', 1), st('in_progress', 1), st('waiting_for_user', 1), st('waiting_for_approval', 1), st('resolved', 1), st('closed', 7), st('rejected', 0), st('withdrawn', 1)] } };
  if (out.scope !== 'user') out.support = {
    openByStatus: [st('new', 18), st('in_progress', 48), st('waiting_for_user', 12), st('waiting_for_approval', 9)],
    openByPriority: [['low', 21], ['medium', 44], ['high', 17], ['critical', 5]].map(([code, value]) => ({ code, value })),
    flow: days30.map((label, i) => ({ label, created: created[i], resolved: resolvedD[i] })),
    aging: [['< 1 Tag', 26], ['1–3 Tage', 29], ['3–7 Tage', 18], ['7–14 Tage', 9], ['> 14 Tage', 5]].map(([label, value]) => ({ label, value })),
    categoryVolume: [['Hardware', 96], ['Software', 64], ['Telefonie', 15], ['Berechtigungen & VPN', 61], ['Onboarding', 13], ['Arbeitsplatz & Netzwerk', 18], ['Server & VMs', 10], ['Zertifikate', 12], ['Allgemeine IT-Anfrage', 31]].map(([label, value]) => ({ label, value })),
    slaByPriority: [['low', 52, 97.1, 6.5], ['medium', 141, 93.6, 2.1], ['high', 64, 88.2, 0.7], ['critical', 17, 82.4, 0.3]].map(([code, resolved, sla_pct, median_first_response_h]) => ({ code, resolved, sla_pct, median_first_response_h })),
    unassigned: 11, overdue: 6, waitingForUser: 12 };
  if (out.scope === 'admin') out.admin = {
    topItems: [['Berechtigungen Mail & Fileservice', 43], ['Hardware beantragen', 38], ['Software anfordern', 34], ['Umzug (Bürowechsel)', 24], ['VPN-Zugang', 21], ['Allgemeine Anfrage / Störung', 19], ['Neuinstallation Notebook', 16], ['Onboarding', 13], ['Telefonie beantragen', 12], ['LAN-Port beantragen', 9]].map(([label, value]) => ({ label, value })),
    outcomes: [st('closed', 236), st('rejected', 19), st('withdrawn', 11)],
    usersWeekly: weeks.map((label, i) => ({ label, value: wave(12, 9, 4, 3)[i] })),
    users: { total: 412, active_30d: 287, admins: 2, uhd: 6, users: 404 },
    deniedFlow: days30.map((label, i) => ({ label, value: [0, 1, 0, 2, 0, 0, 1][i % 7] + (i === 21 ? 9 : 0) })),
    topActions: [['ticket.comment', 512], ['ticket.status', 431], ['ticket.create', 298], ['ticket.assign', 244], ['ticket.priority', 61], ['admin.user.role', 14], ['authz.denied', 13], ['admin.catalog.update', 6]].map(([label, value]) => ({ label, value })) };
  return out;
}

// Prognosen (Statistik UHD/Admin): gleichmäßige Beispielwerte, Wochenenden ruhig
function forecastFixture() {
  const day = 86_400_000, iso = (t) => new Date(t).toISOString().slice(0, 10);
  const wave = (i) => [14, 17, 15, 13, 11, 2, 1][i % 7];
  const history = Array.from({ length: 28 }, (_, i) => ({ date: iso(Date.now() - (28 - i) * day), actual: wave(i) + (i % 3) }));
  const daily = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(Date.now() + i * day), wd = (d.getDay() + 6) % 7, e = wave(wd) + 1;
    return { date: iso(d), expected: e, lo: Math.max(0, e - 4), hi: e + 4, closed: wd >= 5 };
  });
  const cells = Array.from({ length: 7 }, (_, wd) => Array.from({ length: 25 }, (_, h) => (wd < 5 && h >= 7 && h <= 17 ? Math.round((h === 9 || h === 13 ? 3.2 : 1.4) * 10) / 10 : 0)));
  return {
    generatedAt: new Date().toISOString(), historyDays: 180, enough: true, todaySoFar: 6, history, daily,
    backtest: { days: 28, mae: 2.1, meanActual: 12.4 }, week: 78,
    categories: [['Hardware', 24, 22], ['Berechtigungen & VPN', 18, 17], ['Software', 14, 15], ['Telefonie', 9, 8], ['Onboarding', 6, 5]].map(([label, value, last8w]) => ({ label, value, last8w })),
    heatmap: { weeks: 8, cells },
    peaks: [{ weekday: 0, hour: 9, perHour: 3.2 }, { weekday: 1, hour: 13, perHour: 3.0 }],
    atRisk: [],
  };
}

// ------------------------------------------------------------------ API-Router
function apiResponse(path, persona, method = "GET") {
  const p = path.replace(/\?.*$/, '');
  if (p === '/api/me') return persona;
  if (p === '/api/sites') return { items: SITES };
  if (p === '/api/admin/sites') return {
    items: [
      { ...SITES[0], active: true, sees_all: true, people: 268, tickets: 1012, open_tickets: 61, unassigned: 7, overdue: 2, approvals: 1, phone: '4711', hours: 'Mo–Fr 07:30–16:00', hours_checked: true, sla_checked: true, announcement: false, solutions: 0, templates: 0, links: 0, rights: RIGHTS('write') },
      { ...SITES[1], active: true, sees_all: false, people: 131, tickets: 272, open_tickets: 26, unassigned: 3, overdue: 0, approvals: 0, phone: '5822', hours: 'Mo–Do 08:00–15:00 · Fr 08:00–12:00', hours_checked: true, sla_checked: false, announcement: true, solutions: 1, templates: 0, links: 1, rights: RIGHTS('write', { accounts: 'read', stats: 'none', links: 'read' }) }],
    accounts: [
      { sub: 'u-alex', name: 'Alex Admin', username: 'alex.admin', admin: true, siteIds: ['s1'], views: null },
      { sub: 'u-sara', name: 'Sara Ohm', username: 'sara.ohm', siteIds: ['s1', 's2'], views: null }, { sub: 'u-tarek', name: 'Tarek Aydin', username: 'tarek.aydin', siteIds: ['s2'], views: null },
      { sub: 'u-uwe', name: 'Uwe Helpdesk', username: 'uwe.helpdesk', siteIds: ['s1'], views: null }],
    linksForUsers: 'read', openWithoutSite: 0, werkbankUrl: 'https://werkbank.example/einstellungen/standorte' };
  if (p === '/api/catalog') return catalog;
  if (p.startsWith('/api/catalog/items/')) {
    const it = allItems.find((i) => p.endsWith(i.id)) ?? HW;
    return { ...it, category_name: CATS.find((c) => c[0] === it.category_id)[1] };
  }
  if (p === '/api/admin/catalog-items') return allItems;
  if (p === '/api/admin/categories') return CATS.map(([id, name, description, icon], i) => ({ id, name, description, icon, sort_order: (i + 1) * 10, active: true }));
  if (p === '/api/statuses') return statuses;
  if (p === '/api/notifications' && persona.username === 'anna.mueller') {
    const ago = (m) => new Date(Date.now() - m * 60000).toISOString();
    const n = (id, kind, message, number, title, m, read) => ({ id: String(id), ticket_id: `t${id}`, link: null, kind, message, number, title, created_at: ago(m), read_at: read ? ago(m - 1) : null });
    const items = [
      n(1, 'status_resolved', 'Ihr Ticket wurde gelöst – bitte bestätigen', 'SR-1042', 'Drucker im 2. OG druckt nicht', 12, false),
      n(2, 'comment', 'Neue Nachricht vom Service-Desk', 'SR-1051', 'VPN-Zugang für Homeoffice', 45, false),
      n(3, 'status_rejected', 'Ihr Ticket wurde abgelehnt', 'SR-1037', 'Zweiter Monitor', 180, true),
      n(4, 'status_closed', 'Ihr Ticket wurde abgeschlossen', 'SR-1029', 'Neues Passwort SAP', 1500, true),
      n(5, 'status_waiting_for_user', 'Rückfrage zu Ihrem Ticket', 'SR-1055', 'Laptop-Tausch', 2900, true),
    ];
    return { items, unread: 2, unreadTicketIds: ['t1', 't2'] };
  }
  if (p === '/api/tickets/summary') return { open: '5', waiting_for_me: '1', to_confirm: '1', closed: '1' };
  if (p === '/api/tickets') {
    const open = path.includes('state=open');
    const items = annaTickets.filter((t) => !open || !t.is_final);
    return { items, total: items.length, page: 1, pageSize: 15 };
  }
  if (p.startsWith('/api/tickets/')) return detail(SR_DETAIL, persona, persona !== P.anna);
  if (p === '/api/support/stock') return { enabled: false, sites: [] }; // Werkbank-Kopplung ist standardmäßig aus
  if (p === '/api/support/stats') return { new: '3', unassigned: '2', mine: '5', waiting_for_user: '1', overdue: '1', critical: '1', resolved_7d: '42' };
  if (p === '/api/support/tickets') return { items: queue, total: queue.length, page: 1, pageSize: 20 };
  if (p === '/api/support/agents') return [P.uwe, P.alex].map((a) => ({ sub: a.sub, display_name: a.name, email: a.email, site_ids: a === P.alex ? null : [SITES[0].id] }));
  if (p === '/api/support/solutions') return [
    { id: 's1', category_id: 'hardware', title: 'Gerät bereit zur Abholung', body: '…' },
    { id: 's3', category_id: 'hardware', title: 'Bundle ausgeliefert', body: '…' },
    { id: 's2', category_id: null, title: 'Neustart & Updates', body: '…' }];
  if (p === '/api/admin/workflow') return workflow;
  if (p === '/api/admin/users/status') return { enabled: true };
  if (p === '/api/admin/tls') {
    const day = 86_400_000;
    const cert = (cnName, issuer, days, fp, chain) => ({
      subject: `CN=${cnName}, O=Firma GmbH`, issuer, subjectAltName: `DNS:${cnName}`, serialNumber: '4F1A09C2',
      validFrom: new Date(Date.now() - (365 - days) * day).toISOString(), validTo: new Date(Date.now() + days * day).toISOString(),
      daysRemaining: days, fingerprint256: fp, key: 'ECDSA P-384', selfSigned: false, chain,
    });
    const fpOld = '3A:91:5C:0E:7B:22:D4:18:9F:60:AB:CD:01:23:45:67:89:AB:CD:EF:10:32:54:76:98:BA:DC:FE:11:22:33:44';
    const fpNew = 'C7:04:E2:58:1B:9D:33:7F:A0:16:5E:C4:92:08:6B:D1:4E:77:20:F3:8C:59:A1:0B:66:3D:E5:29:B7:40:12:FE';
    const issuer = 'CN=Firma Issuing CA 02, O=Firma GmbH';
    if (method === 'POST') return {
      ok: true, installed: false, errors: [], warnings: [],
      info: cert('servicedesk.firma.de', issuer, 397, fpNew, [{ subject: issuer, issuer: 'CN=Firma Root CA, O=Firma GmbH', validTo: new Date(Date.now() + 1500 * day).toISOString() }]),
    };
    return { hostname: 'servicedesk.firma.de', enabled: true, uploaded: null, activeSource: 'server',
      active: cert('servicedesk.firma.de', issuer, 21, fpOld, []) };
  }
  if (p === '/api/stats') return statsFixture(persona);
  if (p === '/api/support/sla-risk') return { items: {} };
  if (p === '/api/admin/documents') {
    // Version aus der Dokumentquelle, damit das Bild nicht veraltet
    const src = { benutzerhandbuch: '01-Benutzerhandbuch', 'support-admin': '02-Support-und-Admin-Handbuch', infosicherheit: '03-Infosicherheitskonzept',
      datenschutz: '04-Datenschutzkonzept', betrieb: '05-Betriebskonzept', installation: '06-Installationsanleitung' };
    const versionOf = (id) => readFileSync(new URL(`../../docs/src/${src[id]}.md`, import.meta.url), 'utf8').match(/^version: "(.+)"/m)[1];
    const d = (id, file, title, subtitle, classification, audience, mb) => ({ id, file, title, subtitle, version: versionOf(id), date: 'Dezember 2026', classification, audience, available: true, size: Math.round(mb * 1048576) });
    return { items: [
      d('benutzerhandbuch', 'Benutzerhandbuch.pdf', 'Benutzerhandbuch', 'IT-Service-Request-Portal – Anleitung für Mitarbeitende', 'Intern', 'Alle Mitarbeitenden', 2.1),
      d('support-admin', 'Support-und-Admin-Handbuch.pdf', 'Support- und Admin-Handbuch', 'IT-Service-Request-Portal – Bearbeitung und Administration', 'Intern', 'UHD, Administration', 3.4),
      d('infosicherheit', 'Infosicherheitskonzept.pdf', 'Informationssicherheitskonzept', 'IT-Service-Request-Portal – Schutzbedarf und Maßnahmen', 'Intern', 'ISB, IT-Leitung, Betrieb', 1.2),
      d('datenschutz', 'Datenschutzkonzept.pdf', 'Datenschutzkonzept', 'IT-Service-Request-Portal – Verarbeitung personenbezogener Daten nach DSGVO/BDSG', 'Intern', 'Datenschutzbeauftragte/r, Service Owner, IT-Leitung, Betriebsrat', 0.9),
      d('betrieb', 'Betriebskonzept.pdf', 'Betriebskonzept', 'IT-Service-Request-Portal – Betrieb, Updates, Backup', 'Intern', 'Betrieb, IT-Leitung', 1.1),
      d('installation', 'Installationsanleitung.pdf', 'Installationsanleitung', 'IT-Service-Request-Portal – Einrichtung auf AlmaLinux 10', 'Intern', 'Betrieb', 1.0),
    ] };
  }
  if (p === '/api/admin/system') return { version: '1.2.0', node: 'v22.12.0', uptimeSeconds: 523_000, database: 'PostgreSQL 17.2',
    migrations: Array.from({ length: 26 }, (_, i) => ({ name: `${String(i + 1).padStart(3, '0')}_migration.sql`, applied_at: ago(400 - i * 10) })),
    counts: { tickets: '1284', open_tickets: '87', users: '412', active_items: '24', audit_entries: '18350' }, retention: { ticketDays: 1095, auditDays: 365, ipDays: 90 } };
  if (p === '/api/links') {
    const l = (id, category_id, title, url, icon, note = '') => ({ id, category_id, title, url, icon, note, site_id: null, site_name: null, can_edit: persona !== P.anna });
    return { canEdit: persona !== P.anna, editSites: persona === P.anna ? [] : null,
      categories: [
        { id: 'c1', parent_id: null, name: 'Alltag', color: 'primary' }, { id: 'c2', parent_id: null, name: 'Personal', color: 'success' },
        { id: 'c3', parent_id: null, name: 'IT & Hilfe', color: 'warning' }],
      links: [
        l('l1', 'c1', 'Intranet', 'https://intranet.example.com', 'world', 'Neuigkeiten und Formulare'), l('l2', 'c1', 'Webmail', 'https://mail.example.com', 'mail'),
        l('l3', 'c1', 'Raumbuchung', 'https://raum.example.com', 'calendar'), l('l4', 'c1', 'Telefonbuch', 'https://telefon.example.com', 'phone'),
        l('l5', 'c2', 'Zeiterfassung', 'https://zeit.example.com', 'briefcase', 'Kommen, Gehen, Urlaub'), l('l6', 'c2', 'Reisekosten', 'https://reise.example.com', 'plane'),
        l('l7', 'c2', 'Lernplattform', 'https://lernen.example.com', 'school'),
        l('l8', 'c3', 'IT-Wiki', 'https://wiki.example.com', 'book', 'Anleitungen'), l('l9', 'c3', 'Cloud-Ablage', 'https://cloud.example.com', 'cloud')] };
  }
  if (p === '/api/approvers') return { items: [] };
  if (p === '/api/support/reply-templates') return { items: [{ id: 'r1', title: 'Abholung bereit', body: 'Ihr Gerät liegt zur Abholung bereit.', site_id: null }] };
  if (p === '/api/approvers/me') return { verification: null };
  if (p.startsWith('/api/support/tickets/') && p.endsWith('/similar')) return { items: [] };
  if (p === '/api/forecast') return forecastFixture();
  if (p === '/api/admin/roles') return {
    expectedRoles: [
      { role: 'user', keycloakGroup: '/Mitarbeitende', description: 'Requests erstellen, eigene Tickets einsehen/kommentieren (Standard bei Selbstregistrierung)' },
      { role: 'first-level', keycloakGroup: '/IT-UHD', description: 'Tickets sichten, zuweisen, bearbeiten, interne Notizen' },
      { role: 'admin', keycloakGroup: '/IT-Portal-Admins', description: 'Katalog, Workflow, SLA, Benutzer & Rollen, Audit' }],
    counts: { user: 214, 'first-level': 6, admin: 2 }, warnings: [], users: [] };
  if (p === '/api/admin/users') {
    const rows = [
      ['u-alex', 'alex.admin', 'Alex Admin', 'admin', true, true],
      ['u-uwe', 'uwe.helpdesk', 'Uwe Helpdesk', 'first-level', true, true],
      ['u-sara', 'sara.ohm', 'Sara Ohm', 'first-level', true, true],
      ['u-anna', 'anna.mueller', 'Anna Müller', 'user', true, true],
      ['u-jonas', 'jonas.weber', 'Jonas Weber', 'user', true, true],
      ['u-lisa', 'lisa.schneider', 'Lisa Schneider', 'user', true, true],
      ['u-mehmet', 'mehmet.yilmaz', 'Mehmet Yilmaz', 'user', true, false],
      ['u-tom', 'tom.becker', 'Tom Becker', 'user', false, true],
    ];
    return { items: rows.map(([id, username, name, role, enabled, verified], i) => ({
      id, username, name, email: `${username}@example.com`, emailVerified: verified, enabled, role,
      sites: id === 'u-uwe' || id === 'u-alex' ? ['Hauptstandort'] : id === 'u-sara' ? ['Hauptstandort', 'Nebenstandort'] : [],
      createdAt: ago(24 * (i + 1) * 9) })), total: 222, page: 1, pageSize: 20, counts: { admin: 2, 'first-level': 6 } };
  }
  if (p === '/api/admin/audit') return audit;
  return {};
}

// ------------------------------------------------------------------ Fake-OIDC
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (payload) => `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64(payload)}.c2lnbmF0dXJl`;

async function newContext(browser, persona, { dark = false, mobile = false } = {}) {
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    deviceScaleFactor: mobile ? 3 : 2,
    colorScheme: dark ? 'dark' : 'light',
    reducedMotion: 'reduce',
    locale: 'de-DE',
    timezoneId: 'Europe/Berlin',
    isMobile: mobile,
    hasTouch: mobile,
  });
  let nonce = '';
  await context.route('**/auth/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/protocol/openid-connect/auth')) {
      nonce = url.searchParams.get('nonce') ?? '';
      const back = new URL(url.searchParams.get('redirect_uri'));
      back.searchParams.set('state', url.searchParams.get('state'));
      back.searchParams.set('session_state', 'demo-session');
      back.searchParams.set('code', 'demo-code');
      return route.fulfill({ status: 302, headers: { location: back.toString() } });
    }
    if (url.pathname.endsWith('/protocol/openid-connect/token')) {
      const iat = Math.floor(Date.now() / 1000);
      const claims = { iat, exp: iat + 3600, sub: persona.sub, preferred_username: persona.username, name: persona.name,
        email: persona.email, realm_access: { roles: persona.roles }, azp: 'portal-frontend', typ: 'Bearer', nonce, sid: 'demo-session' };
      return route.fulfill({ json: { access_token: jwt(claims), refresh_token: jwt({ ...claims, typ: 'Refresh' }),
        id_token: jwt({ ...claims, typ: 'ID' }), token_type: 'Bearer', expires_in: 3600, session_state: 'demo-session' } });
    }
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<html></html>' });
  });
  await context.route('**/api/**', (route) => {
    const u = new URL(route.request().url());
    return route.fulfill({ json: apiResponse(u.pathname + u.search, persona, route.request().method()) });
  });
  return context;
}

async function shot(context, path, name, prepare) {
  const page = await context.newPage();
  page.on('pageerror', (e) => console.warn(`! ${name}: ${e.message}`));
  await page.goto(BASE + path);
  try {
    await page.waitForSelector('main#main', { timeout: 30_000 });
  } catch (e) {
    // Seite nicht aufgebaut (z. B. fehlende Simulationsdaten): Bild trotzdem ablegen, weitermachen
    console.warn(`! ${name}: ${e.message.split('\n')[0]}`);
    await page.screenshot({ path: `${OUT}/${name}.png` });
    await page.close();
    return;
  }
  await page.waitForLoadState('networkidle');
  await page.waitForFunction(() => !document.querySelector('.skeleton'), null, { timeout: 15_000 }).catch(() => {});
  if (prepare) {
    await prepare(page).catch((e) => console.warn(`! ${name}: ${e.message.split('\n')[0]}`));
    if (path.startsWith('/anfrage/')) {
      await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
    }
  }
  await page.evaluate(() => { if (document.activeElement?.id === 'main') document.activeElement.blur(); }); // Fokusrahmen der ganzen Seite nicht mit aufnehmen
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log('✓', name);
  await page.close();
}

const browser = await chromium.launch();
try {
  const anna = await newContext(browser, P.anna, { dark: true });
  await shot(anna, '/', '01-startseite-dunkel');
  await shot(anna, '/katalog', '03-katalog');
  await shot(anna, `/anfrage/${ONBOARD.id}`, '04-formular-onboarding', async (page) => {
    if (await page.locator('#f-title').count()) await page.fill('#f-title', 'Onboarding neue Kollegin Vertrieb Süd');
    await page.selectOption('#f-site', 's1');
    await page.fill('#f-personnelNo', '108214');
    await page.fill('#f-department', 'Vertrieb Süd');
    for (const f of ['hwNotebook', 'hwMonitor', 'hwPhone', 'hwHeadset', 'hwMouseKeyboard']) await page.check(`#f-${f}`);
    await page.fill('#f-mailAccess', 'vertrieb-sued@example.com – Schreiben');
    await page.fill('#f-fileAccess', 'S:\\Vertrieb\\Angebote – Schreiben');
  });
  await shot(anna, `/anfrage/${VM.id}`, '05-formular-vm', async (page) => {
    if (await page.locator('#f-title').count()) await page.fill('#f-title', 'Build-Server für Team Plattform');
    await page.fill('#f-hostname', 'build-plattform-01');
    await page.selectOption('#f-os', 'rhel-9');
    await page.selectOption('#f-environment', 'test');
    await page.fill('#f-vcpu', '8');
    await page.fill('#f-ramGb', '32');
    await page.fill('#f-diskGb', '120');
    await page.fill('#f-dataDiskGb', '500');
    await page.selectOption('#f-network', 'server-lan');
    await page.check('#f-backup');
    await page.check('#f-monitoring');
  });
  await shot(anna, `/anfrage/${PHONE.id}`, '06-formular-telefonie', async (page) => {
    if (await page.locator('#f-title').count()) await page.fill('#f-title', 'Tischtelefon für Empfang');
    await page.fill('#f-personnelNo', '104711');
    await page.fill('#f-department', 'Empfang');
    await page.selectOption('#f-service', 'hardphone');
    await page.selectOption('#f-numberChoice', 'wish');
    await page.fill('#f-wishNumber', '+49 30 1234-100');
  });
  await shot(anna, `/anfrage/${PERM.id}`, '27-formular-berechtigungen', async (page) => {
    if (await page.locator('#f-title').count()) await page.fill('#f-title', 'Zugriff Vertrieb-Postfach und Angebotsordner');
    await page.fill('#f-personnelNo', '104711');
    await page.fill('#f-department', 'Vertrieb Süd');
    await page.check('#f-needMail');
    await page.fill('#f-mailbox', 'vertrieb-sued@example.com');
    await page.selectOption('#f-mailRight', 'write');
    await page.check('#f-needFile');
    await page.fill('#f-drive', 'S:\\Vertrieb\\Angebote');
    await page.selectOption('#f-fileRight', 'read');
  });
  await shot(anna, '/tickets?filter=all', '07-meine-tickets');
  await shot(anna, `/tickets/${SR_DETAIL.id}`, '08-ticket-detail');
  await shot(anna, `/tickets/${SR_DETAIL.id}`, '28-ticket-nachrichten', async (page) => {
    await page.locator('.conv').scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy(0, -80));
  });
  await shot(anna, '/', '31-benachrichtigungen', async (page) => {
    await page.locator('button[aria-label^="Benachrichtigungen"]').first().click();
    await page.locator('.notif-pop').waitFor({ timeout: 5000 });
  });
  await shot(anna, '/links', '33-links');
  await shot(anna, '/statistik', '25-statistik-mitarbeitende', async (page) => {
    const bar = await page.$('.viz-plot svg rect[fill=transparent]:nth-of-type(1)');
    const box = await page.locator('.viz-plot').first().boundingBox();
    if (box) await page.mouse.move(box.x + box.width * 0.78, box.y + box.height * 0.6);
  });
  await anna.close();

  const annaLight = await newContext(browser, P.anna);
  await shot(annaLight, '/', '02-startseite-hell');
  await annaLight.close();

  const uwe = await newContext(browser, P.uwe, { dark: true });
  await shot(uwe, '/support', '09-support-queue');
  await shot(uwe, `/support/tickets/${SR_DETAIL.id}`, '10-support-bearbeitung');
  await shot(uwe, `/support/tickets/${SR_DETAIL.id}`, '29-support-nachrichten', async (page) => {
    await page.locator('.composer').scrollIntoViewIfNeeded();
    await page.getByRole('button', { name: 'Interne Notiz' }).click();
    await page.fill('#comment', 'Rückruf vereinbart, Dockingstation liegt bereit.');
  });
  await uwe.close();

  const alex = await newContext(browser, P.alex, { dark: true });
  await shot(alex, '/admin/katalog', '11-admin-katalog', async (page) => {
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight * 0.35));
  });
  await shot(alex, '/admin/workflow', '12-admin-workflow');
  await shot(alex, '/admin', '30-admin-uebersicht');
  await shot(alex, '/admin/audit', '13-admin-audit');
  await shot(alex, '/admin/rollen', '16-admin-benutzer-rollen');
  await shot(alex, '/admin/dienststellen', '34-admin-standorte');
  await shot(alex, '/admin/dokumente', '32-admin-dokumente');
  await shot(alex, '/admin/zertifikat', '26-admin-zertifikat', async (page) => {
    await page.setInputFiles('#p12-file', { name: 'servicedesk.p12', mimeType: 'application/x-pkcs12', buffer: Buffer.from('MIIDemo-nur-Screenshot') });
    await page.fill('#p12-pw', 'geheim-geheim');
    await page.fill('#p12-reason', 'CHG-2026-118 Zertifikatserneuerung');
    await page.getByRole('button', { name: 'Prüfen' }).click();
    await page.waitForSelector('text=Prüfung bestanden');
  });
  await shot(alex, '/statistik', '22-statistik-admin');
  await shot(alex, '/statistik', '23-statistik-support', async (page) => {
    await page.evaluate(() => { const h = [...document.querySelectorAll('h2')].find((e) => e.textContent?.includes('Support-Betrieb')); h?.scrollIntoView(); window.scrollBy(0, -80); });
  });
  await shot(alex, '/statistik', '24-statistik-administration', async (page) => {
    const h = page.locator('h2', { hasText: 'Administration' });
    await h.scrollIntoViewIfNeeded();
    await page.evaluate(() => { const el = [...document.querySelectorAll('h2')].find((e) => e.textContent?.includes('Administration')); if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 90); });
  });
  await alex.close();

  const mobile = await newContext(browser, P.anna, { dark: true, mobile: true });
  await shot(mobile, '/', '14-mobil-startseite');
  await shot(mobile, `/tickets/${SR_DETAIL.id}`, '15-mobil-ticket');
  await mobile.close();
  // Echte Keycloak-Registrierungsseite (falls KC_URL gesetzt, z. B. im Screenshot-Workflow)
  if (process.env.KC_URL) {
    const q = 'client_id=portal-frontend&response_type=code&scope=openid&redirect_uri=https%3A%2F%2Flocalhost%2F&code_challenge=E9Melhoe2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM&code_challenge_method=S256&kc_locale=de';
    for (const [dark, name, ep, mobile] of [
      [true, '17-registrierung-dunkel', 'registrations', false], [false, '18-registrierung-hell', 'registrations', false],
      [true, '19-login-dunkel', 'auth', false], [false, '20-login-hell', 'auth', false], [true, '21-login-mobil', 'auth', true],
    ]) {
      const ctx = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }, deviceScaleFactor: mobile ? 3 : 2, colorScheme: dark ? 'dark' : 'light', locale: 'de-DE', isMobile: mobile });
      const page = await ctx.newPage();
      await page.goto(`${process.env.KC_URL}/realms/itportal/protocol/openid-connect/${ep}?${q}`);
      await page.waitForLoadState('networkidle');
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `${OUT}/${name}.png` });
      console.log('✓', name);
      await ctx.close();
    }
  }
} finally {
  await browser.close();
}
