// =============================================================================
// Keycloak-Nacharbeiten für den Produktivbetrieb (idempotent, Node ≥ 20, keine Abhängigkeiten)
//
//  1. Zwei-Faktor-Pflicht (TOTP) für UHD und Administration:
//     Flow "browser-mfa" = Kopie von "browser" mit
//       - optionalem OTP für alle übrigen Konten (nur wenn eingerichtet)
//       - verpflichtendem OTP für Konten mit Realm-Rolle "first-level" (UHD + Admins);
//         ohne eingerichtetes OTP erzwingt Keycloak die Einrichtung beim Login.
//     Dasselbe im Realm master für Rolle "admin" (Keycloak-Admin-Konsole; abschaltbar mit MASTER_MFA=no).
//  0. Adressen des SPA-Clients (portal-frontend) an PORTAL_HOSTNAME angleichen – der Realm-Import
//     setzt sie nur beim ersten Start; so klappt der spätere Wechsel IP -> DNS-Name ohne Neuaufbau.
//  0d. OIDC-Client "grafana" (Kennzahlen unter /grafana/) anlegen bzw. abgleichen – Secret aus
//     GRAFANA_OIDC_SECRET (secrets/grafana_oidc_secret), Rollen im Claim "portal_roles".
//  2. Optional: erstes Portal-Admin-Konto anlegen (Gruppe /IT-Portal-Admins,
//     temporäres Passwort, TOTP-Einrichtung beim ersten Login).
//
// Aufruf über ./scripts/keycloak-setup.sh (läuft im Backend-Container im Docker-Netz)
// oder direkt:  KC_URL=http://localhost:8080/auth KC_ADMIN_USER=… KC_ADMIN_PASSWORD=… node scripts/keycloak-setup.mjs
//
// Umgebungsvariablen:
//   KC_URL, KC_ADMIN_USER, KC_ADMIN_PASSWORD   Bootstrap-/Master-Admin (Pflicht)
//   KC_REALM                                   Standard: itportal
//   MFA_ROLE                                   Standard: first-level
//   FIRST_ADMIN_USERNAME, FIRST_ADMIN_EMAIL, FIRST_ADMIN_FIRSTNAME, FIRST_ADMIN_LASTNAME   optional
//   PERSONNEL_NO_PATTERN                       Format des Anmeldenamens (Personalnummer) für neue Konten;
//                                              Standard ^[169][0-9]{7}$ (8 Ziffern, beginnt mit 1, 6 oder 9), "off" = altes Format
// =============================================================================
import { randomBytes } from 'node:crypto';

const env = (k, d) => process.env[k] ?? d;
const KC = env('KC_URL', 'http://keycloak:8080/auth').replace(/\/$/, '');
const REALM = env('KC_REALM', 'itportal');
let MFA_ROLE = env('MFA_ROLE', 'first-level');
const FLOW = 'browser-mfa';
const PN_PATTERN = env('PERSONNEL_NO_PATTERN', '^[169][0-9]{7}$');
const LEGACY_USERNAME = '^[a-z0-9._-]+$';
const PRIV_FLOW = `${FLOW} MFA-Pflicht`;
let A = `${KC}/admin/realms/${encodeURIComponent(REALM)}`;

const log = (m) => console.log(m);
const die = (m) => { console.error(`✗ ${m}`); process.exit(1); };

if (!env('KC_ADMIN_USER') || !env('KC_ADMIN_PASSWORD')) die('KC_ADMIN_USER und KC_ADMIN_PASSWORD fehlen.');

