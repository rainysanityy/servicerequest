import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import applePalette from './apple-palette.json';
import prismPalette from './prism-palette.json';

export type ThemeMode = 'system' | 'light' | 'dark';
/** Zwei Designs: Standard (intern „prism“, prism.css) und Apple (apple.css, liegt als zweite Schicht über prism.css). Unbekannte
 *  gespeicherte Einträge, etwa die früheren Stile „Material 3“, „Nothing“ und „Omarchy“, gelten als Standard. */
export type Look = 'prism' | 'apple';
const PREFS_VERSION = 5;

interface PaletteColors {
  label: string;
  bg: string; lowest: string; low: string; container: string; high: string; highest: string;
  fg: string; fgVariant: string; outline: string; outlineVariant: string; onPrimary: string;
  primary: string; secondary: string; tertiary: string; error: string; success: string; warning: string;
  /** Grund, auf dem getönte Flächen (Chips, Hinweise) liegen; ohne Angabe bg */ tint?: string;
}

interface ThemeState {
  mode: ThemeMode;
  resolved: 'light' | 'dark';
  setMode: (m: ThemeMode) => void;
  /** angezeigtes Design */
  look: Look;
  setLook: (l: Look) => void;
  /** Darf die Person das Design wählen (Admin → Bereiche je Rolle)? Ohne Freigabe gilt Standard, die Wahl bleibt gemerkt. */
  setLookAllowed: (allowed: boolean) => void;
}

const ThemeCtx = createContext<ThemeState | null>(null);
const STORAGE_KEY = 'srp.theme.v1';

interface Prefs { mode: ThemeMode; /** zuletzt angezeigt, damit beim Laden nichts umspringt */ look: Look; /** eigene Wahl */ wanted: Look }
const asLook = (v: unknown): Look => (v === 'apple' ? 'apple' : 'prism');

function readPrefs(): Partial<Prefs> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const p = JSON.parse(raw) as Record<string, unknown>;
    return {
      mode: p['mode'] === 'light' || p['mode'] === 'dark' || p['mode'] === 'system' ? p['mode'] : undefined,
      look: asLook(p['look']), wanted: asLook(p['wanted'] ?? p['look']),
    };
  } catch {
    return {};
  }
}

function writePrefs(prefs: Prefs) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...prefs, v: PREFS_VERSION }));
  } catch {
    /* Speicher nicht verfügbar – Einstellungen gelten nur für die Sitzung */
  }
}

function mix(a: string, b: string, weightA: number): string {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return '#' + pa.map((v, i) => Math.round(v * weightA + pb[i]! * (1 - weightA)).toString(16).padStart(2, '0')).join('');
}

/** Stil „Prism“ (prism.css, Standard): ruhige Graustufen mit Indigo-Akzent, hell und dunkel. */
const PRISM = prismPalette as { dark: PaletteColors; light: PaletteColors };

/** Design Apple (apple.css): Systemfarben, helle Karten auf leichtem Farbverlauf. */
const APPLE = applePalette as { dark: PaletteColors; light: PaletteColors };

/** Setzt die Palette des Designs auf die Farb-Tokens (--md-sys-color-*). */
function applyColors(p: PaletteColors, dark: boolean) {
  const root = document.documentElement;
  const role = (name: string, color: string, prefix = 'sys') => {
    root.style.setProperty(`--md-${prefix}-color-${name}`, color);
    root.style.setProperty(`--md-${prefix}-color-on-${name}`, name === 'primary' ? p.onPrimary : dark ? p.bg : '#ffffff');
    root.style.setProperty(`--md-${prefix}-color-${name}-container`, mix(color, p.tint ?? p.bg, dark ? 0.24 : p.tint ? 0.13 : 0.18));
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
  const [wanted, setLook] = useState<Look>(initial.wanted ?? 'prism');
  // Bis die Freigabe bekannt ist, gilt das zuletzt angezeigte Design
  const [allowed, setLookAllowed] = useState(initial.look === 'apple');
  const look: Look = allowed ? wanted : 'prism';
  const [systemDark, setSystemDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const resolved: 'light' | 'dark' = mode === 'system' ? (systemDark ? 'dark' : 'light') : mode;

  // vor dem ersten Zeichnen setzen – kein Aufblitzen der Grundfarben aus tokens.css
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset['theme'] = resolved;
    root.dataset['look'] = 'prism';
    if (look === 'apple') root.dataset['design'] = 'apple'; else delete root.dataset['design'];
    applyColors((look === 'apple' ? APPLE : PRISM)[resolved], resolved === 'dark');
    const meta = document.querySelector('meta[name="theme-color"]') ?? document.head.appendChild(document.createElement('meta'));
    meta.setAttribute('name', 'theme-color');
    meta.setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue('--md-sys-color-surface').trim());
    writePrefs({ mode, look, wanted });
  }, [resolved, mode, look, wanted]);

  const setMode = useCallback((m: ThemeMode) => setModeState(m), []);

  const value = useMemo(() => ({ mode, resolved, setMode, look, setLook, setLookAllowed }), [mode, resolved, setMode, look]);
  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>;
}

export function useTheme(): ThemeState {
  const ctx = useContext(ThemeCtx);
  if (!ctx) throw new Error('ThemeProvider fehlt');
  return ctx;
}
