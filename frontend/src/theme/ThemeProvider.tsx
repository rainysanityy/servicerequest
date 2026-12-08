import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  argbFromHex, hexFromArgb, Hct, MaterialDynamicColors, SchemeExpressive, SchemeTonalSpot, SchemeVibrant,
  type DynamicColor, type DynamicScheme,
} from '@material/material-color-utilities';

export type ThemeMode = 'system' | 'light' | 'dark';
export type SchemeVariant = 'vibrant' | 'expressive' | 'tonal';
/** Gesamtstil: Material 3 (Standard) oder Omarchy (Tiling-/Terminal-Look, siehe omarchy.css). */
export type Look = 'material' | 'omarchy';

interface OmarchyPalette {
  id: string; label: string;
  bg: string; lowest: string; low: string; container: string; high: string; highest: string;
  fg: string; fgVariant: string; outline: string; outlineVariant: string;
  primary: string; secondary: string; tertiary: string; error: string; success: string; warning: string;
}

/** Dunkle Paletten nach den Omarchy-Themes (Farbwerte der jeweiligen Original-Themes). */
export const OMARCHY_PALETTES: OmarchyPalette[] = [
  { id: 'tokyo', label: 'Tokyo Night', bg: '#1a1b26', lowest: '#16161e', low: '#1f2335', container: '#24283b', high: '#292e42', highest: '#343a55',
    fg: '#c0caf5', fgVariant: '#a9b1d6', outline: '#8189b5', outlineVariant: '#3b4261',
    primary: '#7aa2f7', secondary: '#bb9af7', tertiary: '#7dcfff', error: '#f7768e', success: '#9ece6a', warning: '#e0af68' },
  { id: 'catppuccin', label: 'Catppuccin', bg: '#1e1e2e', lowest: '#11111b', low: '#181825', container: '#26263a', high: '#313244', highest: '#45475a',
    fg: '#cdd6f4', fgVariant: '#bac2de', outline: '#9399b2', outlineVariant: '#45475a',
    primary: '#cba6f7', secondary: '#89b4fa', tertiary: '#94e2d5', error: '#f38ba8', success: '#a6e3a1', warning: '#f9e2af' },
  { id: 'gruvbox', label: 'Gruvbox', bg: '#282828', lowest: '#1d2021', low: '#32302f', container: '#3c3836', high: '#504945', highest: '#665c54',
    fg: '#ebdbb2', fgVariant: '#d5c4a1', outline: '#a89984', outlineVariant: '#504945',
    primary: '#fabd2f', secondary: '#83a598', tertiary: '#8ec07c', error: '#fb4934', success: '#b8bb26', warning: '#fe8019' },
  { id: 'nord', label: 'Nord', bg: '#2e3440', lowest: '#242933', low: '#353b49', container: '#3b4252', high: '#434c5e', highest: '#4c566a',
    fg: '#eceff4', fgVariant: '#d8dee9', outline: '#9aa3b5', outlineVariant: '#4c566a',
    primary: '#88c0d0', secondary: '#b48ead', tertiary: '#8fbcbb', error: '#bf616a', success: '#a3be8c', warning: '#ebcb8b' },
  { id: 'everforest', label: 'Everforest', bg: '#2d353b', lowest: '#232a2e', low: '#343f44', container: '#3a464c', high: '#3d484d', highest: '#475258',
    fg: '#d3c6aa', fgVariant: '#c5bca4', outline: '#9da9a0', outlineVariant: '#475258',
    primary: '#a7c080', secondary: '#7fbbb3', tertiary: '#83c092', error: '#e67e80', success: '#a7c080', warning: '#dbbc7f' },
  { id: 'rosepine', label: 'Rosé Pine', bg: '#191724', lowest: '#121019', low: '#1f1d2e', container: '#26233a', high: '#2a2740', highest: '#393552',
    fg: '#e0def4', fgVariant: '#c8c5de', outline: '#908caa', outlineVariant: '#403d52',
    primary: '#ebbcba', secondary: '#c4a7e7', tertiary: '#9ccfd8', error: '#eb6f92', success: '#9ccfd8', warning: '#f6c177' },
];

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
      look: p['look'] === 'omarchy' || p['look'] === 'material' ? p['look'] : undefined,
      palette: typeof p['palette'] === 'string' && OMARCHY_PALETTES.some((x) => x.id === p['palette']) ? p['palette'] : undefined,
    };
  } catch {
    return {};
  }
}

function writePrefs(p: { mode: ThemeMode; seed: string; variant: SchemeVariant; look: Look; palette: string }) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(p));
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
function applyOmarchy(id: string) {
  const p = OMARCHY_PALETTES.find((x) => x.id === id) ?? OMARCHY_PALETTES[0]!;
  const root = document.documentElement;
  const role = (name: string, color: string, prefix = 'sys') => {
    root.style.setProperty(`--md-${prefix}-color-${name}`, color);
    root.style.setProperty(`--md-${prefix}-color-on-${name}`, p.bg);
    root.style.setProperty(`--md-${prefix}-color-${name}-container`, mix(color, p.bg, 0.24));
    root.style.setProperty(`--md-${prefix}-color-on-${name}-container`, mix(color, '#ffffff', 0.6));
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
  const [look, setLookState] = useState<Look>(initial.look ?? 'material');
  const [palette, setPaletteState] = useState<string>(initial.palette ?? OMARCHY_PALETTES[0]!.id);
  const [systemDark, setSystemDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Omarchy-Paletten sind dunkel; der Farbmodus gilt nur für den Material-Stil
  const resolved: 'light' | 'dark' = look === 'omarchy' ? 'dark' : mode === 'system' ? (systemDark ? 'dark' : 'light') : mode;

  useEffect(() => {
    const root = document.documentElement;
    root.dataset['theme'] = resolved;
    root.dataset['look'] = look;
    if (look === 'omarchy') {
      applyOmarchy(palette);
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