async function token() {
  const r = await fetch(`${KC}/realms/master/protocol/openid-connect/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'password', client_id: 'admin-cli', username: env('KC_ADMIN_USER'), password: env('KC_ADMIN_PASSWORD') }),
  });
  if (!r.ok) die(`Anmeldung am Master-Realm fehlgeschlagen (HTTP ${r.status}) – Bootstrap-Admin gelöscht? Dann KC_ADMIN_USER/KC_ADMIN_PASSWORD eines Master-Admins setzen.`);
  return (await r.json()).access_token;
}

const TOKEN = await token();
async function api(method, path, body) {
  const r = await fetch(path.startsWith('http') ? path : `${A}${path}`, {
    method,
    headers: { authorization: `Bearer ${TOKEN}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) die(`${method} ${path} → HTTP ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const text = await r.text();
  return text ? JSON.parse(text) : null;
}
const enc = encodeURIComponent;
const executions = (alias) => api('GET', `/authentication/flows/${enc(alias)}/executions`);
async function setRequirement(exec, requirement) {
  if (exec.requirement === requirement) return;
  await api('PUT', `/authentication/flows/${enc(FLOW)}/executions`, { ...exec, requirement });
}
async function addExecution(parentAlias, provider) {
  const before = new Set((await executions(parentAlias)).map((e) => e.id));
  await api('POST', `/authentication/flows/${enc(parentAlias)}/executions/execution`, { provider });
  const after = await executions(parentAlias);
  return after.find((e) => !before.has(e.id) && e.providerId === provider);
}
async function roleCondition(exec, alias, negate) {
  if (exec.authenticationConfig) return;
  await api('POST', `/authentication/executions/${exec.id}/config`, {
    alias, config: { condUserRole: MFA_ROLE, negate: String(negate) },
  });
}

// --------------------------------------------------------------- 1. MFA-Flow
async function setupMfa(realmName, role, what) {
  A = `${KC}/admin/realms/${enc(realmName)}`;
  MFA_ROLE = role;
  const flows = await api('GET', '/authentication/flows');
  if (!flows.some((f) => f.alias === FLOW)) {
    await api('POST', '/authentication/flows/browser/copy', { newName: FLOW });
    log(`✓ Flow "${FLOW}" als Kopie von "browser" angelegt`);
  }

  let ex = await executions(FLOW);
  const forms = ex.find((e) => e.level === 0 && e.authenticationFlow && /forms$/i.test(e.displayName));
  if (!forms) die('Unterflow "forms" im Browser-Flow nicht gefunden.');
  const formsIdx = ex.indexOf(forms);
  const childrenOf = (list, parent) => {
    const out = [];
    for (let i = list.indexOf(parent) + 1; i < list.length && list[i].level > parent.level; i++) {
      if (list[i].level === parent.level + 1) out.push(list[i]);
    }
    return out;
  };

  // a) bestehendes optionales OTP nur noch für nicht privilegierte Konten
  const optional = childrenOf(ex, ex[formsIdx]).find((e) => e.authenticationFlow && e.requirement === 'CONDITIONAL' && e.displayName !== PRIV_FLOW);
  if (optional) {
    let cond = childrenOf(ex, optional).find((e) => e.providerId === 'conditional-user-role');
    if (!cond) cond = await addExecution(optional.displayName, 'conditional-user-role');
    ex = await executions(FLOW);
    cond = ex.find((e) => e.id === cond.id);
    await setRequirement(cond, 'REQUIRED');
    await roleCondition(cond, `${FLOW}-ohne-${MFA_ROLE}`, true);
  }

  // b) verpflichtendes OTP für privilegierte Konten
  ex = await executions(FLOW);
  let priv = ex.find((e) => e.authenticationFlow && e.displayName === PRIV_FLOW);
  if (!priv) {
    await api('POST', `/authentication/flows/${enc(forms.displayName)}/executions/flow`, {
      alias: PRIV_FLOW, type: 'basic-flow', provider: 'registration-page-form',
      description: `TOTP-Pflicht für Konten mit Rolle ${MFA_ROLE} (UHD, Admin)`,
    });
    ex = await executions(FLOW);
    priv = ex.find((e) => e.authenticationFlow && e.displayName === PRIV_FLOW);
  }
  await setRequirement(priv, 'CONDITIONAL');
  ex = await executions(FLOW);
  let kids = childrenOf(ex, ex.find((e) => e.id === priv.id));
  let pcond = kids.find((e) => e.providerId === 'conditional-user-role') ?? (await addExecution(PRIV_FLOW, 'conditional-user-role'));
  let potp = kids.find((e) => e.providerId === 'auth-otp-form') ?? (await addExecution(PRIV_FLOW, 'auth-otp-form'));
  ex = await executions(FLOW);
  pcond = ex.find((e) => e.id === pcond.id);
  potp = ex.find((e) => e.id === potp.id);
  await setRequirement(pcond, 'REQUIRED');
  await setRequirement(potp, 'REQUIRED');
  await roleCondition(pcond, `${FLOW}-mit-${MFA_ROLE}`, false);

  // CONFIGURE_TOTP muss als Required Action aktiv sein
  const ra = (await api('GET', '/authentication/required-actions')).find((a) => a.alias === 'CONFIGURE_TOTP');
  if (ra && !ra.enabled) await api('PUT', '/authentication/required-actions/CONFIGURE_TOTP', { ...ra, enabled: true });

  const realm = await api('GET', '');
  if (realm.browserFlow !== FLOW) {
    await api('PUT', '', { realm: realmName, browserFlow: FLOW });
  }
  log(`✓ Zwei-Faktor-Pflicht aktiv (${what}): Konten mit Rolle "${MFA_ROLE}" müssen TOTP nutzen`);
}

// ------------------------------------------------------- 0. Sprache
// Nur Deutsch: Keycloak blendet die Sprachauswahl aus, sobald nur eine Sprache unterstützt wird.
// Anmeldung nur mit der Personalnummer (nicht mit der E-Mail-Adresse), solange PERSONNEL_NO_PATTERN aktiv ist.
{
  const realm = await api('GET', '');
  if (realm.defaultLocale !== 'de' || JSON.stringify(realm.supportedLocales ?? []) !== '["de"]') {
    await api('PUT', '', { internationalizationEnabled: true, supportedLocales: ['de'], defaultLocale: 'de' });
    log('✓ Anmeldeseiten nur auf Deutsch (Sprachauswahl ausgeblendet)');
  }
  const emailLogin = PN_PATTERN === 'off';
  if (realm.loginWithEmailAllowed !== emailLogin) {
    await api('PUT', '', { loginWithEmailAllowed: emailLogin });
    log(emailLogin ? '✓ Anmeldung mit Benutzername oder E-Mail' : '✓ Anmeldung nur mit der Personalnummer');
  }
}

// ------------------------------------------------------- 0c. Rechte des Dienst-Clients portal-admin-api
// Benutzerverwaltung (suchen, Rollen, Sperren, Passwort/2FA, Konto löschen): query-users, view-users,
// query-groups, manage-users. Administration → Sicherheit liest Realm-Einstellungen und Anmeldefehler:
// view-realm, view-events. Der Realm-Import läuft nur bei neuen Installationen – hier für bestehende nachziehen.
{
  const [svc] = await api('GET', '/clients?clientId=portal-admin-api');
  const [rm] = await api('GET', '/clients?clientId=realm-management');
  if (svc && rm) {
    const want = [];
    for (const name of ['query-users', 'view-users', 'query-groups', 'manage-users', 'view-realm', 'view-events']) want.push(await api('GET', `/clients/${rm.id}/roles/${name}`));
    const saUser = await api('GET', `/clients/${svc.id}/service-account-user`);
    const have = new Set((await api('GET', `/users/${saUser.id}/role-mappings/clients/${rm.id}`)).map((r) => r.name));
    const missing = want.filter((r) => !have.has(r.name));
    if (missing.length) await api('POST', `/users/${saUser.id}/role-mappings/clients/${rm.id}`, missing.map(({ id, name }) => ({ id, name })));
    const scoped = new Set((await api('GET', `/clients/${svc.id}/scope-mappings/clients/${rm.id}`)).map((r) => r.name));
    const missingScope = want.filter((r) => !scoped.has(r.name));
    if (missingScope.length) await api('POST', `/clients/${svc.id}/scope-mappings/clients/${rm.id}`, missingScope.map(({ id, name }) => ({ id, name })));
    log(missing.length || missingScope.length
      ? `✓ Dienst-Client portal-admin-api: Rechte ergänzt (${[...new Set([...missing, ...missingScope].map((r) => r.name))].join(', ')})`
      : '✓ Dienst-Client portal-admin-api: Rechte vorhanden');
  }
}

// ------------------------------------------------------- 0d. Grafana-Client
// Vertraulicher Client mit Code-Flow + PKCE. Der flache Claim "portal_roles" nennt dem Portal die Realm-Rollen; es
// entscheidet bei der Anmeldung über die Grafana-Rolle (nur mit Sicht auf alle Dienststellen, backend/src/routes/grafana.ts).
if (env('GRAFANA_OIDC_SECRET') && env('PORTAL_HOSTNAME')) {
  const origin = `https://${env('PORTAL_HOSTNAME')}`;
  const want = {
    clientId: 'grafana', name: 'Kennzahlen (Grafana)', description: 'Grafana unter /grafana/, Anmeldung über das Portal-Konto',
    enabled: true, protocol: 'openid-connect', publicClient: false, clientAuthenticatorType: 'client-secret',
    secret: env('GRAFANA_OIDC_SECRET'), standardFlowEnabled: true, implicitFlowEnabled: false,
    directAccessGrantsEnabled: false, serviceAccountsEnabled: false, frontchannelLogout: true, fullScopeAllowed: true,
    rootUrl: `${origin}/grafana/`, baseUrl: `${origin}/grafana/`,
    redirectUris: [`${origin}/grafana/login/generic_oauth`], webOrigins: [origin],
    attributes: { 'pkce.code.challenge.method': 'S256', 'post.logout.redirect.uris': `${origin}/*` },
  };
  let [gc] = await api('GET', '/clients?clientId=grafana');
  if (!gc) {
    await api('POST', '/clients', want);
    [gc] = await api('GET', '/clients?clientId=grafana');
    log('✓ Grafana: OIDC-Client "grafana" angelegt');
  } else {
    await api('PUT', `/clients/${gc.id}`, { ...gc, ...want, attributes: { ...(gc.attributes ?? {}), ...want.attributes }, authenticationFlowBindingOverrides: gc.authenticationFlowBindingOverrides ?? {} });
    log('✓ Grafana: OIDC-Client "grafana" abgeglichen');
  }
  // Eigener Anmelde-Flow nur für Grafana: Wer weder UHD noch Admin ist (Rolle first-level fehlt),
  // wird schon in Keycloak abgewiesen – auch mit bestehender Portal-Sitzung (Cookie).
  //   grafana-zugang
  //   ├─ grafana-anmeldung (REQUIRED): Cookie | Formular (Passwort + TOTP-Pflicht für first-level)
  //   └─ grafana-nur-uhd-admin (CONDITIONAL): Rolle first-level fehlt → Zugriff verweigert
  const GF = 'grafana-zugang';
  const flowsNow = await api('GET', '/authentication/flows');
  let gflow = flowsNow.find((f) => f.alias === GF);
  if (!gflow) {
    const sub = (parent, alias, description) => api('POST', `/authentication/flows/${enc(parent)}/executions/flow`,
      { alias, type: 'basic-flow', provider: 'registration-page-form', description });
    const req = async (id, requirement) => {
      const e = (await executions(GF)).find((x) => x.id === id);
      if (e.requirement !== requirement) await api('PUT', `/authentication/flows/${enc(GF)}/executions`, { ...e, requirement });
    };
    const add = async (parent, provider) => {
      const before = new Set((await executions(parent)).map((e) => e.id));
      await api('POST', `/authentication/flows/${enc(parent)}/executions/execution`, { provider });
      return (await executions(parent)).find((e) => !before.has(e.id) && e.providerId === provider);
    };
    const flowExec = async (alias) => (await executions(GF)).find((e) => e.authenticationFlow && e.displayName === alias);
    await api('POST', '/authentication/flows', { alias: GF, description: 'Anmeldung an Grafana: nur UHD und Portal-Administration', providerId: 'basic-flow', topLevel: true, builtIn: false });
    await sub(GF, 'grafana-anmeldung', 'Bestehende Sitzung oder Benutzername/Passwort (+ TOTP)');
    await req((await flowExec('grafana-anmeldung')).id, 'REQUIRED');
    await req((await add('grafana-anmeldung', 'auth-cookie')).id, 'ALTERNATIVE');
    await sub('grafana-anmeldung', 'grafana-formular', 'Benutzername/Passwort, TOTP-Pflicht für UHD und Admins');
    await req((await flowExec('grafana-formular')).id, 'ALTERNATIVE');
    await req((await add('grafana-formular', 'auth-username-password-form')).id, 'REQUIRED');
    await sub('grafana-formular', 'grafana-totp', 'TOTP für Konten mit Rolle first-level');
    await req((await flowExec('grafana-totp')).id, 'CONDITIONAL');
    const tc = await add('grafana-totp', 'conditional-user-role');
    await req(tc.id, 'REQUIRED');
    await api('POST', `/authentication/executions/${tc.id}/config`, { alias: 'grafana-totp-first-level', config: { condUserRole: 'first-level', negate: 'false' } });
    await req((await add('grafana-totp', 'auth-otp-form')).id, 'REQUIRED');
    await sub(GF, 'grafana-nur-uhd-admin', 'Ohne Rolle first-level (UHD/Admin): Zugriff verweigert');
    await req((await flowExec('grafana-nur-uhd-admin')).id, 'CONDITIONAL');
    const dc = await add('grafana-nur-uhd-admin', 'conditional-user-role');
    await req(dc.id, 'REQUIRED');
    await api('POST', `/authentication/executions/${dc.id}/config`, { alias: 'grafana-ohne-first-level', config: { condUserRole: 'first-level', negate: 'true' } });
    const deny = await add('grafana-nur-uhd-admin', 'deny-access-authenticator');
    await req(deny.id, 'REQUIRED');
    await api('POST', `/authentication/executions/${deny.id}/config`, { alias: 'grafana-zugriff-verweigert',
      config: { denyErrorMessage: 'Grafana steht nur dem IT-Support (UHD) und der Portal-Administration zur Verfügung.' } });
    gflow = (await api('GET', '/authentication/flows')).find((f) => f.alias === GF);
    log('✓ Grafana: Anmelde-Flow "grafana-zugang" angelegt (nur UHD und Admins)');
  }
  const cur = await api('GET', `/clients/${gc.id}`);
  if (cur.authenticationFlowBindingOverrides?.browser !== gflow.id) {
    await api('PUT', `/clients/${gc.id}`, { ...cur, authenticationFlowBindingOverrides: { ...(cur.authenticationFlowBindingOverrides ?? {}), browser: gflow.id } });
  }
  log('✓ Grafana: Zugang nur für UHD und Portal-Administration (Keycloak-Flow + Grafana-Rollen)');

  const mappers = await api('GET', `/clients/${gc.id}/protocol-mappers/models`);
  if (!mappers.some((m) => m.name === 'portal-roles')) {
    await api('POST', `/clients/${gc.id}/protocol-mappers/models`, {
      name: 'portal-roles', protocol: 'openid-connect', protocolMapper: 'oidc-usermodel-realm-role-mapper',
      config: { 'claim.name': 'portal_roles', multivalued: 'true', 'jsonType.label': 'String',
        'id.token.claim': 'true', 'access.token.claim': 'true', 'userinfo.token.claim': 'true', 'introspection.token.claim': 'true' },
    });
  }
} else {
  log('• Grafana-Client übersprungen (GRAFANA_OIDC_SECRET fehlt)');
}

// ------------------------------------------------------- 0a. OTP-Verfahren
// Google/Microsoft Authenticator ignorieren den Algorithmus aus dem QR-Code und rechnen immer mit SHA-1.
// Mit HmacSHA256 wären alle Codes "ungültig". TOTP-SHA1 (RFC 6238) ist als zweiter Faktor weiterhin sicher.
{
  const realm = await api('GET', '');
  if (realm.otpPolicyAlgorithm !== 'HmacSHA1' || realm.otpPolicyDigits !== 6 || realm.otpPolicyPeriod !== 30) {
    await api('PUT', '', { otpPolicyType: 'totp', otpPolicyAlgorithm: 'HmacSHA1', otpPolicyDigits: 6, otpPolicyPeriod: 30, otpPolicyLookAheadWindow: 1 });
    log('✓ OTP-Verfahren auf TOTP/SHA-1, 6 Stellen, 30 s gestellt (kompatibel mit allen Authenticator-Apps)');
  }
}

// ------------------------------------------------------- 0b. Registrierungsformular
// Dauerhafte Hinweise unter Benutzername/E-Mail und Prüfung der E-Mail-Domain schon im Formular –
// sonst entsteht ein Konto, mit dem das Portal die Anmeldung ablehnt (email_domain).
{
  const domains = env('ALLOWED_EMAIL_DOMAINS', '').split(',').map((d) => d.trim().toLowerCase())
    .filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d));
  const up = await api('GET', '/users/profile');
  const attr = (n) => up.attributes.find((a) => a.name === n);
  const user = attr('username');
  const mail = attr('email');
  if (user) {
    // Anmeldename = Personalnummer (Beschriftung + Hinweis im Registrierungsformular)
    user.displayName = '${personnelNo}';
    user.validations = { ...(user.validations ?? {}), length: { min: 2, max: 64 } };
    user.validations.pattern = PN_PATTERN === 'off'
      ? { pattern: LEGACY_USERNAME, 'error-message': 'Nur Kleinbuchstaben, Ziffern, Punkt, Unterstrich und Bindestrich' }
      : { pattern: PN_PATTERN, 'error-message': 'Bitte Ihre 8-stellige Personalnummer eingeben (beginnt mit 1, 6 oder 9).' };
    user.annotations = { ...(user.annotations ?? {}), inputHelperTextAfter: '${usernameHint}' };
  }
  if (mail) {
    mail.validations = { ...(mail.validations ?? {}) };
    if (domains.length) {
      const list = domains.map((d) => `@${d}`).join(', ');
      const alt = domains.map((d) => d.replace(/[.\-]/g, (c) => `\\${c}`)).join('|');
      // Unterdomains zulassen (wie die Prüfung im Backend: x@abt.bundeswehr.org)
      mail.validations.pattern = {
        pattern: `(?i)^[^@\\s]+@([a-z0-9-]+\\.)*(${alt})$`,
        'error-message': `Bitte Ihre dienstliche E-Mail-Adresse verwenden (${list}).`,
      };
      mail.annotations = { ...(mail.annotations ?? {}), inputHelperTextAfter: `Nur dienstliche Adresse: ${list}` };
    } else {
      delete mail.validations.pattern;
      if (mail.annotations) delete mail.annotations.inputHelperTextAfter;
    }
  }
  // Dienststelle: Kennung aus der Liste des Portals. Das Theme (js/look.js) macht daraus eine Auswahl. Hier nicht "required",
  // sonst fragte Keycloak auch bestehende Konten beim Anmelden danach; wer keine hat, wählt sie im Portal.
  const site = {
    name: 'dienststelle', displayName: 'Dienststelle', multivalued: false,
    validations: { length: { max: 36 }, pattern: { pattern: '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', 'error-message': 'Bitte Ihre Dienststelle aus der Liste auswählen.' } },
    permissions: { view: ['admin', 'user'], edit: ['admin', 'user'] },
  };
  if (attr('dienststelle')) Object.assign(attr('dienststelle'), site); else up.attributes.push(site);
  await api('PUT', '/users/profile', up);
  log(`✓ Registrierung: Hinweise, Dienststelle und Domain-Prüfung${domains.length ? ` (${domains.join(', ')})` : ' (keine Domain-Einschränkung)'}`);
}

