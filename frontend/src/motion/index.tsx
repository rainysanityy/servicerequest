import { Component, createRef, useLayoutEffect, useRef, type HTMLAttributes, type ReactNode } from 'react';
import { flyIcon, leave, snapshotPage, spring, still, turnPage, type Move } from './motion';

/* ---------------------------------------------------------------- Seitenwechsel */
const segs = (p: string) => p.split('/').filter(Boolean);
/** Tiefer in einen Bereich hinein, zurück oder seitwärts zwischen zwei Punkten der Navigation? */
export function moveBetween(from: string, to: string, nav: string[], back: boolean): Move {
  const top = (p: string) => (p.startsWith('/anfrage/') ? '/katalog' : p.startsWith('/support/') ? '/support' : `/${segs(p)[0] ?? ''}`);
  const deep = (p: string) => p.startsWith('/anfrage/') || (segs(p).length > 1 && !['admin', 'fahrzeuge', 'raeume', 'termine'].includes(segs(p)[0]!));
  if (deep(from) !== deep(to)) return { kind: deep(to) ? 'in' : 'back', dir: 1 };
  if (deep(to)) return { kind: back ? 'back' : 'in', dir: 1 };
  const a = nav.indexOf(top(from)), b = nav.indexOf(top(to));
  return { kind: 'side', dir: (a >= 0 && b >= 0 && a !== b ? b < a : back) ? -1 : 1 };
}

/** Umhüllt den Seiteninhalt ohne eigenes Element: Klassenkomponente, weil nur sie das alte Bild vor der Änderung sieht. */
const isForm = (path: string) => path.startsWith('/anfrage/');
export class PageMotion extends Component<{ path: string; back: boolean; nav: string[]; children: ReactNode }> {
  private same(prev: string) { return segs(prev)[0] !== undefined && segs(prev)[0] === segs(this.props.path)[0]; }
  override getSnapshotBeforeUpdate(prev: { path: string }) { return prev.path !== this.props.path ? { old: snapshotPage(this.same(prev.path), isForm(this.props.path)) } : null; }
  override componentDidUpdate(prev: { path: string }, _s: unknown, snap: { old: HTMLElement | null } | null) {
    if (snap) turnPage(snap.old, moveBetween(prev.path, this.props.path, this.props.nav, this.props.back), this.same(prev.path), isForm(this.props.path));
  }
  override render() { return this.props.children; }
}

/* ---------------------------------------------------------------- Ausblenden beim Entfernen */
/** <div>, das beim Entfernen ausblendet (Menüs, Assistent, Meldungen). `to`: Ziel der Bewegung als transform. */
export function Leaving({ to, as: Tag = 'div', ...rest }: { to: string; as?: 'div' | 'section' } & HTMLAttributes<HTMLElement>) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = ref.current, since = performance.now();
    return () => { if (el?.isConnected && performance.now() - since > 60) leave(el, to); };
  }, [to]);
  return <Tag ref={ref as never} {...rest} />;
}

