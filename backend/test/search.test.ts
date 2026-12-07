import { describe, expect, it } from 'vitest';
import { levenshtein, matchQuality, search, similarity, ticketNumber, tokens, urgency } from '../src/search.js';

const doc = (ref: string, title: string, keywords = '', body = '') => ({
  ref, fields: [{ text: title, weight: 3 }, { text: keywords, weight: 2.5 }, { text: body, weight: 1 }],
});
const DOCS = [
  doc('drucker', 'Drucker druckt nicht', 'toner papierstau scanner'),
  doc('netz', 'Kein Netzwerk oder Internet', 'offline lan wlan kabel'),
  doc('laufwerk', 'Laufwerk oder Ordner fehlt', 'netzlaufwerk zugriff verweigert'),
  doc('vpn', 'VPN verbindet nicht', 'homeoffice fernzugriff'),
  doc('pw', 'Passwort vergessen oder Konto gesperrt', 'kennwort login entsperren'),
  doc('ton', 'Kein Ton oder Headset funktioniert nicht', 'kopfhörer mikrofon'),
  doc('hw', 'Hardware beantragen', 'maus tastatur monitor headset dockingstation', 'Zubehör für Notebook'),
  doc('umzug', 'Umzug (Bürowechsel)', 'büro umziehen raumwechsel'),
  doc('sw', 'Software anfordern', 'programm installieren lizenz'),
];
const top = (q: string) => search(q, DOCS, 3).map((h) => h.ref);

describe('Normalisierung', () => {
  it('Umlaute, Füllwörter, Stamm, Synonyme', () => {
    expect(tokens('Mein Drucker im 2. OG druckt seit gestern nicht mehr')).toEqual(['drucker', 'drucker']);
    expect(tokens('Kennwort vergessen')).toEqual(['passwort', 'vergess']);
    expect(tokens('Kopfhörer')).toEqual(['headset']);
    expect(tokens('E-Mail geht nicht')).toEqual(['mail', 'kaputt']);
  });
  it('Tippfehler inkl. Buchstabendreher', () => {
    expect(levenshtein('drukcer', 'drucker')).toBe(1);
    expect(levenshtein('drucker', 'tastatur', 2)).toBe(3);
    expect(matchQuality('netzwerk', 'netzwerkdose')).toBeGreaterThan(0);
    expect(matchQuality('maus', 'haus')).toBe(0);              // zu kurz für Tippfehler
  });
});

describe('Suche', () => {
  it('findet passende Artikel und Anträge in Umgangssprache', () => {
    expect(top('Mein Drucker geht nicht')[0]).toBe('drucker');
    expect(top('drukcer druckt nix')[0]).toBe('drucker');
    expect(top('ich hab mein Kennwort vergessen')[0]).toBe('pw');
    expect(top('Ich brauche eine neue Maus')[0]).toBe('hw');
    expect(top('Ich ziehe nächste Woche in ein anderes Büro')[0]).toBe('umzug');
    expect(top('Visio installieren')[0]).toBe('sw');
    expect(top('Homeoffice geht nicht')[0]).toBe('vpn');
  });
  it('allgemeine Wörter allein reichen nicht', () => {
    expect(top('Mein Drucker geht nicht')).not.toContain('ton');
    expect(top('Hallo')).toEqual([]);
    expect(top('geht nicht')).toEqual([]);
  });
});

describe('Ähnlichkeit, Dringlichkeit, Ticketnummer', () => {
  it('ähnliche Tickets', () => {
    expect(similarity('Drucker im 2. OG druckt nicht', 'Drucker 2.OG kein Ausdruck möglich')).toBeGreaterThan(0.5);
    expect(similarity('Drucker druckt nicht', 'Neue Maus benötigt')).toBe(0);
    expect(similarity('', 'x')).toBe(0);
  });
  it('Dringlichkeit und Massenstörung', () => {
    expect(urgency('Dringend! Bei allen Kollegen auch')).toEqual({ urgent: true, many: true });
    expect(urgency('Brauche eine Maus')).toEqual({ urgent: false, many: false });
  });
  it('Ticketnummern', () => {
    expect(ticketNumber('was ist mit sr 1234?')).toBe('SR-001234');
    expect(ticketNumber('Status SR-000042')).toBe('SR-000042');
    expect(ticketNumber('Raum 1234')).toBeNull();
  });
});
