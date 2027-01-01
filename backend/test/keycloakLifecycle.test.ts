/** Keycloak-Abfragen für die Sperre inaktiver Konten: ausgenommene Admins, letzte Anmeldung, Ereignisprotokoll. */
import { describe, expect, it } from 'vitest';
import { KeycloakAdmin } from '../src/keycloakAdmin.js';

type Reply = { status?: number; body?: unknown };
function client(routes: Record<string, Reply>) {
  const calls: string[] = [];
  const fetchImpl = (async (url: string) => {
    if (url.endsWith('/token')) return Response.json({ access_token: 't', expires_in: 300 });
    const path = decodeURIComponent(url.split('/admin/realms/itportal')[1]!);
    calls.push(path);
    const hit = routes[path.split('?')[0]!] ?? { status: 404 };
    return Response.json(hit.body ?? {}, { status: hit.status ?? 200 });
  }) as unknown as typeof fetch;
  return { calls, kc: new KeycloakAdmin({ baseUrl: 'http://kc/auth', realm: 'itportal', clientId: 'c', clientSecret: 's', fetchImpl }) };
}
const u = (id: string) => ({ id, username: id, enabled: true });
const portal = { '/group-by-path/IT-Portal-Admins': { body: { id: 'gp' } }, '/groups/gp/members': { body: [u('portal')] }, '/roles/admin/users': { body: [u('direkt')] } };

describe('Sperre inaktiver Konten: Keycloak', () => {
  it('nimmt Admins von Portal und Werkbank aus, über Gruppe oder direkte Rolle', async () => {
    const { kc } = client({ ...portal, '/group-by-path/Werkbank-Admins': { body: { id: 'gw' } }, '/groups/gw/members': { body: [u('werkbank')] }, '/roles/werkbank-admin/users': { body: [u('werkbank-direkt')] } });
    expect([...await kc.lifecycleExemptIds()].sort()).toEqual(['direkt', 'portal', 'werkbank', 'werkbank-direkt']);
  });
  it('kommt ohne Werkbank aus, bricht aber bei anderen Fehlern ab', async () => {
    expect([...await client(portal).kc.lifecycleExemptIds()].sort()).toEqual(['direkt', 'portal']);
    await expect(client({ ...portal, '/group-by-path/Werkbank-Admins': { status: 500 } }).kc.lifecycleExemptIds()).rejects.toThrow();
    await expect(client({ ...portal, '/roles/werkbank-admin/users': { status: 403 } }).kc.lifecycleExemptIds()).rejects.toThrow();
  });
  it('liest die letzte Anmeldung je Konto, gleich an welcher Anwendung', async () => {
    const { kc, calls } = client({ '/events': { body: [{ time: 42 }] } });
    expect(await kc.lastLogin('abc')).toBe(42);
    expect(calls).toEqual(['/events?type=LOGIN&user=abc&max=1']);
    expect(await client({ '/events': { body: [] } }).kc.lastLogin('abc')).toBeNull();
  });
  it('erkennt, ob Anmeldungen aufgezeichnet werden', async () => {
    const on = (body: unknown) => client({ '/events/config': { body } }).kc.recordsLogins();
    expect(await on({ eventsEnabled: true, enabledEventTypes: [] })).toBe(true);
    expect(await on({ eventsEnabled: true, enabledEventTypes: ['LOGIN', 'LOGOUT'] })).toBe(true);
    expect(await on({ eventsEnabled: true, enabledEventTypes: ['LOGOUT'] })).toBe(false);
    expect(await on({ eventsEnabled: false })).toBe(false);
  });
});
