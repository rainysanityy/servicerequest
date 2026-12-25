import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { StockAlert, type SiteStock } from '../src/components/WerkbankStock';

const article = (name: string, in_stock: number) => ({ id: name, category: '', manufacturer: '', name, serialized: false, min_quantity: 3, in_stock, low: in_stock < 3, empty: in_stock === 0 });
const site = (name: string, over: Partial<SiteStock> = {}): SiteStock => ({ id: name, name, articles: [], ...over });
const text = (...sites: SiteStock[]) => { render(<StockAlert state={{ enabled: true, sites }} />); return screen.queryByRole('status')?.textContent; };

it('Lagerhinweis nennt die Dienststelle, sobald es mehrere gibt', () => {
  expect(text(site('Haupt', { articles: [article('Dock', 0)] }), site('Neben', { articles: [article('Maus', 1), article('Kabel', 9)] })))
    .toBe('Haupt: Nicht mehr auf Lager: Dock. Neben: Fast leer: Maus (1/3).');
});
it('eine Dienststelle: ohne Namen', () => { expect(text(site('Neben', { articles: [article('Maus', 1)] }))).toBe('Fast leer: Maus (1/3).'); });
it('Ausfall der Werkbank steht nur einmal da', () => { expect(text(site('Haupt', { error: 'Weg.' }), site('Neben', { error: 'Weg.' }))).toBe('Weg.'); });
it('nichts knapp: kein Hinweis', () => { expect(text(site('Haupt', { articles: [article('Dock', 5)] }))).toBeUndefined(); });