// ------------------------------------------------------- 0. Adressen des SPA-Clients
const host = env('PORTAL_HOSTNAME', '').trim();
if (host) {
  const [spa] = await api('GET', `/clients?clientId=portal-frontend`);
  if (spa) {
    const origin = `https://${host}`;
    if (spa.rootUrl !== origin) {
      spa.rootUrl = origin;
      spa.redirectUris = [`${origin}/*`];
      spa.webOrigins = [origin];
      spa.attributes = { ...(spa.attributes ?? {}), 'post.logout.redirect.uris': `${origin}/*` };
      await api('PUT', `/clients/${spa.id}`, spa);
      log(`✓ Portal-Client auf ${origin} umgestellt`);
    } else log(`✓ Portal-Client-Adressen passen (${origin})`);
  }
}

await setupMfa(REALM, env('MFA_ROLE', 'first-level'), `Portal: UHD und Admins`);
// Keycloak-Admin-Konsole (Realm master): TOTP-Pflicht für alle Konten mit Rolle admin – wichtig,
// wenn die Konsole nicht auf ein Admin-Netz beschränkt ist (ADMIN_ALLOW_CIDR=all)
if (env('MASTER_MFA', 'yes') !== 'no') await setupMfa('master', 'admin', 'Keycloak-Admin-Konsole');
A = `${KC}/admin/realms/${enc(REALM)}`;

