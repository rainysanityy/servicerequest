/**
 * Bewegung im Portal: Federn, Seitenwechsel, gleitende Markierungen und Ausblenden beim Entfernen.
 * Alles läuft über die Web Animations API auf transform/opacity (Grafikkarte, CSP-konform, keine Bibliothek).
 * Die Federkurven stehen einmal in theme/motion.css (--spring-*), hier werden sie nur gelesen.
 * Bei „Bewegung reduzieren“ im Betriebssystem und in alten Browsern passiert nichts davon.
 */
export type Spring = 'smooth' | 'snappy' | 'bouncy';

export const still = () =>
  typeof Element.prototype.animate !== 'function' || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Dauer und Kurve einer Feder für element.animate() */
export function spring(name: Spring): KeyframeAnimationOptions {
  const css = getComputedStyle(document.documentElement), time = css.getPropertyValue(`--spring-${name}-time`).trim();
  return {
    easing: css.getPropertyValue(`--spring-${name}`).trim() || 'ease-out',
    // Der Bau kürzt 480ms zu .48s
    duration: (parseFloat(time) || 0.4) * (/\dms$/.test(time) ? 1 : 1000),
  };
}

/* ---------------------------------------------------------------- Letzte Berührung: daraus wachsen Seiten und Farbwechsel */
let press = { x: 0, y: 0, at: -Infinity, icon: null as { el: HTMLElement; rect: DOMRect } | null };
export const lastPress = () => (performance.now() - press.at < 1500 ? press : null);

/* ---------------------------------------------------------------- Abbild: entfernte Elemente blenden aus, statt zu verschwinden */
/** Kopie an gleicher Stelle, nicht bedienbar und für Hilfsmittel unsichtbar; räumt sich selbst auf. */
function ghost(el: HTMLElement, rect: DOMRect, z: number, modal = false): HTMLElement {
  const g = el.cloneNode(true) as HTMLElement;
  // Eingaben und Rollstände kopiert cloneNode nicht mit
  const from = el.querySelectorAll<HTMLElement>('*'), to = g.querySelectorAll<HTMLElement>('*');
  const scrolled: [HTMLElement, number][] = el.scrollTop ? [[g, el.scrollTop]] : [];
  from.forEach((a, i) => {
    const b = to[i]!;
    if (a instanceof HTMLInputElement) { if (a.type !== 'file') (b as HTMLInputElement).value = a.value; (b as HTMLInputElement).checked = a.checked; }
    else if (a instanceof HTMLTextAreaElement || a instanceof HTMLSelectElement) (b as HTMLTextAreaElement).value = a.value;
    if (a.scrollTop) scrolled.push([b, a.scrollTop]);
  });
  g.classList.add('motion-ghost');
  for (const a of ['id', 'role', 'open', 'aria-live', 'aria-label', 'aria-labelledby', 'tabindex']) g.removeAttribute(a);
  g.setAttribute('aria-hidden', 'true');
  g.inert = true;
  const w = el.offsetWidth || rect.width, h = el.offsetHeight || rect.height;
  Object.assign(g.style, {
    position: 'fixed', inset: 'auto', margin: '0', width: `${w}px`, height: `${h}px`, maxWidth: 'none', maxHeight: 'none',
    left: `${rect.left + rect.width / 2 - w / 2}px`, top: `${rect.top + rect.height / 2 - h / 2}px`, zIndex: String(z),
  });
  if (modal) g.setAttribute('popover', 'manual');
  document.body.append(g);
  // Fenster liegen in der obersten Ebene, ihr Abbild muss es auch
  if (modal) try { g.showPopover(); } catch { g.removeAttribute('popover'); g.style.display = 'block'; }
  for (const [e, top] of scrolled) e.scrollTop = top;
  return g;
}

function fadeAway(g: HTMLElement, to: Keyframe, duration: number, from: Keyframe = {}) {
  const a = g.animate([{ opacity: 1, transform: 'none', ...from }, { opacity: 0, ...to }], { duration, easing: 'cubic-bezier(.4, 0, .6, 1)', fill: 'forwards' });
  a.onfinish = a.oncancel = () => g.remove();
}

/** Element beim Entfernen ausblenden. Läuft gerade noch das Einblenden, geht es von diesem Stand aus weiter. */
export function leave(el: HTMLElement, transform: string, opts: { duration?: number; modal?: boolean; z?: number; rect?: DOMRect } = {}) {
  if (still() || document.hidden) return;
  const now = el.isConnected ? getComputedStyle(el) : null;
  const rect = opts.rect ?? el.getBoundingClientRect();
  if (!rect.width || rect.bottom < 0 || rect.top > innerHeight) return;
  const g = ghost(el, rect, opts.z ?? 40, opts.modal);
  if (now) g.style.transformOrigin = now.transformOrigin;
  fadeAway(g, { transform }, opts.duration ?? 170, now ? { opacity: now.opacity } : {});
}

