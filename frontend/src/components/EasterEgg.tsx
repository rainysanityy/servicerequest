import { useEffect } from 'react';
import { useSnackbar } from './ui';

/**
 * Kleines Easteregg: Konami-Code (↑ ↑ ↓ ↓ ← → ← → B A) außerhalb von Eingabefeldern.
 * Das Logo dreht eine Runde, dazu ein IT-Spruch. Nichts wird gespeichert oder an den Server gesendet.
 */
const CODE = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
const SPRUECHE = [
  'Cheat aktiviert: +100 Geduld für den Service Desk.',
  'Haben Sie schon versucht, es aus- und wieder einzuschalten?',
  'Es ist nie DNS. Es war DNS.',
  'Funktioniert bei mir. – Ihr Server',
  'Fehler 418: Ich bin eine Teekanne.',
];

export function EasterEgg() {
  const snack = useSnackbar();
  useEffect(() => {
    let pos = 0;
    let n = 0;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) { pos = 0; return; }
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      pos = key === CODE[pos] ? pos + 1 : key === CODE[0] ? 1 : 0;
      if (pos < CODE.length) return;
      pos = 0;
      const root = document.documentElement;
      root.classList.add('egg-roll');
      window.setTimeout(() => root.classList.remove('egg-roll'), 1300);
      snack(`🎮 ${SPRUECHE[n++ % SPRUECHE.length]}`);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [snack]);
  return null;
}