// ------------------------------------------------------- 2. erstes Portal-Admin-Konto
const username = env('FIRST_ADMIN_USERNAME', '').trim().toLowerCase();
if (username) {
  const email = env('FIRST_ADMIN_EMAIL', '').trim();
  if (PN_PATTERN !== 'off' && !new RegExp(PN_PATTERN).test(username)) die('FIRST_ADMIN_USERNAME: Personalnummer erwartet (8 Ziffern, beginnt mit 1, 6 oder 9).');
  if (!/^[a-z0-9._-]{2,64}$/.test(username)) die('FIRST_ADMIN_USERNAME: nur a–z, 0–9, Punkt, Minus, Unterstrich (2–64 Zeichen).');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) die('FIRST_ADMIN_EMAIL ist keine gültige E-Mail-Adresse.');
  const existing = await api('GET', `/users?username=${enc(username)}&exact=true`);
  let id = existing[0]?.id;
  let password = null;
  if (!id) {
    password = `${randomBytes(12).toString('base64url')}-Aa1!`;
    await api('POST', '/users', {
      username, email, emailVerified: true, enabled: true,
      firstName: env('FIRST_ADMIN_FIRSTNAME', 'Portal'), lastName: env('FIRST_ADMIN_LASTNAME', 'Admin'),
      credentials: [{ type: 'password', value: password, temporary: true }],
      requiredActions: ['CONFIGURE_TOTP'],
    });
    id = (await api('GET', `/users?username=${enc(username)}&exact=true`))[0].id;
  }
  const group = await api('GET', '/group-by-path/IT-Portal-Admins');
  await api('PUT', `/users/${id}/groups/${group.id}`);
  log(`✓ Portal-Admin "${username}" ist Mitglied von /IT-Portal-Admins`);
  if (password) {
    log('');
    log('  Temporäres Passwort (wird NUR JETZT angezeigt, beim 1. Login ändern + TOTP einrichten):');
    log(`  ${password}`);
    log('');
  } else {
    log('  (Konto bestand bereits – Passwort unverändert)');
  }
}
