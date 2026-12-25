/**
 * Auskunft nach Art. 15 DSGVO: alle im Portal gespeicherten Daten zu einer Person als Datei
 * (JSON maschinenlesbar, HTML zum Lesen und Ausdrucken). Nur für die Administration.
 *
 * Grundsätze:
 * - Alles, was die Person selbst eingegeben hat oder was über sie gespeichert ist, kommt hinein.
 * - Daten Dritter nur, soweit die Person sie ohnehin sieht (z. B. Nachrichten des Service Desks in eigenen
 *   Tickets). Wer im Audit-Log oder Ticketverlauf an ihr gehandelt hat, erscheint nur als Rolle.
 * - Interne Notizen des IT-Supports nur auf ausdrückliche Auswahl (Art. 15 Abs. 4 DSGVO – Rechte Dritter
 *   vorher prüfen).
 * - Geheimnisse (Passwörter, Zwei-Faktor-Schlüssel, Token) speichert das Portal nicht; Keycloak liefert sie nicht aus.
 */
import type pg from 'pg';
import type { KcUser } from './keycloakAdmin.js';

export const EXPORT_LIMIT = 5000; // je Liste; mehr wird mit Hinweis abgeschnitten

export interface ExportOptions {
  sub: string;
  reason: string;
  includeInternal: boolean;
  kcUser: KcUser | null;
  kcCredentials: { type: string; createdDate?: number }[] | null;
  role: string | null;
  now?: Date;
}

type Row = Record<string, unknown>;

const ROLE_NAME: Record<string, string> = { admin: 'Administration', 'first-level': 'IT-Support (UHD)', user: 'Mitarbeitende', system: 'System' };
function actorLabel(sub: string | null, self: string, roles: string[] | null | undefined): string {
  if (!sub) return 'System';
  if (sub === self) return 'Sie selbst';
  if (roles?.includes('admin')) return ROLE_NAME['admin']!;
  if (roles?.includes('first-level')) return ROLE_NAME['first-level']!;
  return 'Andere Person';
}
const PRIO: Record<string, string> = { low: 'Niedrig', medium: 'Mittel', high: 'Hoch', critical: 'Kritisch' };
const APPROVAL: Record<string, string> = { pending: 'offen', requested: 'angefragt', approved: 'genehmigt', rejected: 'abgelehnt' };
const VIA: Record<string, string> = { approver: 'Freigabeperson', support: 'IT-Support' };
const EVENT: Record<string, string> = {
  created: 'Erstellt', status: 'Status geändert', priority: 'Priorität geändert', assigned: 'Zuständigkeit geändert',
  comment: 'Nachricht', withdrawn: 'Zurückgezogen', solution: 'Lösung', approval: 'Freigabe', beneficiary: 'Personen erledigt',
  merged: 'Zusammengeführt', snoozed: 'Wiedervorlage', site: 'Dienststelle geändert',
};
const MOOD: Record<string, string> = { good: 'gut', neutral: 'neutral', bad: 'schlecht' };
const BOOKING: Record<string, string> = {
  requested: 'angefragt', planned: 'freigegeben', out: 'unterwegs', done: 'abgeschlossen', confirmed: 'bestätigt', rejected: 'abgelehnt', cancelled: 'storniert',
};
const AREA: Record<string, string> = { fleet: 'Fahrzeugbuchung', rooms: 'Raumbuchung', appointments: 'Terminbuchung' };
const VERIF: Record<string, string> = { requested: 'beantragt', approved: 'freigeschaltet', rejected: 'abgelehnt', revoked: 'aufgehoben' };
interface FormField { name: string; label: string; type?: string; options?: { value: string; label: string }[] }
/** Formularangaben mit den Feldbeschriftungen des Formulars statt technischer Feldnamen. */
function readableForm(data: unknown, schema: unknown): Record<string, unknown> {
  const values = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const fields = ((schema as { fields?: FormField[] } | null)?.fields ?? []);
  const out: Record<string, unknown> = {};
  const used = new Set<string>(['_test']);
  for (const f of fields) {
    if (!(f.name in values)) continue;
    used.add(f.name);
    const v = values[f.name];
    out[f.label] = f.type === 'select' ? f.options?.find((o) => o.value === v)?.label ?? v : v;
  }
  for (const [k, v] of Object.entries(values)) if (!used.has(k)) out[k] = v;
  return out;
}
const OUTCOME: Record<string, string> = { success: 'erfolgreich', denied: 'verweigert', failure: 'fehlgeschlagen' };
/** Protokolldetails als eine Textzeile (Tabelle statt verschachtelter Blöcke). */
function compact(x: unknown): string | null {
  if (!x || typeof x !== 'object' || Object.keys(x).length === 0) return null;
  return Object.entries(x as Record<string, unknown>)
    .map(([k, v]) => `${k}: ${typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v)}`).join('; ').slice(0, 2000);
}
const tr = (m: Record<string, string>, v: unknown) => (v === null || v === undefined ? null : m[String(v)] ?? v);
/** Werte im Ticketverlauf lesbar machen; Kennungen von Personen nie ausgeben. */
function eventValue(type: unknown, v: unknown, self: string, statuses: Map<string, string>): unknown {
  if (v === null || v === undefined) return null;
  if (type === 'assigned') return v === self ? 'Sie' : 'IT-Support';
  if (type === 'status' || type === 'created' || type === 'withdrawn') return statuses.get(String(v)) ?? v;
  if (type === 'priority') return tr(PRIO, v);
  if (type === 'approval') return tr(APPROVAL, v);
  return v;
}
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v ?? null);

