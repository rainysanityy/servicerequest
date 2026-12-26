import { describe, expect, it } from 'vitest';
import { isPlainPath } from '../src/plainPath.js';

describe('Schreibweise der Anfragepfade', () => {
  it.each([
    ['/api/links', '/api/links', true], ['/api/links', '/api/links?q=a%2Fb', true], ['/api/tickets/:id/comments', '/api/tickets/a%20b/comments', true],
    ['/api/links', '/api/link%73', false], ['/api/tickets/:id/comments', '/api/tickets/1/%63omments', false],
  ])('%s für %s: %s', (route, url, ok) => { expect(isPlainPath(route, url)).toBe(ok); });
});
