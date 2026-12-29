import { useLayoutEffect, useRef } from 'react';
import { Leaving } from '../motion';
import { Icon } from './Icon';

/**
 * Erfolgsanimation in der Bildmitte für Momente, in denen etwas geschafft ist (Anfrage gestellt, Ticket gelöst, Termin gebucht).
 * Ausgelöst über snack(text, { title … }) aus components/ui; ohne Animationen erscheint dort die gewohnte Meldung mit `text`.
 * Sie hält niemanden auf: Klicks gehen hindurch, die erste Berührung blendet sie aus.
 */
export interface Win {
  title: string;
  sub?: string;
  /** sent: ein Flieger hebt erst ab; stars: die vergebenen Sterne erscheinen nacheinander */
  kind?: 'sent' | 'stars';
  stars?: number;
  /** Kleiner, kürzer und ohne Konfetti: für Handgriffe, die am Tag oft vorkommen */
  quick?: boolean;
}
export const winTime = (w: Win) => (w.quick ? 1700 : w.kind ? 3000 : 2500);

const COLORS = ['#4f46e5', '#0ea5e9', '#22c55e', '#f59e0b', '#ec4899', '#a855f7'];

export function Success({ win, onDone }: { win: Win; onDone: () => void }) {
  const bits = useRef<HTMLSpanElement>(null);
  const start = win.kind === 'sent' ? 680 : 260; // wie --d in motion.css
  useLayoutEffect(() => {
    // Konfetti: jedes Teil fliegt hinaus, wird langsamer, sinkt und verschwindet
    [...(bits.current?.children ?? [])].forEach((el, i, all) => {
      const angle = (i / all.length) * 2 * Math.PI + Math.random() * 0.4, far = 90 + Math.random() * 90;
      const x = Math.cos(angle) * far, y = Math.sin(angle) * far - 30, turn = (Math.random() - 0.5) * 900;
      (el as HTMLElement).style.background = COLORS[i % COLORS.length]!;
      el.animate([
        { transform: 'translate3d(0, 0, 0) scale(.2)', opacity: 0, easing: 'cubic-bezier(.1, .8, .3, 1)' },
        { opacity: 1, offset: 0.06 },
        { transform: `translate3d(${x}px, ${y}px, 0) rotate(${turn * 0.6}deg) scale(1)`, opacity: 1, offset: 0.42, easing: 'cubic-bezier(.5, 0, .8, .5)' },
        { transform: `translate3d(${x * 1.12}px, ${y + 110}px, 0) rotate(${turn}deg) scale(.7)`, opacity: 0 },
      ], { duration: 1250 + Math.random() * 450, delay: start + 200, fill: 'both' });
    });
  }, [start]);
  useLayoutEffect(() => {
    const t0 = performance.now();
    const early = () => { if (performance.now() - t0 > 350) onDone(); };
    document.addEventListener('pointerdown', early);
    document.addEventListener('keydown', early);
    const t = window.setTimeout(onDone, winTime(win));
    return () => { window.clearTimeout(t); document.removeEventListener('pointerdown', early); document.removeEventListener('keydown', early); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="success-host no-print">
      <Leaving className={`success${win.quick ? ' quick' : ''}${win.kind === 'sent' ? ' sent' : ''}`} to="scale(.88)">
        <span className="success-art" aria-hidden="true">
          {win.kind === 'sent' ? <span className="success-plane"><Icon name="send" size={40} /></span> : null}
          <span className="success-wave" />
          {win.quick ? null : <span ref={bits} className="success-bits">{Array.from({ length: 28 }, (_, i) => <i key={i} />)}</span>}
          <svg viewBox="0 0 96 96">
            <circle cx="48" cy="48" r="44" className="success-disc" />
            <circle cx="48" cy="48" r="44" className="success-ring" pathLength={1} transform="rotate(-90 48 48)" />
            <path d="M29 50 L43 63 L68 35" className="success-check" pathLength={1} />
          </svg>
        </span>
        <strong className="success-title">{win.title}</strong>
        {win.kind === 'stars' ? <span className="success-stars" role="img" aria-label={`${win.stars} von 5 Sternen`}>{[1, 2, 3, 4, 5].map((i) => <span key={i} className={i <= (win.stars ?? 0) ? 'on' : ''}>★</span>)}</span> : null}
        {win.sub ? <span className="success-sub">{win.sub}</span> : null}
      </Leaving>
    </div>
  );
}
