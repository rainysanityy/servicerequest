import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  argbFromHex, hexFromArgb, Hct, MaterialDynamicColors, SchemeExpressive, SchemeTonalSpot, SchemeVibrant,
  type DynamicColor, type DynamicScheme,
} from '@material/material-color-utilities';
import palettes from './omarchy-palettes.json';
import nothingPalette from './nothing-palette.json';
import prismPalette from './prism-palette.json';

export type ThemeMode = 'system' | 'light' | 'dark';
export type SchemeVariant = 'vibrant' | 'expressive' | 'tonal';
/** Gesamtstil: Prism (Standard, prism.css), Material 3, Omarchy (Tiling-/Terminal-Look) oder Nothing. */
export type Look = 'prism' | 'material' | 'omarchy' | 'nothing';
const LOOKS: Look[] = ['prism', 'material', 'omarchy', 'nothing'];
/** Stand der gespeicherten Einstellungen; ab 2 ist Prism Standard (ältere Einträge mit „material“ wechseln einmalig). */
const PREFS_VERSION = 2;

interface OmarchyColors {
  label: string;
  bg: string; lowest: string; low: string; container: string; high: string; highest: string;
  fg: string; fgVariant: string; outline: string; outlineVariant: string; onPrimary: string;
  primary: string; secondary: string; tertiary: string; error: string; success: string; warning: string;
}
interface OmarchyPalette { id: string; dark: OmarchyColors; light: OmarchyColors }

/**
 * Paletten nach den Omarchy-Themes, je dunkel und hell (Farbwerte der Original-Themes, helle Akzente wo
 * nötig für Kontrast nachgedunkelt). Dieselbe Datei erzeugt das Stylesheet der Anmeldeseite
 * (scripts/gen-login-omarchy-css.py).
 */
export const OMARCHY_PALETTES: OmarchyPalette[] = palettes as OmarchyPalette[];

export const SEEDS = [
  { id: 'violet', label: 'Violett', hex: '#6750A4' },
  { id: 'ocean', label: 'Ozean', hex: '#0061A4' },
  { id: 'forest', label: 'Wald', hex: '#386A20' },
  { id: 'coral', label: 'Koralle', hex: '#C2410C' },
  { id: 'magenta', label: 'Magenta', hex: '#9C27B0' },
] as const;

interface ThemeState {
  mode: ThemeMode;
  resolved: 'light' | 'dark';
  seed: string;
  variant: SchemeVariant;
  setMode: (m: ThemeMode) => void;
  setSeed: (hex: string) => void;
  setVariant: (v: SchemeVariant) => void;
  look: Look;
  palette: string;
  setLook: (l: Look) => void;
  setPalette: (id: string) => void;
}

const ThemeCtx = createContext<ThemeState | null>(null);
const STORAGE_KEY = 'srp.theme.v1';

function readPrefs(): Partial<Pick<ThemeState, 'mode' | 'seed' | 'variant' | 'look' | 'palette'>> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const p = JSON.parse(raw) as Record<string, unknown>;
    return {
      mode: p['mode'] === 'light' || p['mode'] === 'dark' || p['mode'] === 'system' ? p['mode'] : undefined,
      seed: typeof p['seed'] === 'string' && /^#[0-9a-fA-F]{6}$/.test(p['seed']) ? p['seed'] : undefined,
      variant: p['variant'] === 'vibrant' || p['variant'] === 'expressive' || p['variant'] === 'tonal' ? p['variant'] : undefined,
      // Vor Version 2 war Material 3 der Standard und wurde immer mitgespeichert – diese Einträge bekommen
      // einmalig den neuen Standard Prism; danach bleibt jede Wahl (auch Material 3) erhalten.
      look: LOOKS.includes(p['look'] as Look) && !(p['look'] === 'material' && p['v'] !== PREFS_VERSION) ? (p['look'] as Look) : undefined,
      palette: typeof p['palette'] === 'string' && OMARCHY_PALETTES.some((x) => x.id === p['palette']) ? p['palette'] : undefined,
    };
  } catch {
    return {};
  }
}

function writePrefs(p: { mode: ThemeMode; seed: string; variant: SchemeVariant; look: Look; palette: string }) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...p, v: PREFS_VERSION }));
  } catch {
    /* Speicher nicht verfügbar – Einstellungen gelten nur für die Sitzung */
  }
}

