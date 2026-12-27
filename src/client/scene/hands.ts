interface Spot { x: number; y: number }
/** What a visitor can do to the camera. All distances are pixels of the screen. */
export interface Grip {
  /** Is the camera already at a spot the visitor chose? Then nothing has to be let go of first. */
  loose(): boolean;
  turn(dx: number, dy: number): void;
  /** Along the ground. `held` = the ground sticks to the finger, otherwise the camera glides there. */
  slide(dx: number, dy: number, held: boolean): void;
  /** More than 1 is further away. With a point, what is under it stays there. */
  zoom(k: number, at?: Spot): void;
  pick(at: Spot, twice: boolean): void;
}
/** Fingers, mouse and keyboard on the scene, for both renderers. One finger turns and two move and zoom; a flat map cannot turn, so there one finger moves it too. */
export class Hands {
  private on = new Map<number, Spot>(); private way = 0; private slides = false; private onSign = false; private several = false; private loose = false; private mid = { x: 0, y: 0 }; private gap = 0; private last = { t: -1e9, x: 0, y: 0 }; private off: (() => void)[] = [];
  /** Listens on the whole scene, so that a gesture may begin on a sign; a sign that is only pressed still works as a button. */
  constructor(private host: HTMLElement, private pad: HTMLElement, private to: Grip, private flat: boolean) {
    const on = <K extends keyof HTMLElementEventMap>(at: HTMLElement, k: K, f: (e: HTMLElementEventMap[K]) => void, o?: AddEventListenerOptions) => { at.addEventListener(k, f as EventListener, o); this.off.push(() => at.removeEventListener(k, f as EventListener, o)); }, stop = (e: Event) => e.preventDefault();
    on(host, 'pointerdown', (e) => this.down(e)); on(host, 'pointermove', (e) => this.move(e)); on(host, 'pointerup', (e) => this.up(e)); on(host, 'pointercancel', (e) => this.up(e)); on(host, 'contextmenu', stop); on(host, 'gesturestart' as 'touchstart', stop);
    on(host, 'wheel', (e) => { e.preventDefault(); to.zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.0022)); }, { passive: false }); on(pad, 'keydown', (e) => this.key(e));
  }
  private at(e: { clientX: number; clientY: number }): Spot { const r = this.pad.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  private down(e: PointerEvent) {
    if (e.button === 1) return; if (e.isPrimary) { this.on.clear(); this.several = false; } this.on.set(e.pointerId, { x: e.clientX, y: e.clientY }); this.gap = 0;
    if (this.on.size > 1) { this.several = true; this.loose = this.to.loose(); this.mid = { x: 0, y: 0 }; return; }
    this.way = 0; this.slides = this.flat || e.button === 2 || e.shiftKey || e.ctrlKey; this.onSign = e.target !== this.pad; if (!this.onSign) this.pad.setPointerCapture(e.pointerId);
  }
  private move(e: PointerEvent) {
    const p = this.on.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y, was = this.way; p.x = e.clientX; p.y = e.clientY;
    if (this.several) return this.both(dx, dy); this.way += Math.abs(dx) + Math.abs(dy); if (was < 7 && this.way >= 7 && this.onSign) this.pad.setPointerCapture(e.pointerId);
    if (!this.slides) this.to.turn(dx, dy); else if (this.way >= 7) this.to.slide(dx, dy, true);
  }
  /** Two fingers. Zooming alone keeps the place in the middle; only when both travel does the camera leave it. */
  private both(dx: number, dy: number) {
    if (this.on.size !== 2) return; const [a, b] = [...this.on.values()] as [Spot, Spot], gap = Math.hypot(a.x - b.x, a.y - b.y); this.mid.x += dx / 2; this.mid.y += dy / 2;
    if (Math.hypot(this.mid.x, this.mid.y) > 14) this.loose = true; if (this.loose) this.to.slide(dx / 2, dy / 2, true);
    if (this.gap && gap) this.to.zoom(this.gap / gap, this.loose ? this.at({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 }) : undefined); this.gap = gap;
  }
  private up(e: PointerEvent) {
    if (!this.on.delete(e.pointerId)) return; this.gap = 0; if (this.on.size) return; const alone = !this.several; this.several = false;
    // A finger that stays a moment longer than the other must not turn the view.
    if (!alone || e.type !== 'pointerup') return;
    // Some systems open the menu of the right button when it is let go, wherever that is.
    if (e.button === 2 && this.way >= 7) { const no = (m: Event) => m.preventDefault(); addEventListener('contextmenu', no, { capture: true, once: true }); setTimeout(() => removeEventListener('contextmenu', no, { capture: true }), 300); }
    if (e.button !== 0 || this.way >= 7 || this.onSign) return; const at = this.at(e), l = this.last, twice = e.timeStamp - l.t < 400 && Math.hypot(at.x - l.x, at.y - l.y) < 30; this.last = { t: twice ? -1e9 : e.timeStamp, ...at }; this.to.pick(at, twice);
  }
  private key(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return; const x = Number(e.key === 'ArrowLeft') - Number(e.key === 'ArrowRight'), y = Number(e.key === 'ArrowUp') - Number(e.key === 'ArrowDown'), k = { '+': 0.88, '=': 0.88, '-': 1.14 }[e.key];
    if (x || y) { const step = Math.min(this.host.clientWidth, this.host.clientHeight) * 0.12; if (this.flat || e.shiftKey) this.to.slide(x * step, y * step, false); else this.to.turn(x * 20, y * 18); } else if (k) this.to.zoom(k); else return; e.preventDefault();
  }
  dispose() { this.off.forEach((f) => f()); }
}