/* ---------------------------------------------------------------- Umsortieren und Filtern */
interface FlipProps {
  items: string; children: ReactNode; className?: string; as?: 'div' | 'ul';
  /** Liste blendet aus, wenn sie ganz wegfällt (z. B. kein Treffer) */
  exit?: boolean;
}
const place = () => location.pathname + location.hash.split('?')[0];
/** Kinder (Selektor `items`) gleiten an ihren neuen Platz, wenn sich Reihenfolge oder Auswahl ändert; entfernte blenden aus. */
export class Flip extends Component<FlipProps> {
  private ref = createRef<HTMLElement>();
  private at = place();
  private all() { return [...(this.ref.current?.querySelectorAll<HTMLElement>(this.props.items) ?? [])]; }
  private box() { return this.ref.current!.getBoundingClientRect(); }
  override componentWillUnmount() { if (this.props.exit && this.ref.current && this.at === place()) leave(this.ref.current, 'none', { z: 1, duration: 130 }); }
  override getSnapshotBeforeUpdate() { return still() || !this.ref.current ? null : { box: this.box(), rects: new Map(this.all().map((el) => [el, el.getBoundingClientRect()])), parents: new Map(this.all().map((el) => [el, el.parentElement])) }; }
  override componentDidUpdate(_p: unknown, _s: unknown, snap: { box: DOMRect; rects: Map<HTMLElement, DOMRect>; parents: Map<HTMLElement, Element | null> } | null) {
    const moved = this.at !== place(); // Seitenwechsel: den bewegt PageMotion
    this.at = place();
    if (!snap || moved) return;
    const old = snap.rects;
    const kept: [HTMLElement, DOMRect][] = [];
    for (const [el, rect] of old) {
      if (!el.isConnected) leave(el, 'scale(.96)', { rect, z: 5, duration: 140, parent: snap.parents.get(el)?.isConnected ? snap.parents.get(el) : this.ref.current });
      else if (rect.bottom > -400 && rect.top < innerHeight + 400) kept.push([el, rect]);
    }
    // Laufende Bewegungen beenden, sonst wird die Zwischenlage gemessen; erst alles messen, dann bewegen
    for (const [el] of kept) for (const a of el.getAnimations()) a.finish();
    const next = kept.map(([el]) => el.getBoundingClientRect());
    // Gegenüber der Liste messen: rutscht sie als Ganzes, sollen die Zeilen nicht hinterherlaufen
    const s = spring('smooth'), box = this.box(), ox = box.left - snap.box.left, oy = box.top - snap.box.top;
    kept.forEach(([el, a], i) => {
      const b = next[i]!, dx = a.left + ox - b.left, dy = a.top + oy - b.top;
      // Kommt die Zeile von weit außerhalb der neuen Liste, wäre diese erst leer: nur ein kurzes Stück und einblenden
      const top = a.top + oy, far = top > box.bottom - 20 || top + a.height < box.top + 20;
      if (far) el.animate([{ transform: `translate3d(0, ${dy > 0 ? 28 : -28}px, 0)`, opacity: 0 }, { transform: 'none', opacity: 1 }], s);
      else if (Math.abs(dx) + Math.abs(dy) > 1) el.animate([{ transform: `translate3d(${dx}px, ${dy}px, 0)` }, { transform: 'none' }], s);
    });
  }
  override render() {
    const { as: Tag = 'div', items: _items, exit: _exit, ...rest } = this.props;
    return <Tag ref={this.ref as never} {...rest} />;
  }
}

/* ---------------------------------------------------------------- Zahlen zählen hoch */
/** Zeigt `text`; die erste Zahl darin läuft vom vorigen Wert (beim Öffnen von 0) zum neuen. */
export function CountUp({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null), last = useRef(0);
  useLayoutEffect(() => {
    const el = ref.current, m = /[\d.]+(?:,\d+)?/.exec(text);
    if (!el || !m || still()) return;
    const goal = Number(m[0].replace(/\./g, '').replace(',', '.')), from = last.current, digits = m[0].split(',')[1]?.length ?? 0;
    if (!Number.isFinite(goal) || goal === from) return;
    const nf = new Intl.NumberFormat('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
    const t0 = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - t0) / 900)), v = from + (goal - from) * (1 - 2 ** (-10 * t)) / (1 - 2 ** -10);
      last.current = v;
      el.textContent = t < 1 ? text.replace(m[0], nf.format(v)) : text;
      if (t < 1) raf = requestAnimationFrame(step); else last.current = goal;
    };
    step(t0);
    return () => cancelAnimationFrame(raf);
  }, [text]);
  return <span ref={ref} className="count-up">{text}</span>;
}

/** Zielfläche für das Symbol der angetippten Katalogkachel */
export function LandingIcon({ className, children }: { className: string; children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => { if (ref.current) flyIcon(ref.current); }, []);
  return <span ref={ref} className={className} aria-hidden="true">{children}</span>;
}

/** Setzt data-seen, sobald das Element zum ersten Mal ins Bild rollt: Grafiken wachsen erst, wenn man sie sieht (theme/motion.css). */
export function useSeen() {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver !== 'function') { el.dataset['seen'] = ''; return; }
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { el.dataset['seen'] = ''; io.disconnect(); } }, { rootMargin: '0px 0px -12% 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return ref;
}
