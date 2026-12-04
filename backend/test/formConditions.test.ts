import { describe, expect, it } from 'vitest';
import { FormSchema, parseFormData } from '../src/formSchema.js';

const hw = {
  fields: [
    { name: 'nb', type: 'checkbox', label: 'Notebook' },
    { name: 'tab', type: 'checkbox', label: 'Tablet' },
    { name: 'mdm', type: 'text', label: 'MDM-Gruppe', required: true, when: { anyOf: [{ field: 'nb', equals: true }, { field: 'tab', equals: true }] } },
    { name: 'both', type: 'text', label: 'Beides', when: { allOf: [{ field: 'nb', equals: true }, { field: 'tab', equals: true }] } },
    { name: 'why', type: 'textarea', label: 'Begründung', requiredIfAny: ['nb', 'tab'] },
    { name: 'pn', type: 'text', label: 'Personalnummer', prefill: 'personnelNo' },
  ],
};

describe('Bedingte Felder (when anyOf/allOf, requiredIfAny)', () => {
  it('nichts angehakt: keine Pflichtfelder, Werte inaktiver Felder verworfen', () => {
    expect(parseFormData(hw, { nb: false, tab: false, mdm: 'x', both: 'y' })).toEqual({ nb: false, tab: false });
  });
  it('anyOf: ein Häkchen aktiviert das Pflichtfeld', () => {
    expect(() => parseFormData(hw, { nb: false, tab: true, why: 'Neu' })).toThrow(/MDM-Gruppe ist ein Pflichtfeld/);
  });
  it('requiredIfAny: Begründung Pflicht, sobald etwas angehakt ist', () => {
    expect(() => parseFormData(hw, { nb: true, tab: false, mdm: 'G1' })).toThrow(/Begründung ist ein Pflichtfeld/);
  });
  it('allOf: nur aktiv, wenn alle Bedingungen erfüllt sind', () => {
    expect(parseFormData(hw, { nb: true, tab: false, mdm: 'G1', why: 'x', both: 'y' })).not.toHaveProperty('both');
    expect(parseFormData(hw, { nb: true, tab: true, mdm: 'G1', why: 'x', both: 'y' })).toHaveProperty('both', 'y');
  });
  it('unbekannte Bezugsfelder werden abgelehnt', () => {
    expect(() => FormSchema.parse({ fields: [{ name: 'a', type: 'text', label: 'A', when: { anyOf: [{ field: 'zz', equals: true }] } }] })).toThrow();
    expect(() => FormSchema.parse({ fields: [{ name: 'a', type: 'text', label: 'A', requiredIfAny: ['zz'] }] })).toThrow();
  });
});
