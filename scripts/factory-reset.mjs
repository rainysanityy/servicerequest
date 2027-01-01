// Werkszustand vor dem Go-live (Teil Keycloak): löscht alle Konten des Portal-Realms außer technischen
// Dienstkonten sowie die gespeicherten Anmelde- und Admin-Ereignisse. Läuft im Backend-Image (wie keycloak-setup.mjs).
const env = (k, d = '') => process.env[k] ?? d;
const KC = env('KC_URL', 'http://keycloak:8080/auth');
const REALM = env('KC_REALM', 'itportal');
const die = (m) => { console.error(`✗ ${m}`); process.exit(1); };

const tr = await fetch(`${KC}/realms/master/protocol/openid-connect/token`, {
  method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({
    grant_type: 'password', client_id: 'admin-cli', username: env('KC_ADMIN_USER'), password: env('KC_ADMIN_PASSWORD'),
    ...(env('KC_ADMIN_OTP') ? { otp: env('KC_ADMIN_OTP'), totp: env('KC_ADMIN_OTP') } : {}),
  }),
});
if (tr.status === 403) die('Anmeldung am Master-Realm abgelehnt (HTTP 403) – zentraler Keycloak: die IP dieses Servers muss in KC_ADMIN_CIDR stehen.');
if (!tr.ok) die(`Anmeldung am Master-Realm fehlgeschlagen (HTTP ${tr.status})${env('KC_ADMIN_OTP') ? '' : ' – hat das Konto TOTP? Dann KC_ADMIN_OTP setzen.'}`);
const TOKEN = (await tr.json()).access_token;
const A = `${KC}/admin/realms/${encodeURIComponent(REALM)}`;
async function api(method, path) {
  const r = await fetch(`${A}${path}`, { method, headers: { authorization: `Bearer ${TOKEN}` } });
  if (!r.ok && r.status !== 404) die(`${method} ${path} → HTTP ${r.status}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

let deleted = 0;
for (;;) {
  const users = (await api('GET', '/users?first=0&max=200&briefRepresentation=true')).filter((u) => !u.username.startsWith('service-account-'));
  if (!users.length) break;
  for (const u of users) { await api('DELETE', `/users/${u.id}`); deleted++; }
}
await api('DELETE', '/events');
await api('DELETE', '/admin-events');
console.log(`✓ Keycloak: ${deleted} Konto/Konten gelöscht, Anmelde- und Admin-Ereignisse geleert`);