const TOKENS: [string, DynamicColor][] = [
  ['primary', MaterialDynamicColors.primary],
  ['on-primary', MaterialDynamicColors.onPrimary],
  ['primary-container', MaterialDynamicColors.primaryContainer],
  ['on-primary-container', MaterialDynamicColors.onPrimaryContainer],
  ['secondary', MaterialDynamicColors.secondary],
  ['on-secondary', MaterialDynamicColors.onSecondary],
  ['secondary-container', MaterialDynamicColors.secondaryContainer],
  ['on-secondary-container', MaterialDynamicColors.onSecondaryContainer],
  ['tertiary', MaterialDynamicColors.tertiary],
  ['on-tertiary', MaterialDynamicColors.onTertiary],
  ['tertiary-container', MaterialDynamicColors.tertiaryContainer],
  ['on-tertiary-container', MaterialDynamicColors.onTertiaryContainer],
  ['error', MaterialDynamicColors.error],
  ['on-error', MaterialDynamicColors.onError],
  ['error-container', MaterialDynamicColors.errorContainer],
  ['on-error-container', MaterialDynamicColors.onErrorContainer],
  ['surface', MaterialDynamicColors.surface],
  ['on-surface', MaterialDynamicColors.onSurface],
  ['surface-variant', MaterialDynamicColors.surfaceVariant],
  ['on-surface-variant', MaterialDynamicColors.onSurfaceVariant],
  ['surface-container-lowest', MaterialDynamicColors.surfaceContainerLowest],
  ['surface-container-low', MaterialDynamicColors.surfaceContainerLow],
  ['surface-container', MaterialDynamicColors.surfaceContainer],
  ['surface-container-high', MaterialDynamicColors.surfaceContainerHigh],
  ['surface-container-highest', MaterialDynamicColors.surfaceContainerHighest],
  ['outline', MaterialDynamicColors.outline],
  ['outline-variant', MaterialDynamicColors.outlineVariant],
  ['inverse-surface', MaterialDynamicColors.inverseSurface],
  ['inverse-on-surface', MaterialDynamicColors.inverseOnSurface],
  ['inverse-primary', MaterialDynamicColors.inversePrimary],
];

function buildScheme(seed: string, dark: boolean, variant: SchemeVariant): DynamicScheme {
  const hct = Hct.fromInt(argbFromHex(seed));
  // Kontrast 0.0 = Standard; WCAG-AA wird durch die M3-Tonalitätsabstände erreicht
  if (variant === 'expressive') return new SchemeExpressive(hct, dark, 0.0);
  if (variant === 'tonal') return new SchemeTonalSpot(hct, dark, 0.0);
  return new SchemeVibrant(hct, dark, 0.0);
}

/** Setzt die Farbtokens per CSSOM (CSP-konform, keine Inline-Styles im Markup). */
function applyScheme(seed: string, dark: boolean, variant: SchemeVariant) {
  const root = document.documentElement;
  try {
    const scheme = buildScheme(seed, dark, variant);
    for (const [name, color] of TOKENS) {
      root.style.setProperty(`--md-sys-color-${name}`, hexFromArgb(color.getArgb(scheme)));
    }
  } catch {
    // Fallback: statische Tokens aus tokens.css
    for (const [name] of TOKENS) root.style.removeProperty(`--md-sys-color-${name}`);
  }
}

const EXT_TOKENS = ['success', 'on-success', 'success-container', 'on-success-container',
  'warning', 'on-warning', 'warning-container', 'on-warning-container'];

function mix(a: string, b: string, weightA: number): string {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return '#' + pa.map((v, i) => Math.round(v * weightA + pb[i]! * (1 - weightA)).toString(16).padStart(2, '0')).join('');
}

/** Setzt die Omarchy-Palette auf dieselben Tokens, die sonst das Material-Schema liefert. */
/** Stil „Nothing“ (nothing.css): feste Schwarz-Weiß-Palette mit rotem Akzent (tertiary), hell und dunkel. */
const NOTHING = nothingPalette as { dark: OmarchyColors; light: OmarchyColors };
/** Stil „Prism“ (prism.css, Standard): ruhige Graustufen mit Indigo-Akzent, hell und dunkel. */
const PRISM = prismPalette as { dark: OmarchyColors; light: OmarchyColors };

function applyOmarchy(id: string, dark: boolean) {
  const pal = OMARCHY_PALETTES.find((x) => x.id === id) ?? OMARCHY_PALETTES[0]!;
  applyColors(dark ? pal.dark : pal.light, dark);
}

