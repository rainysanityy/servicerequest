/**
 * Minimaler Client für die Keycloak-Admin-REST-API (nur Realm "itportal").
 *
 * Sicherheit:
 *  - Authentisierung per Client-Credentials des vertraulichen Clients "portal-admin-api"
 *    (Service-Account mit query-users, view-users, query-groups, manage-users).
 *  - Feste, konfigurierte Basis-URL im internen Docker-Netz (kein Nutzer-Input → kein SSRF).
 *  - Alle Pfadbestandteile werden URL-kodiert, IDs vorher als UUID validiert.
 *  - Das Backend nutzt ausschließlich: Benutzer suchen, Gruppenmitgliedschaft der drei
 *    Portal-Gruppen ändern, Konto sperren/entsperren, Sitzungen beenden, temporäres Passwort
 *    setzen, OTP-Zugangsdaten entfernen, Konto löschen (nur Administration).
 */
import { randomInt } from 'node:crypto';
import { HttpError } from './util.js';

export const PORTAL_GROUPS = {
  user: '/Mitarbeitende',
  'first-level': '/IT-UHD',
  admin: '/IT-Portal-Admins',
} as const;
export type PortalRole = keyof typeof PORTAL_GROUPS;

/**
 * Gruppen und Rollen, die ein Konto über die reine Rolle "Mitarbeitende" hinausheben – auch außerhalb des
 * Portals. Keycloak-Realm "itportal" ist von Portal UND Admin-Werkbank gemeinsam genutzt: Ein Konto kann im
 * Portal nur "Mitarbeitende" sein, aber über eine Werkbank-Gruppe dort Admin. Solche Konten darf der UHD nicht
 * zurücksetzen (sonst Rechteausweitung ins andere System).
 */
export const WERKBANK_GROUP_PREFIX = '/Werkbank-';
export const WERKBANK_ADMIN_GROUP = '/Werkbank-Admins';
/** Realm-Rollen, die direkt zugewiesen (nicht über eine Portal-Gruppe) ein Konto privilegiert machen. */
export const PRIVILEGED_REALM_ROLES = ['admin', 'first-level'] as const;

export interface KcUser {
  id: string;
  username: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  emailVerified?: boolean;
  enabled: boolean;
  createdTimestamp?: number;
  requiredActions?: string[];
}

interface KcGroup {
  id: string;
  name: string;
  path: string;
}

export interface KeycloakAdminOptions {
  baseUrl: string; // z. B. http://keycloak:8080/auth
  realm: string;
  clientId: string;
  clientSecret: string;
  fetchImpl?: typeof fetch;
}

export class KeycloakAdmin {
  private token: { value: string; exp: number } | null = null;
  private groupIds = new Map<string, string>();
  private readonly f: typeof fetch;

  constructor(private readonly o: KeycloakAdminOptions) {
    this.f = o.fetchImpl ?? fetch;
  }

