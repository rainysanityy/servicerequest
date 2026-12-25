import { describe, expect, it } from 'vitest';
import { freeFrom, sniff } from '../src/fleetRules.js';

describe('freeFrom', () => {
  it('sofort frei, auch wenn etwas genau davor endet oder danach beginnt', () => {
    expect(freeFrom([], 10, 20)).toBe(10);
    expect(freeFrom([{ from: 0, to: 10 }, { from: 20, to: 30 }], 10, 20)).toBe(10);
  });
  it('sucht die erste Lücke, in die die ganze Dauer passt', () => {
    expect(freeFrom([{ from: 26, to: 40 }, { from: 5, to: 15 }], 10, 20)).toBe(15);
    expect(freeFrom([{ from: 24, to: 40 }, { from: 5, to: 15 }], 10, 20)).toBe(40);
  });
  it('überlappende Belegungen und Sperre ohne Ende', () => {
    expect(freeFrom([{ from: 0, to: 50 }, { from: 5, to: 12 }], 10, 20)).toBe(50);
    expect(freeFrom([{ from: 0, to: Infinity }], 10, 20)).toBeNull();
    expect(freeFrom([{ from: 100, to: Infinity }], 10, 20)).toBe(10);
  });
});

describe('sniff', () => {
  const b64 = (s: string) => Buffer.from(s.padEnd(24, ' '), 'latin1').toString('base64');
  it('erkennt den Typ am Inhalt', () => {
    expect(sniff(b64('%PDF-1.7'))).toBe('application/pdf');
    expect(sniff(b64('\xff\xd8\xff\xe0'))).toBe('image/jpeg');
    expect(sniff(b64('\x89PNG\r\n\x1a\n'))).toBe('image/png');
    expect(sniff(b64('RIFFxxxxWEBP'))).toBe('image/webp');
    expect(sniff(b64('<html><script>'))).toBeNull();
    expect(sniff(b64('MZ'))).toBeNull();
  });
});
