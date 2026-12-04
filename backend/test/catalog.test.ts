import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FormSchema, parseFormData } from '../src/formSchema.js';

// Formulare direkt aus der Migration lesen – so wird genau das geprüft, was ausgeliefert wird
const sql = readFileSync(new URL('../migrations/004_catalog_v3.sql', import.meta.url), 'utf8');
const ITEM = /\('([a-z-]+)', '([^']+)', '[^']*', '\w+', (?:TRUE|FALSE), (?:TRUE|FALSE), \d+,\s*'(\{[\s\S]*?\})'::jsonb\)/g;
const items = new Map([...sql.matchAll(ITEM)].map((m) => [m[2]!, JSON.parse(m[3]!.replace(/''/g, "'")) as unknown]));
const form = (name: string) => {
  const f = items.get(name);
  if (!f) throw new Error(`Formular fehlt: ${name}`);
  return f;
};
const who = { personnelNo: '61047110', requesterEmail: 'anna.mueller@firma.de', department: 'Vertrieb' };

describe('Katalog v3 (004_catalog_v3.sql)', () => {
  it('enthält alle acht Formulare, jedes gültig und mit Personalnummer/E-Mail/Abteilung', () => {
    expect([...items.keys()].sort()).toEqual([
      'Berechtigungen Mail & Fileservice', 'Hardware beantragen', 'LAN-Port beantragen', 'Neuinstallation Notebook', 'Onboarding',
      'Telefonie beantragen', 'Umzug (Bürowechsel)', 'Zertifikat beantragen, sperren oder Verlust melden',
    ].sort());
    for (const [name, raw] of items) {
      const s = FormSchema.parse(raw);
      const f = Object.fromEntries(s.fields.map((x) => [x.name, x]));
      expect(f['personnelNo']?.required, name).toBe(true);
      expect(f['requesterEmail']?.type, name).toBe('email');
      expect(f['requesterEmail']?.prefill, name).toBe('email');
      expect(f['department']?.required, name).toBe(true);
    }
  });

  it('Onboarding', () => {
    const r = parseFormData(form('Onboarding'), { ...who, hwNotebook: true, hwHeadset: true, mailAccess: 'vertrieb@firma.de – Lesen', notes: 'Start 1.2.' });
    expect(r['hwNotebook']).toBe(true);
    expect(() => parseFormData(form('Onboarding'), { requesterEmail: 'a@b.de', department: 'X' })).toThrow(); // Personalnummer fehlt
  });

  it('Berechtigungen: Postfach und/oder Laufwerk mit Lesen/Schreiben', () => {
    const f = form('Berechtigungen Mail & Fileservice');
    expect(parseFormData(f, { ...who, needMail: true, mailbox: 'vertrieb@firma.de', mailRight: 'write' })['mailRight']).toBe('write');
    expect(parseFormData(f, { ...who, needFile: true, drive: 'S:\\Vertrieb', fileRight: 'read' })['drive']).toBe('S:\\Vertrieb');
    expect(() => parseFormData(f, { ...who })).toThrow(); // weder Postfach noch Laufwerk
    expect(() => parseFormData(f, { ...who, needMail: true, mailbox: 'vertrieb@firma.de' })).toThrow(); // Recht fehlt
    expect(() => parseFormData(f, { ...who, needFile: true, drive: 'S:\\X', fileRight: 'admin' })).toThrow(); // unbekanntes Recht
    // Werte nicht gewählter Bereiche werden verworfen
    expect(parseFormData(f, { ...who, needMail: true, mailbox: 'a@firma.de', mailRight: 'read', drive: 'S:\\X' })['drive']).toBeUndefined();
  });

  it('Umzug und LAN-Port', () => {
    expect(() => parseFormData(form('Umzug (Bürowechsel)'), { ...who, multipleDevices: 'yes', serials: 'PF3K9Z21\nCN0X12', newRoom: 'Geb. B 2.14', lanPort: 'B2.14-03' })).not.toThrow();
    expect(() => parseFormData(form('Umzug (Bürowechsel)'), { ...who, multipleDevices: 'yes', newRoom: 'B 2.14', lanPort: 'x' })).toThrow();
    expect(() => parseFormData(form('LAN-Port beantragen'), { ...who, site: 'Hauptverwaltung', building: 'B', room: '2.14', lanPort: 'B2.14-03' })).not.toThrow();
  });

  it('Neuinstallation Notebook und Hardware', () => {
    expect(() => parseFormData(form('Neuinstallation Notebook'), { ...who, serial: 'PF3K9Z21', phone: '+49 30 1234-567' })).not.toThrow();
    expect(() => parseFormData(form('Neuinstallation Notebook'), { ...who, serial: 'PF3K9Z21', phone: 'ruf mich an' })).toThrow();
    const hw = form('Hardware beantragen');
    const loc = { site: 'Hauptverwaltung', building: 'B', room: '2.14', lanPort: 'B2.14-03' };
    expect(parseFormData(hw, { ...who, ...loc, requestType: 'accessory', currentSerial: 'PF3K9Z21', accHeadset: true })['accHeadset']).toBe(true);
    expect(() => parseFormData(hw, { ...who, ...loc, requestType: 'accessory', accHeadset: true })).toThrow(); // Seriennummer fehlt
    expect(() => parseFormData(hw, { ...who, ...loc, requestType: 'notebook' })).toThrow(); // Dienstposten fehlt
    expect(parseFormData(hw, { ...who, ...loc, requestType: 'notebook', dienstposten: 'SB 4.2', accHeadset: true })['accHeadset']).toBeUndefined();
  });

  it('Zertifikate: neu, sperren, verloren – mit Begründung', () => {
    const f = form('Zertifikat beantragen, sperren oder Verlust melden');
    expect(() => parseFormData(f, { ...who, certType: 'mail', action: 'lost', reason: 'Notebook gestohlen' })).not.toThrow();
    expect(() => parseFormData(f, { ...who, certType: 'ssl', action: 'new', reason: 'Neues Intranet' })).toThrow(); // Servername fehlt
    expect(() => parseFormData(f, { ...who, certType: 'ssl', action: 'revoke', fqdn: 'intranet.firma.de', reason: 'Server abgeschaltet' })).not.toThrow();
    expect(() => parseFormData(f, { ...who, certType: 'mail', action: 'new' })).toThrow(); // Begründung fehlt
  });

  it('Telefonie: Wunschnummer nur bei Auswahl', () => {
    const f = form('Telefonie beantragen');
    expect(() => parseFormData(f, { ...who, service: 'softphone', numberChoice: 'new' })).not.toThrow();
    expect(() => parseFormData(f, { ...who, service: 'hardphone', numberChoice: 'wish' })).toThrow();
    expect(parseFormData(f, { ...who, service: 'hardphone', numberChoice: 'wish', wishNumber: '+49 30 1234-100' })['wishNumber']).toBe('+49 30 1234-100');
  });
});