async function q<T extends Row>(db: pg.Pool | pg.PoolClient, sql: string, params: unknown[]): Promise<{ rows: T[]; truncated: boolean }> {
  const r = await db.query<T>(`${sql} LIMIT ${EXPORT_LIMIT + 1}`, params);
  return { rows: r.rows.slice(0, EXPORT_LIMIT), truncated: r.rows.length > EXPORT_LIMIT };
}

export async function collectPersonalData(db: pg.Pool, o: ExportOptions): Promise<Record<string, unknown>> {
  const sub = o.sub;
  const now = o.now ?? new Date();
  const profile = (await db.query<Row>(
    `SELECT sub, username, display_name, email, roles, first_seen, last_seen, privacy_version, privacy_accepted_at,
            (SELECT s.name FROM sites s WHERE s.id = user_profiles.home_site_id) AS home_site,
            ARRAY(SELECT s.name FROM user_sites us JOIN sites s ON s.id = us.site_id WHERE us.sub = user_profiles.sub ORDER BY s.sort_order) AS sites
       FROM user_profiles WHERE sub = $1`, [sub])).rows[0] ?? null;
  const username = String(profile?.['username'] ?? o.kcUser?.username ?? '');
  const email = String(profile?.['email'] ?? o.kcUser?.email ?? '').toLowerCase();
  const truncated: string[] = [];
  const note = (name: string, t: boolean) => { if (t) truncated.push(name); };

  const statuses = new Map((await db.query<{ code: string; label: string }>('SELECT code, label FROM ticket_statuses')).rows.map((r) => [r.code, r.label]));

  // ---------------------------------------------------------------- eigene Tickets
  const tk = await q<Row>(db,
    `SELECT t.id, t.number, t.title, t.description, t.form_data, s.label AS status, t.priority,
            c.name AS category, ci.name AS catalog_item, ci.form_schema, t.beneficiary_mode,
            t.requester_sub = $1 AS is_requester, t.created_by_sub = $1 AS created_by_me,
            t.created_at, t.updated_at, t.due_at, t.resolved_at, t.closed_at, t.anonymized,
            m.number AS merged_into
       FROM tickets t
       JOIN ticket_statuses s ON s.code = t.status
       JOIN categories c ON c.id = t.category_id
       LEFT JOIN catalog_items ci ON ci.id = t.catalog_item_id
       LEFT JOIN tickets m ON m.id = t.merged_into
      WHERE t.requester_sub = $1 OR t.created_by_sub = $1
      ORDER BY t.created_at`, [sub]);
  note('tickets', tk.truncated);
  const ids = tk.rows.map((r) => r['id'] as string);

  // ANY('{}') liefert keine Zeilen – die Abfragen laufen also auch ohne eigene Tickets
  const [comments, events, approvals, feedback, benef] = await Promise.all([
    db.query<Row>(
      `SELECT c.ticket_id, c.created_at, c.author_sub, c.author_role, c.internal, c.body, p.display_name
         FROM ticket_comments c LEFT JOIN user_profiles p ON p.sub = c.author_sub
        WHERE c.ticket_id = ANY($1) ${o.includeInternal ? '' : 'AND NOT c.internal'} ORDER BY c.created_at`, [ids]),
    db.query<Row>(
      `SELECT e.ticket_id, e.created_at, e.event_type, e.from_value, e.to_value, e.actor_sub, p.roles
         FROM ticket_events e LEFT JOIN user_profiles p ON p.sub = e.actor_sub
        WHERE e.ticket_id = ANY($1) ORDER BY e.created_at, e.id`, [ids]),
    db.query<Row>(
      `SELECT ticket_id, approver_email, state, decided_via, comment, created_at, decided_at FROM ticket_approvals WHERE ticket_id = ANY($1)`, [ids]),
    db.query<Row>(`SELECT ticket_id, rating, comment, created_at FROM ticket_feedback WHERE ticket_id = ANY($1)`, [ids]),
    db.query<Row>(
      `SELECT ticket_id, position, kind, name, personnel_no, email, member_count, include_future, note, done_at
         FROM ticket_beneficiaries WHERE ticket_id = ANY($1) ORDER BY ticket_id, position`, [ids]),
  ]);

  const by = <T extends Row>(rows: T[]) => {
    const m = new Map<string, T[]>();
    for (const r of rows) { const k = r['ticket_id'] as string; m.set(k, [...(m.get(k) ?? []), r]); }
    return m;
  };
  const cBy = by(comments.rows), eBy = by(events.rows), aBy = by(approvals.rows), fBy = by(feedback.rows), bBy = by(benef.rows);

  const tickets = tk.rows.map((t) => {
    const id = t['id'] as string;
    const a = aBy.get(id)?.[0];
    const f = fBy.get(id)?.[0];
    return {
      nummer: t['number'],
      titel: t['title'],
      beschreibung: t['description'],
      formularangaben: readableForm(t['form_data'], t['form_schema']),
      status: t['status'],
      prioritaet: tr(PRIO, t['priority']),
      kategorie: t['category'],
      katalogeintrag: t['catalog_item'] ?? null,
      ihre_rolle: !t['is_requester'] ? 'von Ihnen im Auftrag einer anderen Person angelegt'
        : t['created_by_me'] === false ? 'anfragende Person (vom IT-Support in Ihrem Auftrag angelegt)' : 'anfragende Person',
      erstellt_am: iso(t['created_at']),
      zuletzt_geaendert: iso(t['updated_at']),
      faellig_am: iso(t['due_at']),
      geloest_am: iso(t['resolved_at']),
      geschlossen_am: iso(t['closed_at']),
      anonymisiert: t['anonymized'],
      zusammengefuehrt_mit: t['merged_into'] ?? null,
      fuer_personen: (bBy.get(id) ?? []).map((b) => ({
        art: b['kind'] === 'department' ? 'Abteilung' : 'Person', name: b['name'], personalnummer: b['personnel_no'] ?? null,
        e_mail: b['email'] ?? null, anzahl: b['member_count'] ?? null, notiz: b['note'] ?? null, erledigt_am: iso(b['done_at']),
      })),
      freigabe: a ? {
        freigabeperson_e_mail: a['approver_email'], ergebnis: tr(APPROVAL, a['state']), entschieden_ueber: tr(VIA, a['decided_via']),
        kommentar: a['comment'] ?? null, angefragt_am: iso(a['created_at']), entschieden_am: iso(a['decided_at']),
      } : null,
      bewertung: f ? { sterne: f['rating'], kommentar: f['comment'] ?? null, am: iso(f['created_at']) } : null,
      nachrichten: (cBy.get(id) ?? []).map((c) => ({
        am: iso(c['created_at']),
        von: c['author_sub'] === sub ? 'Sie selbst' : c['author_role'] === 'system' ? 'System' : `${c['display_name'] ?? 'Unbekannt'} (${ROLE_NAME[String(c['author_role'])] ?? c['author_role']})`,
        intern: c['internal'],
        text: c['body'],
      })),
      verlauf: (eBy.get(id) ?? []).map((e) => ({
        am: iso(e['created_at']), ereignis: tr(EVENT, e['event_type']),
        von: eventValue(e['event_type'], e['from_value'], sub, statuses), nach: eventValue(e['event_type'], e['to_value'], sub, statuses),
        durch: ((l) => (l === 'Andere Person' && e['event_type'] === 'approval' ? 'Freigabeperson' : l))(
          actorLabel(e['actor_sub'] as string | null, sub, e['roles'] as string[] | null)),
      })),
    };
  });

  // ---------------------------------------------------------------- weitere Daten
  const [asBenef, ownComments, ownActions, assigned, approverOf, verification, delegations, notifications, portalFeedback, pilot, lifecycle, audit] = await Promise.all([
    q<Row>(db,
      `SELECT t.number, b.kind, b.name, b.personnel_no, b.email, b.note, b.done_at
         FROM ticket_beneficiaries b JOIN tickets t ON t.id = b.ticket_id
        WHERE (b.personnel_no IS NOT NULL AND lower(b.personnel_no) = lower($1)) OR (b.email IS NOT NULL AND b.email = $2)
        ORDER BY t.created_at`, [username || '\u0000', email || '\u0000']),
    q<Row>(db,
      `SELECT t.number, c.created_at, c.internal, c.body FROM ticket_comments c JOIN tickets t ON t.id = c.ticket_id
        WHERE c.author_sub = $1 AND NOT (t.requester_sub = $1 OR t.created_by_sub IS NOT DISTINCT FROM $1)
        ORDER BY c.created_at`, [sub]),
    q<Row>(db,
      `SELECT t.number, e.created_at, e.event_type, e.from_value, e.to_value FROM ticket_events e JOIN tickets t ON t.id = e.ticket_id
        WHERE e.actor_sub = $1 AND NOT (t.requester_sub = $1 OR t.created_by_sub IS NOT DISTINCT FROM $1)
        ORDER BY e.created_at, e.id`, [sub]),
    q<Row>(db, `SELECT t.number, s.label AS status, t.created_at FROM tickets t JOIN ticket_statuses s ON s.code = t.status WHERE t.assignee_sub = $1 ORDER BY t.created_at`, [sub]),
    q<Row>(db,
      `SELECT t.number, a.state, a.decided_via, a.comment, a.created_at, a.decided_at, a.decided_by_sub = $1 AS decided_by_me
         FROM ticket_approvals a JOIN tickets t ON t.id = a.ticket_id
        WHERE a.approver_email = $2 OR a.decided_by_sub = $1 ORDER BY a.created_at`, [sub, email || '\u0000']),
    db.query<Row>(`SELECT state, department, note, requested_at, decided_at, decision_comment FROM approver_verifications WHERE sub = $1`, [sub]),
    db.query<Row>(
      `SELECT approver_email, delegate_email, from_date, until_date, created_at FROM approval_delegations
        WHERE approver_email = $1 OR delegate_email = $1`, [email || '\u0000']),
    q<Row>(db,
      `SELECT n.created_at, n.kind, n.message, t.number, n.read_at FROM notifications n LEFT JOIN tickets t ON t.id = n.ticket_id
        WHERE n.recipient_sub = $1 ORDER BY n.created_at`, [sub]),
    q<Row>(db, `SELECT created_at, mood, message, page, done_at FROM portal_feedback WHERE author_sub = $1 ORDER BY created_at`, [sub]),
    db.query<Row>(`SELECT note, added_at FROM pilot_users WHERE username = lower($1)`, [username || '\u0000']),
    db.query<Row>(`SELECT tracked_since, locked_at, unlocked_at FROM account_lifecycle WHERE sub = $1`, [sub]),
    q<Row>(db,
      `SELECT ts, action, entity_type, entity_id, outcome, host(client_ip) AS ip, details, actor_sub, actor_roles
         FROM audit_log
        WHERE actor_sub = $1 OR (entity_type = 'user' AND entity_id IN ($1, $2))
        ORDER BY id`, [sub, username || '\u0000']),
  ]);
  // Auch bei ausgeschaltetem Bereich: Die Daten sind weiterhin gespeichert.
  const [trips, roomBookings, managed] = await Promise.all([
    q<Row>(db,
      `SELECT t.number, v.name AS vehicle, v.plate, t.unit, t.dest, t.purpose, t.persons, t.note, t.starts_at, t.ends_at, t.status, t.decision_note, t.issued_at, t.returned_at,
              t.km_out, t.km_in, t.return_note, ARRAY(SELECT f.name FROM fleet_files f WHERE f.trip_id = t.id ORDER BY f.created_at) AS files, t.created_at
         FROM fleet_trips t JOIN fleet_vehicles v ON v.id = t.vehicle_id WHERE t.driver_sub = $1 ORDER BY t.created_at`, [sub]),
    q<Row>(db,
      `SELECT r.name AS room, b.title, b.persons, b.note, b.starts_at, b.ends_at, b.status, b.decision_note, b.created_at
         FROM room_bookings b JOIN rooms r ON r.id = b.room_id WHERE b.booked_by_sub = $1 ORDER BY b.created_at`, [sub]),
    db.query<Row>(`SELECT module, NULL AS room, created_at FROM module_managers WHERE sub = $1
       UNION ALL SELECT 'rooms', r.name, m.created_at FROM room_managers m JOIN rooms r ON r.id = m.room_id WHERE m.sub = $1 ORDER BY module, room`, [sub]),
  ]);
  const appointments = await q<Row>(db,
    `SELECT topic, note, starts_at, ends_at, status, cancelled_by_uhd, message, created_at FROM appointments WHERE booked_by_sub = $1 ORDER BY created_at`, [sub]);
  note('termine_beim_uhd', appointments.truncated);
  note('fahrauftraege', trips.truncated); note('raumbuchungen', roomBookings.truncated);
  note('als_beguenstigte_person', asBenef.truncated); note('eigene_nachrichten_in_anderen_tickets', ownComments.truncated);
  note('eigene_aktionen_in_anderen_tickets', ownActions.truncated); note('ihnen_zugewiesene_tickets', assigned.truncated);
  note('freigaben', approverOf.truncated); note('benachrichtigungen', notifications.truncated);
  note('portal_feedback', portalFeedback.truncated); note('protokoll', audit.truncated);

  // Kennungen anderer Personen in Protokolldetails unkenntlich machen (Art. 15 Abs. 4 DSGVO)
  const strings = new Set<string>();
  const walk = (x: unknown) => {
    if (typeof x === 'string' && x.length <= 255) strings.add(x);
    else if (Array.isArray(x)) x.forEach(walk);
    else if (x && typeof x === 'object') Object.values(x).forEach(walk);
  };
  audit.rows.forEach((r) => walk(r['details']));
  const others = new Set(strings.size ? (await db.query<{ sub: string }>(
    'SELECT sub FROM user_profiles WHERE sub = ANY($1) AND sub <> $2', [[...strings], sub])).rows.map((r) => r.sub) : []);
  const scrub = (x: unknown): unknown => {
    if (typeof x === 'string') return others.has(x) ? '[andere Person]' : x === sub ? '[Sie]' : x;
    if (Array.isArray(x)) return x.map(scrub);
    if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, val]) => [k, scrub(val)]));
    return x;
  };

  const notice = (await db.query<{ version: number; body: string }>(
    'SELECT version, body FROM privacy_notices ORDER BY version DESC LIMIT 1')).rows[0] ?? null;

  const v = verification.rows[0];
  const lc = lifecycle.rows[0];
  const kc = o.kcUser;
  return {
    auskunft: {
      art: 'Auskunft nach Art. 15 DSGVO – Kopie der im IT-Service-Portal gespeicherten personenbezogenen Daten',
      erstellt_am: now.toISOString(),
      erstellt_durch: 'Portal-Administration',
      vorgang: o.reason,
      interne_notizen_enthalten: o.includeInternal,
      herkunft_der_daten: 'Zentrale Anmeldung (Keycloak) sowie Ihre eigenen Eingaben im Portal und die Bearbeitung durch den IT-Support',
      empfaenger: 'IT-Support (UHD) und Portal-Administration; keine Weitergabe an Dritte',
      speicherdauer: 'IP-Adressen 90 Tage, Protokolleinträge 1 Jahr, abgeschlossene Tickets werden nach 3 Jahren anonymisiert; Konten ohne Anmeldung werden nach 90 Tagen gesperrt und nach 180 Tagen gelöscht (Werte laut Datenschutzerklärung)',
      nicht_enthalten: 'Passwörter und Zwei-Faktor-Schlüssel (nicht im Portal gespeichert, nur als Verfahren angegeben)'
        + (o.includeInternal ? '' : '; interne Notizen des IT-Supports (auf Anfrage nach Prüfung der Rechte Dritter)'),
      abgeschnittene_listen: truncated.length ? truncated.map((t) => `${t} (nur die ersten ${EXPORT_LIMIT} Einträge)`) : [],
      datenschutzerklaerung: notice ? { version: notice.version, text: notice.body } : null,
    },
    konto: kc ? {
      benutzername: kc.username, vorname: kc.firstName ?? null, nachname: kc.lastName ?? null, e_mail: kc.email ?? null,
      e_mail_bestaetigt: kc.emailVerified ?? null, aktiv: kc.enabled, angelegt_am: kc.createdTimestamp ? new Date(kc.createdTimestamp).toISOString() : null,
      rolle_im_portal: o.role ? ROLE_NAME[o.role] ?? o.role : null,
      anmeldeverfahren: (o.kcCredentials ?? []).map((c) => ({
        verfahren: c.type === 'otp' ? 'Zwei-Faktor (TOTP)' : c.type === 'password' ? 'Passwort' : c.type,
        eingerichtet_am: c.createdDate ? new Date(c.createdDate).toISOString() : null,
      })),
    } : null,
    profil: profile ? {
      benutzername: profile['username'], anzeigename: profile['display_name'], e_mail: profile['email'] ?? null,
      rollen: profile['roles'], // zurückgestellt (Migration 029), aber noch gespeichert
      ...(profile['home_site'] ? { dienststelle: profile['home_site'] } : {}),
      ...((profile['sites'] as string[]).length ? { zugeordnete_dienststellen: profile['sites'] } : {}),
      erste_anmeldung: iso(profile['first_seen']), letzte_anmeldung: iso(profile['last_seen']),
      datenschutzerklaerung_bestaetigt: profile['privacy_accepted_at'] ? { version: profile['privacy_version'], am: iso(profile['privacy_accepted_at']) } : null,
    } : null,
    kontostatus: lc ? { beobachtet_seit: iso(lc['tracked_since']), wegen_inaktivitaet_gesperrt_am: iso(lc['locked_at']), entsperrt_am: iso(lc['unlocked_at']) } : null,
    pilotgruppe: pilot.rows[0] ? { notiz: pilot.rows[0]['note'] ?? null, aufgenommen_am: iso(pilot.rows[0]['added_at']) } : null,
    tickets,
    als_beguenstigte_person: asBenef.rows.map((b) => ({
      ticket: b['number'], name: b['name'], personalnummer: b['personnel_no'] ?? null, e_mail: b['email'] ?? null,
      notiz: b['note'] ?? null, erledigt_am: iso(b['done_at']),
    })),
    freigaben: {
      als_freigabeperson: approverOf.rows.map((a) => ({
        ticket: a['number'], ergebnis: tr(APPROVAL, a['state']), entschieden_ueber: tr(VIA, a['decided_via']), kommentar: a['comment'] ?? null,
        angefragt_am: iso(a['created_at']), entschieden_am: iso(a['decided_at']), von_ihnen_entschieden: a['decided_by_me'] ?? false,
      })),
      freischaltung_abteilungsleitung: v ? {
        status: tr(VERIF, v['state']), abteilung: v['department'], notiz: v['note'] ?? null, beantragt_am: iso(v['requested_at']),
        entschieden_am: iso(v['decided_at']), begruendung: v['decision_comment'] ?? null,
      } : null,
      vertretungen: delegations.rows.map((d) => ({
        ihre_rolle: d['approver_email'] === email ? 'vertreten durch' : 'Vertretung für',
        andere_person_e_mail: d['approver_email'] === email ? d['delegate_email'] : d['approver_email'],
        von: d['from_date'] instanceof Date ? d['from_date'].toISOString().slice(0, 10) : d['from_date'],
        bis: d['until_date'] instanceof Date ? d['until_date'].toISOString().slice(0, 10) : d['until_date'] ?? null,
        eingetragen_am: iso(d['created_at']),
      })),
    },
    eigene_beitraege_in_anderen_tickets: {
      nachrichten: ownComments.rows.map((c) => ({ ticket: c['number'], am: iso(c['created_at']), intern: c['internal'], text: c['body'] })),
      aktionen: ownActions.rows.map((e) => ({ ticket: e['number'], am: iso(e['created_at']), ereignis: tr(EVENT, e['event_type']),
        von: eventValue(e['event_type'], e['from_value'], sub, statuses), nach: eventValue(e['event_type'], e['to_value'], sub, statuses) })),
      ihnen_zugewiesene_tickets: assigned.rows.map((t) => ({ ticket: t['number'], status: t['status'], erstellt_am: iso(t['created_at']) })),
    },
    benachrichtigungen: notifications.rows.map((n) => ({ am: iso(n['created_at']), text: n['message'], ticket: n['number'] ?? null, gelesen_am: iso(n['read_at']) })),
    fahrauftraege: trips.rows.map((t) => ({
      nummer: t['number'], fahrzeug: `${t['vehicle']} (${t['plate']})`, bereich: t['unit'] || null, ziel: t['dest'], zweck: t['purpose'], personen: t['persons'] ?? null,
      bemerkung: t['note'] || null, von: iso(t['starts_at']), bis: iso(t['ends_at']), status: tr(BOOKING, t['status']), begruendung: t['decision_note'] || null,
      ausgegeben_am: iso(t['issued_at']), zurueck_am: iso(t['returned_at']), kilometer_ausgabe: t['km_out'] ?? null, kilometer_rueckgabe: t['km_in'] ?? null,
      bemerkung_rueckgabe: t['return_note'] || null, dokumente: (t['files'] as string[]).join(', ') || null, erstellt_am: iso(t['created_at']),
    })),
    raumbuchungen: roomBookings.rows.map((b) => ({
      raum: b['room'], titel: b['title'], personen: b['persons'] ?? null, bemerkung: b['note'] || null, von: iso(b['starts_at']), bis: iso(b['ends_at']),
      status: tr(BOOKING, b['status']), begruendung: b['decision_note'] || null, erstellt_am: iso(b['created_at']),
    })),
    verwaltung_von_bereichen: managed.rows.map((m) => ({ bereich: tr(AREA, m['module']), ...(m['room'] ? { raum: m['room'] } : {}), seit: iso(m['created_at']) })),
    termine_beim_uhd: appointments.rows.map((a) => ({
      anliegen: a['topic'], bemerkung: a['note'] || null, von: iso(a['starts_at']), bis: iso(a['ends_at']),
      status: a['status'] === 'booked' ? 'gebucht' : a['cancelled_by_uhd'] ? 'vom UHD abgesagt' : 'storniert', nachricht_des_uhd: a['message'] || null, erstellt_am: iso(a['created_at']),
    })),
    portal_feedback: portalFeedback.rows.map((f) => ({ am: iso(f['created_at']), stimmung: tr(MOOD, f['mood']), text: f['message'], seite: f['page'] ?? null, erledigt_am: iso(f['done_at']) })),
    protokoll: audit.rows.map((a) => ({
      zeit: iso(a['ts']), aktion: a['action'], objekt: `${a['entity_type']}${a['entity_id'] ? ` ${a['entity_id']}` : ''}`,
      ergebnis: tr(OUTCOME, a['outcome']), ip_adresse: a['ip'] ?? null,
      durch: actorLabel(a['actor_sub'] as string | null, sub, a['actor_roles'] as string[] | null),
      details: compact(scrub(a['details'])),
    })),
  };
}

