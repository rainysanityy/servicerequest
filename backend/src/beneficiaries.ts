import { z } from 'zod';
import type { DbClient } from './db.js';
import { HttpError, line, text } from './util.js';

/**
 * Gruppenanträge: ein Ticket für mehrere Personen oder eine ganze Abteilung.
 * Je Person werden Name sowie Personalnummer und/oder dienstliche E-Mail erfasst, damit der
 * Support die Konten eindeutig zuordnen kann. Bei einer Abteilung genügt deren Bezeichnung
 * (Umsetzung typischerweise über die Abteilungsgruppe im Verzeichnisdienst).
 */
export const MAX_PERSONS = 200;

const optionalTrimmed = (schema: z.ZodType<string>) =>
  z.union([z.literal(''), schema]).optional().transform((v) => (v ? v : null));

const Person = z
  .object({
    name: line(2, 120),
    personnelNo: optionalTrimmed(z.string().trim().regex(/^[A-Za-z0-9-]{2,20}$/, 'Personalnummer: 2–20 Zeichen (Buchstaben, Ziffern, -)')),
    email: optionalTrimmed(z.string().trim().toLowerCase().max(254).email('Ungültige E-Mail-Adresse')),
  })
  .strict();

const Department = z
  .object({
    name: line(2, 120),
    memberCount: z.number().int().min(1).max(100_000).optional(),
    includeFuture: z.boolean().default(false),
    note: text(0, 500).default(''),
  })
  .strict();

export const BeneficiariesInput = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('persons'), persons: z.array(Person).min(1).max(MAX_PERSONS) }).strict(),
  z.object({ mode: z.literal('department'), department: Department }).strict(),
]);
export type BeneficiariesInput = z.infer<typeof BeneficiariesInput>;

function domainAllowed(email: string, domains: string[]): boolean {
  if (!domains.length) return true;
  const d = email.split('@')[1] ?? '';
  return domains.some((x) => d === x || d.endsWith(`.${x}`));
}

/** Fachliche Prüfung über die Liste hinweg (Pflichtangaben, Dubletten, Domain). */
export function checkBeneficiaries(input: BeneficiariesInput, allowedEmailDomains: string[]): void {
  if (input.mode !== 'persons') return;
  const seenNo = new Set<string>();
  const seenMail = new Set<string>();
  input.persons.forEach((p, i) => {
    const pos = `Person ${i + 1} (${p.name})`;
    if (!p.personnelNo && !p.email) {
      throw new HttpError(422, `${pos}: bitte Personalnummer oder E-Mail-Adresse angeben`, 'beneficiary_incomplete');
    }
    if (p.email && !domainAllowed(p.email, allowedEmailDomains)) {
      throw new HttpError(422, `${pos}: nur dienstliche E-Mail-Adressen (${allowedEmailDomains.map((d) => `@${d}`).join(', ')})`, 'beneficiary_domain');
    }
    const no = p.personnelNo?.toLowerCase();
    if (no) {
      if (seenNo.has(no)) throw new HttpError(422, `${pos}: Personalnummer ist doppelt in der Liste`, 'beneficiary_duplicate');
      seenNo.add(no);
    }
    if (p.email) {
      if (seenMail.has(p.email)) throw new HttpError(422, `${pos}: E-Mail-Adresse ist doppelt in der Liste`, 'beneficiary_duplicate');
      seenMail.add(p.email);
    }
  });
}

export async function insertBeneficiaries(db: DbClient, ticketId: string, input: BeneficiariesInput): Promise<number> {
  if (input.mode === 'department') {
    const d = input.department;
    await db.query(
      `INSERT INTO ticket_beneficiaries (ticket_id, position, kind, name, member_count, include_future, note)
       VALUES ($1, 1, 'department', $2, $3, $4, NULLIF($5, ''))`,
      [ticketId, d.name, d.memberCount ?? null, d.includeFuture, d.note],
    );
    return 1;
  }
  // Eine Anweisung für alle Personen (bis zu 200 Zeilen)
  await db.query(
    `INSERT INTO ticket_beneficiaries (ticket_id, position, kind, name, personnel_no, email)
     SELECT $1, x.pos, 'person', x.name, x.pno, x.email
       FROM unnest($2::smallint[], $3::text[], $4::text[], $5::text[]) AS x(pos, name, pno, email)`,
    [
      ticketId,
      input.persons.map((_, i) => i + 1),
      input.persons.map((p) => p.name),
      input.persons.map((p) => p.personnelNo),
      input.persons.map((p) => p.email),
    ],
  );
  return input.persons.length;
}

export interface BeneficiaryRow {
  id: string;
  position: number;
  kind: 'person' | 'department';
  name: string;
  personnel_no: string | null;
  email: string | null;
  member_count: number | null;
  include_future: boolean;
  note: string | null;
  done_at: string | null;
  done_by_name: string | null;
  has_account: boolean;
}

/** onlyEmail: Begünstigte sehen nur ihren eigenen Eintrag. */
export async function loadBeneficiaries(db: DbClient, ticketId: string, onlyEmail?: string): Promise<BeneficiaryRow[]> {
  const { rows } = await db.query<BeneficiaryRow>(
    `SELECT b.id, b.position, b.kind, b.name, b.personnel_no, b.email, b.member_count, b.include_future, b.note,
            b.done_at, p.display_name AS done_by_name,
            (b.email IS NOT NULL AND EXISTS (SELECT 1 FROM user_profiles u WHERE lower(u.email) = b.email)) AS has_account
       FROM ticket_beneficiaries b LEFT JOIN user_profiles p ON p.sub = b.done_by_sub
      WHERE b.ticket_id = $1 AND ($2::text IS NULL OR b.email = $2)
      ORDER BY b.position`,
    [ticketId, onlyEmail ?? null],
  );
  return rows;
}

/** Ist die Person (über ihre E-Mail-Adresse) Begünstigte eines Tickets? */
export async function isBeneficiary(db: DbClient, ticketId: string, email: string | null): Promise<boolean> {
  if (!email) return false;
  const { rowCount } = await db.query(
    'SELECT 1 FROM ticket_beneficiaries WHERE ticket_id = $1 AND email = $2 LIMIT 1',
    [ticketId, email.toLowerCase()],
  );
  return !!rowCount;
}
