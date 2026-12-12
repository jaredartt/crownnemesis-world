// Shared infinite-canvas engine (pan, wheel, pinch, inertia, animated moves). Used by the Timeline and the Map.
// Everything eases out. With "reduce motion" on, moves are instant.
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const easeOut = (t) => 1 - Math.pow(1 - t, 4);

class Viewport {
  constructor(el, world, o = {}) {
    Object.assign(this, { el, world, o, x: 0, y: 0, k: 1, min: o.min ?? 0.3, max: o.max ?? 2.4, tx: 0, ty: 0, vx: 0, vy: 0, raf: 0, anim: 0, pinching: false });
    this.ptrs = new Map();
    this.pinch0 = null;
    this._wheel = (e) => this.wheel(e);
    this._down = (e) => this.pdown(e);
    this._move = (e) => this.pmove(e);
    this._up = (e) => this.pup(e);
    el.addEventListener("wheel", this._wheel, { passive: false });
    el.addEventListener("pointerdown", this._down);
    el.addEventListener("pointermove", this._move);
    el.addEventListener("pointerup", this._up);
    el.addEventListener("pointercancel", this._up);
  }
  destroy() {
    cancelAnimationFrame(this.raf); cancelAnimationFrame(this.anim);
    const e = this.el;
    e.removeEventListener("wheel", this._wheel); e.removeEventListener("pointerdown", this._down);
    e.removeEventListener("pointermove", this._move); e.removeEventListener("pointerup", this._up); e.removeEventListener("pointercancel", this._up);
  }
  // Optional limits: o.bounds() returns the world rectangle the view may show ({x0,y0,x1,y1}); the canvas grows as content grows.
  bound(x, y) {
    const b = this.o.bounds?.(); if (!b) return { x, y };
    const r = this.rect(), k = this.k;
    const fit = (pos, size, lo, hi) => {
      const vis = size / k;
      if (hi - lo <= vis) return size / 2 - ((lo + hi) / 2) * k;
      return -clamp(-pos / k, lo, hi - vis) * k;
    };
    return { x: fit(x, r.width, b.x0, b.x1), y: fit(y, r.height, b.y0, b.y1) };
  }
  limit() {
    const p = this.bound(this.x, this.y);
    if (p.x !== this.x) { this.x = p.x; this.vx = 0; this.tx = p.x; }
    if (p.y !== this.y) { this.y = p.y; this.vy = 0; this.ty = p.y; }
  }
  apply() {
    this.limit();
    this.world.style.transform = `translate3d(${this.x}px,${this.y}px,0) scale(${this.k})`;
    this.o.onChange?.(this);
  }
  rect() { return this.el.getBoundingClientRect(); }
  toWorld(sx, sy) { const r = this.rect(); return { x: (sx - r.left - this.x) / this.k, y: (sy - r.top - this.y) / this.k }; }
  stop() { cancelAnimationFrame(this.raf); cancelAnimationFrame(this.anim); this.vx = this.vy = 0; }
  set(x, y, k = this.k) { this.x = x; this.y = y; this.k = k; this.tx = x; this.ty = y; this.apply(); }
  zoomAt(sx, sy, f) {
    const r = this.rect(), lx = sx - r.left, ly = sy - r.top;
    const nk = clamp(this.k * f, this.min, this.max), kk = nk / this.k;
    this.x = lx - (lx - this.x) * kk; this.y = ly - (ly - this.y) * kk; this.k = nk;
    this.tx = this.x; this.ty = this.y; this.apply();
  }
  // Smooth movement: the target moves at once, the view eases towards it (ease-out feel for mouse wheels).
  nudge(dx, dy) {
    cancelAnimationFrame(this.anim);
    const t = this.bound(this.tx + dx, this.ty + dy); this.tx = t.x; this.ty = t.y;
    if (!this.raf) this.raf = requestAnimationFrame(() => this.follow());
  }
  follow() {
    this.raf = 0;
    const dx = this.tx - this.x, dy = this.ty - this.y;
    if (Math.abs(dx) < 0.3 && Math.abs(dy) < 0.3) { this.x = this.tx; this.y = this.ty; this.apply(); return; }
    this.x += dx * 0.2; this.y += dy * 0.2; this.apply();
    this.raf = requestAnimationFrame(() => this.follow());
  }
  animateTo(x, y, k = this.k, ms = 800) {
    this.stop();
    k = clamp(k, this.min, this.max);
    if (REDUCED || !ms) return this.set(x, y, k);
    const x0 = this.x, y0 = this.y, k0 = this.k, t0 = performance.now();
    const step = (t) => {
      const p = clamp((t - t0) / ms, 0, 1), e = easeOut(p);
      this.x = x0 + (x - x0) * e; this.y = y0 + (y - y0) * e; this.k = k0 + (k - k0) * e;
      this.tx = this.x; this.ty = this.y; this.apply();
      if (p < 1) this.anim = requestAnimationFrame(step);
    };
    this.anim = requestAnimationFrame(step);
  }
  wheel(e) {
    if (e.target.closest?.("[data-scroll]")) return;
    e.preventDefault();
    const line = e.deltaMode === 1 ? 32 : 1;
    if (e.ctrlKey || e.metaKey) { this.stop(); this.zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * line * 0.012)); return; }
    let dx = -e.deltaX * line, dy = -e.deltaY * line;
    if (e.shiftKey && !e.deltaX) { dx = dy; dy = 0; }
    this.nudge(dx, dy);
  }
  // Called by the page when a drag on empty space should move the canvas.
  beginPan(e) {
    this.stop();
    this.pan = { id: e.pointerId, lx: e.clientX, ly: e.clientY, lt: performance.now() };
    this.el.setPointerCapture?.(e.pointerId);
    this.el.classList.add("panning");
  }
  pdown(e) {
    this.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.ptrs.size === 2) {
      this.pinching = true; this.pan = null; this.stop();
      const [a, b] = [...this.ptrs.values()];
      this.pinch0 = { d: Math.hypot(a.x - b.x, a.y - b.y), k: this.k, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
      this.o.onPinch?.();
    }
  }
  pmove(e) {
    if (this.ptrs.has(e.pointerId)) this.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pinching && this.ptrs.size >= 2) {
      const [a, b] = [...this.ptrs.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const p = this.pinch0;
      const target = clamp(p.k * (d / p.d), this.min, this.max);
      this.x += mx - p.mx; this.y += my - p.my; p.mx = mx; p.my = my;
      this.zoomAt(mx, my, target / this.k);
      return;
    }
    const p = this.pan;
    if (!p || p.id !== e.pointerId) return;
    const now = performance.now(), dt = Math.max(1, now - p.lt);
    const dx = e.clientX - p.lx, dy = e.clientY - p.ly;
    this.x += dx; this.y += dy; this.tx = this.x; this.ty = this.y;
    this.vx = 0.7 * this.vx + 0.3 * (dx / dt * 16); this.vy = 0.7 * this.vy + 0.3 * (dy / dt * 16);
    p.lx = e.clientX; p.ly = e.clientY; p.lt = now;
    this.apply();
  }
  pup(e) {
    this.ptrs.delete(e.pointerId);
    if (e.type === "pointercancel") this.ptrs.clear(); // the browser took the gesture: forget every finger so the next pinch starts clean
    if (this.pinching && this.ptrs.size < 2) { this.pinching = false; this.pinch0 = null; }
    const p = this.pan;
    if (p && p.id === e.pointerId) {
      this.pan = null;
      this.el.classList.remove("panning");
      if (!REDUCED && (Math.abs(this.vx) > 0.4 || Math.abs(this.vy) > 0.4)) {
        const glide = () => {
          this.vx *= 0.94; this.vy *= 0.94;
          this.x += this.vx; this.y += this.vy; this.tx = this.x; this.ty = this.y; this.apply();
          if (Math.abs(this.vx) > 0.15 || Math.abs(this.vy) > 0.15) this.anim = requestAnimationFrame(glide);
        };
        this.anim = requestAnimationFrame(glide);
      }
    }
  }
}

// Little helpers shared by the canvas pages.
const cvBtn = (icon, label, attrs = "") => `<button class="cv-btn" type="button" aria-label="${label}" title="${label}" ${attrs}>${ic(icon)}</button>`;