// ---------------------------------------------------------------- HTML-Fassung (zum Lesen und Ausdrucken)
const LABEL: Record<string, string> = {
  auskunft: 'Über diese Auskunft', konto: 'Konto (zentrale Anmeldung)', profil: 'Profil im Portal', kontostatus: 'Kontostatus',
  pilotgruppe: 'Pilotgruppe', tickets: 'Ihre Tickets', als_beguenstigte_person: 'Tickets, in denen Sie als begünstigte Person stehen',
  freigaben: 'Freigaben', eigene_beitraege_in_anderen_tickets: 'Ihre Beiträge in Tickets anderer Personen',
  benachrichtigungen: 'Benachrichtigungen', fahrauftraege: 'Fahraufträge', raumbuchungen: 'Raumbuchungen', verwaltung_von_bereichen: 'Verwaltung von Fahrzeug- und Raumbuchung',
  zurueck_am: 'Zurück am', kilometer_rueckgabe: 'Kilometer bei Rückgabe', kilometer_ausgabe: 'Kilometer bei Ausgabe', bemerkung_rueckgabe: 'Bemerkung zur Rückgabe', portal_feedback: 'Feedback zum Portal', protokoll: 'Protokoll (Audit-Log)',
  e_mail: 'E-Mail', e_mail_bestaetigt: 'E-Mail bestätigt', prioritaet: 'Priorität', faellig_am: 'Fällig am', geloest_am: 'Gelöst am',
  freigabeperson_e_mail: 'Freigabeperson (E-Mail)', entschieden_ueber: 'Entschieden über',
  ip_adresse: 'IP-Adresse', datenschutzerklaerung: 'Datenschutzerklärung', datenschutzerklaerung_bestaetigt: 'Datenschutzerklärung bestätigt',
  empfaenger: 'Empfänger', speicherdauer: 'Speicherdauer', herkunft_der_daten: 'Herkunft der Daten', nicht_enthalten: 'Nicht enthalten',
  abgeschnittene_listen: 'Abgekürzte Listen', interne_notizen_enthalten: 'Interne Notizen enthalten', fuer_personen: 'Für Personen',
  wegen_inaktivitaet_gesperrt_am: 'Wegen Inaktivität gesperrt am', von_ihnen_entschieden: 'Von Ihnen entschieden',
  begruendung: 'Begründung', ihnen_zugewiesene_tickets: 'Ihnen zugewiesene Tickets', andere_person_e_mail: 'Andere Person (E-Mail)',
  formularangaben: 'Formularangaben', ihre_rolle: 'Ihre Rolle', zuletzt_geaendert: 'Zuletzt geändert', erstellt_durch: 'Erstellt durch',
  rolle_im_portal: 'Rolle im Portal', anmeldeverfahren: 'Anmeldeverfahren', eingerichtet_am: 'Eingerichtet am', zusammengefuehrt_mit: 'Zusammengeführt mit',
};
const label = (k: string) => LABEL[k] ?? (k.charAt(0).toUpperCase() + k.slice(1)).replace(/_/g, ' ');
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const fmtDate = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Berlin' });