  private async accessToken(): Promise<string> {
    if (this.token && Date.now() < this.token.exp - 20_000) return this.token.value;
    const res = await this.f(`${this.o.baseUrl}/realms/${encodeURIComponent(this.o.realm)}/protocol/openid-connect/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: this.o.clientId, client_secret: this.o.clientSecret }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new HttpError(502, 'Anmeldung an der Benutzerverwaltung fehlgeschlagen', 'idp_unavailable');
    const data = (await res.json()) as { access_token: string; expires_in: number };
    this.token = { value: data.access_token, exp: Date.now() + data.expires_in * 1000 };
    return data.access_token;
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await this.f(`${this.o.baseUrl}/admin/realms/${encodeURIComponent(this.o.realm)}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${await this.accessToken()}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(8000),
    });
    if (res.status === 404) throw new HttpError(404, 'Benutzer nicht gefunden', 'not_found');
    // Dienstkonto portal-admin-api ohne nötige Rolle (z. B. manage-users fehlt in einer älteren Installation)
    if (res.status === 403) {
      throw new HttpError(502, 'Der Benutzerverwaltung fehlen Rechte in Keycloak (Dienstkonto portal-admin-api, Rolle manage-users). Bitte ./scripts/prod-setup.sh ausführen.', 'idp_forbidden');
    }
    if (!res.ok) throw new HttpError(502, `Benutzerverwaltung antwortet mit Fehler ${res.status}`, 'idp_error');
    if (res.status === 204 || res.headers.get('content-length') === '0') return undefined as T;
    const text = await res.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }

  async groupId(path: string): Promise<string> {
    const cached = this.groupIds.get(path);
    if (cached) return cached;
    const g = await this.call<KcGroup>('GET', `/group-by-path/${path.split('/').filter(Boolean).map(encodeURIComponent).join('/')}`);
    this.groupIds.set(path, g.id);
    return g.id;
  }

  async searchUsers(search: string, first: number, max: number): Promise<{ users: KcUser[]; total: number }> {
    const q = new URLSearchParams({ first: String(first), max: String(max), briefRepresentation: 'true' });
    const c = new URLSearchParams();
    if (search) {
      q.set('search', search);
      c.set('search', search);
    }
    const [users, total] = await Promise.all([
      this.call<KcUser[]>('GET', `/users?${q.toString()}`),
      this.call<number>('GET', `/users/count?${c.toString()}`),
    ]);
    return { users: users.filter((u) => !u.username.startsWith('service-account-')), total };
  }

  async getUser(id: string): Promise<KcUser> {
    return this.call<KcUser>('GET', `/users/${encodeURIComponent(id)}`);
  }

  async groupMemberIds(path: string): Promise<Set<string>> {
    const gid = await this.groupId(path);
    const ids = new Set<string>();
    for (let first = 0; first < 10_000; first += 500) {
      const page = await this.call<KcUser[]>('GET', `/groups/${encodeURIComponent(gid)}/members?first=${first}&max=500&briefRepresentation=true`);
      page.forEach((u) => ids.add(u.id));
      if (page.length < 500) break;
    }
    return ids;
  }

  /**
   * Alle Admins, die sich anmelden können: Mitglieder der Admin-Gruppe und Konten, denen die Realm-Rolle
   * "admin" direkt in Keycloak zugewiesen wurde (das Portal erkennt beide am Token). Für den Schutz
   * "letzter Administrator" – sonst blockiert ein direkt berechtigter zweiter Admin das Löschen des ersten.
   */
  async effectiveAdminIds(): Promise<Set<string>> {
    const ids = await this.groupMemberIds(PORTAL_GROUPS.admin);
    try {
      for (let first = 0; first < 10_000; first += 500) {
        const page = await this.call<KcUser[]>('GET', `/roles/admin/users?first=${first}&max=500&briefRepresentation=true`);
        page.filter((u) => u.enabled !== false).forEach((u) => ids.add(u.id));
        if (page.length < 500) break;
      }
    } catch { /* ohne Leserecht auf Rollen: nur die Gruppe zählen */ }
    return ids;
  }

  /**
   * Konten, die nie automatisch wegen Inaktivität gesperrt oder gelöscht werden: Admins des Portals und der
   * Admin-Werkbank, über die Gruppe oder die direkt zugewiesene Realm-Rolle. Gibt es Gruppe oder Rolle nicht
   * (Portal ohne Werkbank), zählt sie nicht; jeder andere Fehler bricht ab, damit kein Admin übersehen wird.
   */
  async lifecycleExemptIds(): Promise<Set<string>> {
    const missingOk = async (p: Promise<Set<string>>) => p.catch((e: unknown) => {
      if (e instanceof HttpError && e.statusCode === 404) return new Set<string>();
      throw e;
    });
    const sets = await Promise.all([
      this.groupMemberIds(PORTAL_GROUPS.admin),
      missingOk(this.groupMemberIds(WERKBANK_ADMIN_GROUP)),
      ...['admin', 'werkbank-admin'].map((r) => missingOk(this.roleMemberIds(r))),
    ]);
    return new Set(sets.flatMap((s) => [...s]));
  }

  private async roleMemberIds(role: string): Promise<Set<string>> {
    const ids = new Set<string>();
    for (let first = 0; first < 10_000; first += 500) {
      const page = await this.call<KcUser[]>('GET', `/roles/${encodeURIComponent(role)}/users?first=${first}&max=500&briefRepresentation=true`);
      page.forEach((u) => ids.add(u.id));
      if (page.length < 500) break;
    }
    return ids;
  }

  /** Gruppenpfade, in denen das Konto Mitglied ist (nur direkte Mitgliedschaften). */
  async userGroupPaths(id: string): Promise<string[]> {
    const groups = await this.call<KcGroup[]>('GET', `/users/${encodeURIComponent(id)}/groups?briefRepresentation=false&max=200`);
    return groups.map((g) => g.path);
  }

  /** Direkt zugewiesene Realm-Rollen des Kontos (ohne die über Gruppen vererbten). */
  async userRealmRoles(id: string): Promise<string[]> {
    const roles = await this.call<{ name: string }[]>('GET', `/users/${encodeURIComponent(id)}/role-mappings/realm`);
    return roles.map((r) => r.name);
  }

  /**
   * Ist das Konto außerhalb der reinen Mitarbeitenden-Rolle privilegiert – über eine Werkbank-Gruppe oder
   * eine direkt zugewiesene privilegierte Realm-Rolle (admin/first-level ohne die Portal-Gruppe)? Solche Konten
   * darf nur die Administration zurücksetzen. Lässt sich die Mitgliedschaft nicht lesen, gilt das Konto
   * vorsorglich als privilegiert (sichere Vorgabe – der UHD wird dann abgewiesen, die Administration nicht).
   */
  async elevatedElsewhere(id: string): Promise<{ privileged: boolean; reason: string | null }> {
    const [paths, roles] = await Promise.all([
      this.userGroupPaths(id).catch(() => null),
      this.userRealmRoles(id).catch(() => null),
    ]);
    if (paths === null || roles === null) return { privileged: true, reason: 'lookup_failed' };
    const wb = paths.find((p) => p === WERKBANK_GROUP_PREFIX.slice(0, -1) || p.startsWith(WERKBANK_GROUP_PREFIX));
    if (wb) return { privileged: true, reason: `group:${wb}` };
    const role = roles.find((r) => (PRIVILEGED_REALM_ROLES as readonly string[]).includes(r));
    if (role) return { privileged: true, reason: `role:${role}` };
    return { privileged: false, reason: null };
  }

  async addToGroup(userId: string, path: string): Promise<void> {
    await this.call('PUT', `/users/${encodeURIComponent(userId)}/groups/${encodeURIComponent(await this.groupId(path))}`);
  }

  async removeFromGroup(userId: string, path: string): Promise<void> {
    await this.call('DELETE', `/users/${encodeURIComponent(userId)}/groups/${encodeURIComponent(await this.groupId(path))}`);
  }

  async setEnabled(userId: string, enabled: boolean): Promise<void> {
    await this.call('PUT', `/users/${encodeURIComponent(userId)}`, { enabled });
  }

  /** Setzt ein temporäres Passwort – Keycloak verlangt beim nächsten Login ein eigenes. */
  async resetPassword(userId: string, value: string): Promise<void> {
    await this.call('PUT', `/users/${encodeURIComponent(userId)}/reset-password`, { type: 'password', value, temporary: true });
  }

  async credentials(userId: string): Promise<{ id: string; type: string; createdDate?: number }[]> {
    return this.call('GET', `/users/${encodeURIComponent(userId)}/credentials`);
  }

  /** Entfernt alle OTP-Geräte (z. B. Handy verloren); die Einrichtung folgt beim nächsten Login. */
  async removeOtp(userId: string): Promise<number> {
    const otp = (await this.credentials(userId)).filter((c) => c.type === 'otp');
    for (const c of otp) await this.call('DELETE', `/users/${encodeURIComponent(userId)}/credentials/${encodeURIComponent(c.id)}`);
    return otp.length;
  }

  /**
   * Erzwingt die Einrichtung des zweiten Faktors beim nächsten Login, sofern noch kein OTP-Gerät
   * hinterlegt ist (z. B. nach Hochstufung zu UHD/Admin). Liefert true, wenn die Pflicht neu gesetzt wurde.
   */
  async requireOtpSetup(userId: string): Promise<boolean> {
    if ((await this.credentials(userId)).some((c) => c.type === 'otp')) return false;
    const user = await this.getUser(userId);
    const actions = user.requiredActions ?? [];
    if (actions.includes('CONFIGURE_TOTP')) return false;
    await this.call('PUT', `/users/${encodeURIComponent(userId)}`, { requiredActions: [...actions, 'CONFIGURE_TOTP'] });
    return true;
  }

  /** Realm-Einstellungen (nur lesend, Rolle view-realm) – für den Sicherheits-Audit */
  async realm(): Promise<Record<string, unknown>> {
    return this.call('GET', '');
  }

  async userProfileConfig(): Promise<{ attributes: { name: string; validations?: Record<string, unknown> }[] }> {
    return this.call('GET', '/users/profile');
  }

  /** Anmeldeereignisse (Rolle view-events), z. B. LOGIN_ERROR seit einem Datum */
  async events(type: string, dateFrom: string, max = 1000): Promise<{ time: number; ipAddress?: string; details?: Record<string, string> }[]> {
    const q = new URLSearchParams({ type, dateFrom, max: String(max) });
    return this.call('GET', `/events?${q}`);
  }

  /** Zeichnet der Realm erfolgreiche Anmeldungen auf? (Rolle view-events) */
  async recordsLogins(): Promise<boolean> {
    const c = await this.call<{ eventsEnabled?: boolean; enabledEventTypes?: string[] }>('GET', '/events/config');
    return c.eventsEnabled === true && (!c.enabledEventTypes?.length || c.enabledEventTypes.includes('LOGIN'));
  }

  /** Letzte Anmeldung des Kontos an irgendeiner Anwendung des Realms, soweit Keycloak sie noch aufbewahrt (ms) */
  async lastLogin(userId: string): Promise<number | null> {
    const q = new URLSearchParams({ type: 'LOGIN', user: userId, max: '1' });   // neueste zuerst
    const [e] = await this.call<{ time: number }[]>('GET', `/events?${q}`);
    return e?.time ?? null;
  }

  /** Löscht das Konto endgültig (Keycloak). Portal-Daten (Tickets, Audit) bleiben erhalten. */
  async deleteUser(userId: string): Promise<void> {
    await this.call('DELETE', `/users/${encodeURIComponent(userId)}`);
  }

  /** Beendet alle Sitzungen (Rechteentzug wirkt sofort, nicht erst nach Token-Ablauf). */
  async logout(userId: string): Promise<void> {
    await this.call('POST', `/users/${encodeURIComponent(userId)}/logout`);
  }
}

/** Effektive Portal-Rolle aus den Gruppenmitgliedschaften (höchste gewinnt). */
export function roleFromGroups(id: string, admins: Set<string>, uhd: Set<string>): PortalRole {
  if (admins.has(id)) return 'admin';
  if (uhd.has(id)) return 'first-level';
  return 'user';
}

/**
 * Zufälliges temporäres Passwort, das die Realm-Richtlinie erfüllt (≥ 12 Zeichen, Groß-/Kleinbuchstaben,
 * Ziffer, Sonderzeichen). 16 Zeichen ohne verwechselbare Zeichen (0/O, 1/l/I), damit es sich diktieren lässt.
 */
export function temporaryPassword(length = 16): string {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '!#%+-=?@'];
  const all = sets.join('');
  const chars = sets.map((set) => set[randomInt(set.length)]!);
  while (chars.length < length) chars.push(all[randomInt(all.length)]!);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars.join('');
}
