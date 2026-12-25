import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { vi } from 'vitest';
import { SnackbarProvider } from '../src/components/ui';

/** Antwort einer API-Route: Daten (200) oder { status, body } */
export type Reply = unknown | { status: number; body: unknown };
type Handler = (req: { method: string; url: URL; body: unknown }) => Reply;

/**
 * Ersetzt fetch durch eine Routentabelle ("GET /api/catalog" → Antwort).
 * Unbekannte Routen antworten mit 404, damit Nebenaufrufe (Prognose, Vorschläge) die Tests nicht stören.
 */
export function mockApi(given: Record<string, Reply | Handler>) {
  // eine Dienststelle = keine Auswahl im Antrag; Tests zu Dienststellen geben eigene an
  const routes: Record<string, Reply | Handler> = { 'GET /api/sites': { items: [{ id: 's1', name: 'Hauptstandort' }] }, ...given };
  const calls: { method: string; path: string; body: unknown }[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost');
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ method, path: url.pathname, body });
    const route = routes[`${method} ${url.pathname}`];
    if (route === undefined) return json(404, { message: 'nicht gefunden' });
    const reply = typeof route === 'function' ? (route as Handler)({ method, url, body }) : route;
    if (reply && typeof reply === 'object' && 'status' in reply && 'body' in reply) {
      return json((reply as { status: number }).status, (reply as { body: unknown }).body);
    }
    return json(200, reply);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock };
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/** Seite unter einer Route rendern; weitere Ziele zeigen nur ihren Pfad (für Navigation). */
export function renderRoute(path: string, pattern: string, element: ReactElement) {
  return render(
    <SnackbarProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path={pattern} element={element} />
          <Route path="*" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>
    </SnackbarProvider>,
  );
}

function LocationProbe() {
  return <p data-testid="location">{useLocation().pathname}</p>;
}