function scalar(v: unknown): string {
  if (v === null || v === undefined || v === '') return '<span class="none">–</span>';
  if (typeof v === 'boolean') return v ? 'ja' : 'nein';
  if (typeof v === 'string' && DATE.test(v)) return esc(fmtDate.format(new Date(v)));
  if (typeof v === 'string') return esc(v).replace(/\n/g, '<br>');
  return esc(String(v));
}
const isPlain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const flat = (o: Record<string, unknown>) => Object.values(o).every((x) => !isPlain(x) && !Array.isArray(x));

function render(v: unknown, depth: number): string {
  if (Array.isArray(v)) {
    if (v.length === 0) return '<p class="none">Keine Einträge.</p>';
    if (v.every((x) => !isPlain(x) && !Array.isArray(x))) return `<p>${v.map(scalar).join(', ')}</p>`;
    if (v.every((x) => isPlain(x) && flat(x))) {
      const keys = [...new Set(v.flatMap((x) => Object.keys(x as Row)))];
      return `<table><thead><tr>${keys.map((k) => `<th>${esc(label(k))}</th>`).join('')}</tr></thead><tbody>${
        v.map((x) => `<tr>${keys.map((k) => `<td>${scalar((x as Row)[k])}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    }
    return v.map((x, i) => `<div class="item"><h${Math.min(depth + 1, 6)}>${isPlain(x) && x['nummer'] ? esc(`${x['nummer']} · ${x['titel'] ?? ''}`) : `Eintrag ${i + 1}`}</h${Math.min(depth + 1, 6)}>${render(x, depth + 1)}</div>`).join('');
  }
  if (isPlain(v)) {
    const simple = Object.entries(v).filter(([, x]) => !isPlain(x) && !Array.isArray(x));
    const nested = Object.entries(v).filter(([, x]) => isPlain(x) || Array.isArray(x));
    let out = simple.length ? `<dl>${simple.map(([k, x]) => `<dt>${esc(label(k))}</dt><dd>${scalar(x)}</dd>`).join('')}</dl>` : '';
    for (const [k, x] of nested) out += `<h${Math.min(depth + 1, 6)}>${esc(label(k))}</h${Math.min(depth + 1, 6)}>${render(x, depth + 1)}`;
    return out;
  }
  return `<p>${scalar(v)}</p>`;
}

export function personalDataHtml(data: Record<string, unknown>, title: string): string {
  const sections = Object.entries(data).map(([k, v]) =>
    `<section><h2>${esc(label(k))}</h2>${v === null ? '<p class="none">Keine Daten gespeichert.</p>' : render(v, 2)}</section>`).join('\n');
  return `<!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
  body { font: 15px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: #1b1b22; background: #f6f6f9; margin: 0; }
  main { max-width: 1040px; margin: 0 auto; padding: 32px 24px 64px; }
  header { border-bottom: 3px solid #4f46e5; padding-bottom: 16px; margin-bottom: 24px; }
  h1 { font-size: 26px; margin: 0 0 4px; } h2 { font-size: 20px; margin: 0 0 12px; color: #312e81; }
  h3 { font-size: 17px; margin: 20px 0 8px; } h4, h5, h6 { font-size: 15px; margin: 14px 0 6px; }
  section { background: #fff; border: 1px solid #e3e3ea; border-radius: 12px; padding: 20px 24px; margin: 0 0 18px; break-inside: avoid-page; }
  .item { border-top: 1px solid #ececf2; padding-top: 8px; margin-top: 12px; }
  dl { display: grid; grid-template-columns: minmax(180px, 30%) 1fr; gap: 4px 16px; margin: 0; }
  dt { color: #5b5b6e; } dd { margin: 0; overflow-wrap: anywhere; }
  table { width: 100%; border-collapse: collapse; margin: 4px 0 8px; font-size: 14px; }
  th, td { text-align: left; vertical-align: top; padding: 6px 8px; border-bottom: 1px solid #ececf2; overflow-wrap: break-word; }
  th { background: #f1f1f7; font-weight: 600; }
  .none { color: #8a8a9a; }
  .meta { color: #5b5b6e; margin: 0; }
  @media print { body { background: #fff; } section { border: none; padding: 0; } }
</style></head>
<body><main>
<header><h1>${esc(title)}</h1><p class="meta">Diese Datei enthält alle im IT-Service-Portal zu Ihrer Person gespeicherten Daten. Eine maschinenlesbare Fassung (JSON) erhalten Sie auf Wunsch zusätzlich.</p></header>
${sections}
</main></body></html>
`;
}