/* ---------------------------------------------------------------- Seitenwechsel */
export type Move = { kind: 'in' | 'back' | 'side'; dir: number };
/** Bereich, der sich ändert: ganze Seite oder nur der Teil unter bzw. neben einer stehen bleibenden Navigation */
function changing(sameArea: boolean): { root: HTMLElement; parts: HTMLElement[]; partial: boolean } | null {
  const main = document.getElementById('main');
  if (!main) return null;
  const admin = sameArea ? main.querySelector<HTMLElement>('.admin-main') : null;
  if (admin) return { root: admin, parts: [admin], partial: true };
  const kids = [...main.children].filter((c): c is HTMLElement => c instanceof HTMLElement && !c.matches('.announcement, dialog'));
  const tabs = sameArea ? kids.findIndex((k) => k.matches('.sub-tabs')) : -1;
  return { root: main, parts: kids.slice(tabs + 1), partial: tabs >= 0 };
}

let lastTurn = -Infinity;
/** Vor dem Wechsel: Abbild der alten Seite. Große Seiten und schnelles Hin und Her bekommen keins, das kostete nur Zeit. */
export function snapshotPage(sameArea: boolean): HTMLElement | null {
  if (still() || document.hidden) return null;
  const quick = performance.now() - lastTurn < 260;
  const area = changing(sameArea);
  // Unter Reitern bleibt die Seite stehen, dort gibt es keinen gemeinsamen Kasten für ein Abbild
  if (quick || !area || (area.partial && area.parts[0] !== area.root) || area.root.getElementsByTagName('*').length > 2200) return null;
  return ghost(area.root, area.root.getBoundingClientRect(), 1);
}

export function turnPage(old: HTMLElement | null, move: Move, sameArea: boolean) {
  if (still()) { old?.remove(); return; }
  lastTurn = performance.now();
  window.scrollTo(0, 0);
  const area = changing(sameArea);
  if (!area) { old?.remove(); return; }
  const narrow = innerWidth <= 840, p = lastPress();
  const base = area.root.getBoundingClientRect();
  const x = p ? p.x : base.left + base.width / 2, y = p ? p.y : innerHeight / 3;
  const shift = (px: number) => (narrow && !area.partial ? `translate3d(${px}px, 0, 0)` : `translate3d(0, ${px}px, 0)`);
  const from = move.kind === 'side' ? shift(move.dir * (narrow ? 44 : 30)) : `scale(${move.kind === 'in' ? 0.95 : 1.04})`;
  if (old) {
    const r = old.getBoundingClientRect();
    old.style.transformOrigin = `${x - r.left}px ${y - r.top}px`;
    fadeAway(old, { transform: move.kind === 'side' ? shift(move.dir * -18) : `scale(${move.kind === 'in' ? 1.035 : 0.965})` }, 130);
  }
  const s = spring('smooth');
  for (const el of area.parts) {
    const r = el.getBoundingClientRect();
    const origin = `${x - r.left}px ${y - r.top}px`;
    el.animate([{ transform: from, transformOrigin: origin }, { transform: 'none', transformOrigin: origin }], s);
    el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, delay: 50, easing: 'ease-out', fill: 'backwards' });
  }
}

/* ---------------------------------------------------------------- Symbol fliegt von der Kachel in den Antrag */
/** Lage ohne laufende Verschiebungen der Vorfahren */
function restRect(el: HTMLElement) {
  let x = -window.scrollX, y = -window.scrollY;
  for (let e: HTMLElement | null = el; e; e = e.offsetParent as HTMLElement | null) { x += e.offsetLeft; y += e.offsetTop; }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight };
}
export function flyIcon(target: HTMLElement) {
  const src = lastPress()?.icon;
  if (!src || still()) return;
  press.icon = null;
  const g = ghost(src.el, src.rect, 9), to = restRect(target), { rect } = src;
  const dx = to.x + to.w / 2 - (rect.left + rect.width / 2), dy = to.y + to.h / 2 - (rect.top + rect.height / 2);
  target.style.visibility = 'hidden';
  const a = g.animate([{ transform: 'none' }, { transform: `translate3d(${dx}px, ${dy}px, 0) scale(${to.w / rect.width})` }], spring('snappy'));
  a.onfinish = a.oncancel = () => { target.style.visibility = ''; g.remove(); };
}

/* ---------------------------------------------------------------- Gleitende Markierung (Seitenleiste, Reiter, Umschalter) */
/** Die Markierung ist ein ::before bzw. ::after des aktiven Punkts (theme/motion.css). Wird ein anderer aktiv, startet sie dort,
 *  wo sie gerade zu sehen war. Beobachtet nur aria-current/aria-pressed, die Bauteile selbst wissen davon nichts. */
