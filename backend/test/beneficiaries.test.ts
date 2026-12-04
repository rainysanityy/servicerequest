import { describe, expect, it } from 'vitest';
import { BeneficiariesInput, checkBeneficiaries, MAX_PERSONS } from '../src/beneficiaries.js';
import { HttpError } from '../src/util.js';

const domains = ['firma.de'];
const parse = (v: unknown) => BeneficiariesInput.parse(v);
const codeOf = (fn: () => void): string | null => {
  try {
    fn();
    return null;
  } catch (e) {
    return e instanceof HttpError ? e.code : 'other';
  }
};

describe('Gruppenanträge – Eingaben', () => {
  it('akzeptiert eine Personenliste und normalisiert leere Felder zu null', () => {
    const v = parse({
      mode: 'persons',
      persons: [
        { name: ' Anna Müller ', personnelNo: '61047110', email: '' },
        { name: 'Ben Schulz', email: 'Ben.Schulz@Firma.de' },
      ],
    });
    expect(v.mode).toBe('persons');
    if (v.mode !== 'persons') return;
    expect(v.persons[0]).toEqual({ name: 'Anna Müller', personnelNo: '61047110', email: null });
    expect(v.persons[1]).toEqual({ name: 'Ben Schulz', personnelNo: null, email: 'ben.schulz@firma.de' });
    expect(codeOf(() => checkBeneficiaries(v, domains))).toBeNull();
  });

  it('akzeptiert eine Abteilung mit Optionen', () => {
    const v = parse({ mode: 'department', department: { name: 'Vertrieb Nord', memberCount: 25, includeFuture: true } });
    expect(v.mode === 'department' && v.department).toEqual({ name: 'Vertrieb Nord', memberCount: 25, includeFuture: true, note: '' });
  });

  it('verlangt je Person Personalnummer oder E-Mail', () => {
    const v = parse({ mode: 'persons', persons: [{ name: 'Anna Müller' }] });
    expect(codeOf(() => checkBeneficiaries(v, domains))).toBe('beneficiary_incomplete');
  });

  it('lehnt Dubletten und fremde Domains ab', () => {
    const dupNo = parse({ mode: 'persons', persons: [{ name: 'A A', personnelNo: '91000001' }, { name: 'B B', personnelNo: '91000001' }] });
    expect(codeOf(() => checkBeneficiaries(dupNo, domains))).toBe('beneficiary_duplicate');
    const dupMail = parse({ mode: 'persons', persons: [{ name: 'A A', email: 'a@firma.de' }, { name: 'B B', email: 'A@firma.de' }] });
    expect(codeOf(() => checkBeneficiaries(dupMail, domains))).toBe('beneficiary_duplicate');
    const foreign = parse({ mode: 'persons', persons: [{ name: 'A A', email: 'a@gmail.com' }] });
    expect(codeOf(() => checkBeneficiaries(foreign, domains))).toBe('beneficiary_domain');
    // Unterdomains sind zulässig, ohne Domainliste ist alles erlaubt
    const sub = parse({ mode: 'persons', persons: [{ name: 'A A', email: 'a@werk.firma.de' }] });
    expect(codeOf(() => checkBeneficiaries(sub, domains))).toBeNull();
    expect(codeOf(() => checkBeneficiaries(foreign, []))).toBeNull();
  });

  it('weist ungültige Strukturen ab', () => {
    expect(() => parse({ mode: 'persons', persons: [] })).toThrow();
    expect(() => parse({ mode: 'persons', persons: [{ name: 'A A', personnelNo: 'ä ö' }] })).toThrow();
    expect(() => parse({ mode: 'persons', persons: [{ name: 'A A', personnelNo: '21234567' }] })).toThrow(); // muss mit 1, 6 oder 9 beginnen
    expect(() => parse({ mode: 'persons', persons: [{ name: 'A A', personnelNo: '6123456' }] })).toThrow(); // 7 Stellen
    expect(() => parse({ mode: 'persons', persons: [{ name: 'A A', email: 'kein-mail' }] })).toThrow();
    expect(() => parse({ mode: 'persons', persons: [{ name: 'A A', email: 'a@firma.de', extra: 1 }] })).toThrow();
    expect(() => parse({ mode: 'department', department: { name: 'X' } })).toThrow();
    expect(() => parse({ mode: 'everyone' })).toThrow();
    const many = Array.from({ length: MAX_PERSONS + 1 }, (_, i) => ({ name: `P ${i}`, personnelNo: `6${String(i).padStart(7, '0')}` }));
    expect(() => parse({ mode: 'persons', persons: many })).toThrow();
  });
});