/** Setzt eine feste Palette (Omarchy-Thema oder Nothing) auf die Material-Tokens. */
function applyColors(p: OmarchyColors, dark: boolean) {
  const root = document.documentElement;
  const role = (name: string, color: string, prefix = 'sys') => {
    root.style.setProperty(`--md-${prefix}-color-${name}`, color);
    root.style.setProperty(`--md-${prefix}-color-on-${name}`, name === 'primary' ? p.onPrimary : dark ? p.bg : '#ffffff');
    root.style.setProperty(`--md-${prefix}-color-${name}-container`, mix(color, p.bg, dark ? 0.24 : 0.18));
    root.style.setProperty(`--md-${prefix}-color-on-${name}-container`, dark ? mix(color, '#ffffff', 0.6) : mix(color, '#000000', 0.6));
  };
  role('primary', p.primary);
  role('secondary', p.secondary);
  role('tertiary', p.tertiary);
  role('error', p.error);
  role('success', p.success, 'ext');
  role('warning', p.warning, 'ext');
  const set = (name: string, v: string) => root.style.setProperty(`--md-sys-color-${name}`, v);
  set('surface', p.bg);
  set('on-surface', p.fg);
  set('surface-variant', p.high);
  set('on-surface-variant', p.fgVariant);
  set('surface-container-lowest', p.lowest);
  set('surface-container-low', p.low);
  set('surface-container', p.container);
  set('surface-container-high', p.high);
  set('surface-container-highest', p.highest);
  set('outline', p.outline);
  set('outline-variant', p.outlineVariant);
  set('inverse-surface', p.fg);
  set('inverse-on-surface', p.bg);
  set('inverse-primary', mix(p.primary, p.bg, 0.55));
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const initial = useMemo(readPrefs, []);
  const [mode, setModeState] = useState<ThemeMode>(initial.mode ?? 'system');
  const [seed, setSeedState] = useState<string>(initial.seed ?? SEEDS[0].hex);
  const [variant, setVariantState] = useState<SchemeVariant>(initial.variant ?? 'vibrant');
  const [look, setLookState] = useState<Look>(initial.look ?? 'prism');
  const [palette, setPaletteState] = useState<string>(initial.palette ?? OMARCHY_PALETTES[0]!.id);
  const [systemDark, setSystemDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Hell/Dunkel/System gilt für beide Stile (Omarchy: helle bzw. dunkle Variante des Themes)
  const resolved: 'light' | 'dark' = mode === 'system' ? (systemDark ? 'dark' : 'light') : mode;

  useEffect(() => {
    const root = document.documentElement;
    root.dataset['theme'] = resolved;
    root.dataset['look'] = look;
    if (look === 'prism') {
      applyColors(resolved === 'dark' ? PRISM.dark : PRISM.light, resolved === 'dark');
    } else if (look === 'nothing') {
      applyColors(resolved === 'dark' ? NOTHING.dark : NOTHING.light, resolved === 'dark');
    } else if (look === 'omarchy') {
      applyOmarchy(palette, resolved === 'dark');
    } else {
      for (const name of EXT_TOKENS) root.style.removeProperty(`--md-ext-color-${name}`);
      applyScheme(seed, resolved === 'dark', variant);
    }
    const meta = document.querySelector('meta[name="theme-color"]') ?? document.head.appendChild(document.createElement('meta'));
    meta.setAttribute('name', 'theme-color');
    meta.setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue('--md-sys-color-surface').trim());
    writePrefs({ mode, seed, variant, look, palette });
  }, [resolved, seed, variant, mode, look, palette]);

  const setMode = useCallback((m: ThemeMode) => setModeState(m), []);
  const setSeed = useCallback((h: string) => setSeedState(h), []);
  const setVariant = useCallback((v: SchemeVariant) => setVariantState(v), []);
  const setLook = useCallback((l: Look) => setLookState(l), []);
  const setPalette = useCallback((id: string) => setPaletteState(id), []);

  const value = useMemo(
    () => ({ mode, resolved, seed, variant, setMode, setSeed, setVariant, look, palette, setLook, setPalette }),
    [mode, resolved, seed, variant, setMode, setSeed, setVariant, look, palette, setLook, setPalette],
  );
  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>;
}

export function useTheme(): ThemeState {
  const ctx = useContext(ThemeCtx);
  if (!ctx) throw new Error('ThemeProvider fehlt');
  return ctx;
}