const GROUPS = '.segmented, .nav-rail, .nav-bar, .sub-tabs, .admin-nav';
type Box = { x: number; y: number; w: number; h: number };
const running = new WeakMap<Element, { a: Animation; from: Box; to: Box }>();
const isOn = (v: string | null) => v === 'true' || v === 'page';
const pillHost = (el: Element, group: Element) => (group.matches('.nav-bar') ? el.querySelector('.indicator') ?? el : el);

function glide(group: Element, on: Element, off: Element | undefined) {
  const run = running.get(group), g = group.getBoundingClientRect();
  const box = (e: Element): Box => { const r = pillHost(e, group).getBoundingClientRect(); return { x: r.left - g.left + group.scrollLeft, y: r.top - g.top + group.scrollTop, w: r.width, h: r.height }; };
  const to = box(on), pseudoElement = group.matches('.sub-tabs') ? '::after' : '::before';
  let from = off ? box(off) : null;
  const p = run?.a.playState === 'running' ? run.a.effect?.getComputedTiming().progress : null;
  if (run && typeof p === 'number') {
    const mix = (k: keyof Box) => run.from[k] + (run.to[k] - run.from[k]) * p;
    from = { x: mix('x'), y: mix('y'), w: mix('w'), h: mix('h') };
  }
  if (!to.w || !to.h || (from && !from.w)) return;
  const start = from
    ? { transformOrigin: '0 0', transform: `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${from.w / to.w}, ${from.h / to.h})` }
    : { transformOrigin: '50% 50%', transform: 'scale(.7)', opacity: 0 };
  const a = pillHost(on, group).animate([start, { transformOrigin: start.transformOrigin, transform: 'none', opacity: 1 }], { ...spring('snappy'), pseudoElement });
  if (from) running.set(group, { a, from, to });
}

function watchActive() {
  const mo = new MutationObserver((records) => {
    if (still()) return;
    const moves = new Map<Element, { on?: Element; off?: Element }>();
    for (const r of records) {
      const el = r.target as Element, now = isOn(el.getAttribute(r.attributeName!)), was = isOn(r.oldValue);
      if (now === was) continue;
      const group = el.closest(GROUPS);
      if (!group || el.closest('.motion-ghost')) continue;
      const m = moves.get(group) ?? {};
      m[now ? 'on' : 'off'] = el;
      moves.set(group, m);
    }
    moves.forEach((m, group) => { if (m.on) glide(group, m.on, m.off); });
  });
  mo.observe(document.documentElement, { subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ['aria-current', 'aria-pressed'] });
  return () => mo.disconnect();
}

/** Einmal je Oberfläche starten (AppShell); liefert die Aufräumfunktion. */
export function startMotion(): () => void {
  const onClick = (e: MouseEvent) => {
    const t = e.target instanceof Element ? e.target : null;
    const box = t?.closest('a, button')?.getBoundingClientRect();
    const icon = t?.closest('.cat-tile')?.querySelector<HTMLElement>('.tile-icon');
    // Tastatur: kein Zeigerort, dann die Mitte des ausgelösten Elements
    const byKey = !e.clientX && !e.clientY;
    press = {
      x: byKey && box ? box.left + box.width / 2 : e.clientX, y: byKey && box ? box.top + box.height / 2 : e.clientY,
      at: performance.now(), icon: icon ? { el: icon, rect: icon.getBoundingClientRect() } : null,
    };
  };
  // Leerer Zuhörer: ohne ihn kennt Safari am iPhone kein :active, Knöpfe gäben beim Antippen nicht nach
  const touch = () => undefined;
  document.addEventListener('click', onClick, true);
  document.addEventListener('touchstart', touch, { passive: true });
  const stop = watchActive();
  return () => { document.removeEventListener('click', onClick, true); document.removeEventListener('touchstart', touch); stop(); };
}

/* ---------------------------------------------------------------- Hell/Dunkel: das neue Bild öffnet sich kreisförmig */
type VT = { ready: Promise<void>; finished: Promise<void> };
export function reveal(update: () => void) {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => VT };
  if (still() || document.hidden || !doc.startViewTransition) { update(); return; }
  const p = lastPress(), x = p?.x ?? innerWidth / 2, y = p?.y ?? 0;
  const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const root = document.documentElement;
  root.classList.add('theme-shift');
  const t = doc.startViewTransition(update);
  t.ready.then(() => root.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
    { duration: 620, easing: 'cubic-bezier(.35, 0, .15, 1)', pseudoElement: '::view-transition-new(root)' })).catch(() => undefined);
  const done = () => root.classList.remove('theme-shift');
  t.finished.then(done, done);
}
