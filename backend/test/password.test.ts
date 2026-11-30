import { describe, expect, it } from 'vitest';
import { temporaryPassword } from '../src/keycloakAdmin.js';

describe('temporaryPassword', () => {
  it('erfüllt die Realm-Passwortrichtlinie und ist zufällig', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const p = temporaryPassword();
      expect(p).toHaveLength(16);
      expect(p).toMatch(/[A-Z]/);
      expect(p).toMatch(/[a-z]/);
      expect(p).toMatch(/[0-9]/);
      expect(p).toMatch(/[!#%+\-=?@]/);
      expect(p).not.toMatch(/[0O1lI]/);
      seen.add(p);
    }
    expect(seen.size).toBe(200);
  });
});
