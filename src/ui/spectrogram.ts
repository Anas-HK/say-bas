import type { EngineFrame } from '../engine/engine';

const LO_HZ = 250;
const HI_HZ = 4200;

/**
 * A scrolling "sound picture": time runs left to right, pitch bottom to top (log scale).
 * The cup's resonance shows as a bright rising line. Purely visual, for sighted helpers and demos.
 */
export class Spectrogram {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private pending: { col: Uint8ClampedArray<ArrayBuffer>; track: number | null; cols: number }[] = [];
  private lastT: number | null = null;
  private acc = 0;
  /** Scroll speed in CSS pixels per second of audio (about 4 s across a phone screen). */
  private readonly pxPerSec = 80;
  private raf = 0;
  private targetHz: number | null = null;
  private width = 0;
  private height = 0;
  private readonly dpr = Math.min(2, window.devicePixelRatio || 1);
  private stopMarked = false;
  private readonly resize = () => this.fit();

  constructor(parent: HTMLElement, label = 'Sound picture. The cup tone shows as a rising line.') {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'spectrogram';
    this.canvas.setAttribute('role', 'img');
    this.canvas.setAttribute('aria-label', label);
    parent.append(this.canvas);
    const c = this.canvas.getContext('2d', { alpha: false });
    if (!c) throw new Error('Canvas not supported');
    this.ctx = c;
    this.fit();
    window.addEventListener('resize', this.resize);
  }

  setTarget(hz: number | null): void {
    this.targetHz = hz;
  }

  private fit(): void {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(200, Math.round(rect.width * this.dpr));
    const hgt = Math.max(120, Math.round(rect.height * this.dpr));
    if (w === this.width && hgt === this.height) return;
    this.width = w;
    this.height = hgt;
    this.canvas.width = w;
    this.canvas.height = hgt;
    this.ctx.fillStyle = '#07171b';
    this.ctx.fillRect(0, 0, w, hgt);
  }

  private yFor(hz: number): number {
    const a = Math.log(hz / LO_HZ) / Math.log(HI_HZ / LO_HZ);
    return Math.round((1 - a) * (this.height - 1));
  }

  push(f: EngineFrame): void {
    const dt = this.lastT === null ? 0.01 : Math.max(0, Math.min(0.1, f.t - this.lastT));
    this.lastT = f.t;
    this.acc += dt * this.pxPerSec * this.dpr;
    const cols = Math.floor(this.acc);
    if (cols < 1) return;
    this.acc -= cols;
    const h = this.height;
    const col = new Uint8ClampedArray(new ArrayBuffer(h * 4));
    // Scale each column against its own median level, so the cup tone stands out at any mic gain.
    const loK = Math.max(1, Math.floor(LO_HZ / f.binHz));
    const hiK = Math.min(f.db.length - 1, Math.ceil(HI_HZ / f.binHz));
    const band = Array.from(f.db.subarray(loK, hiK + 1)).sort((a, b) => a - b);
    const med = band[Math.floor(band.length / 2)] ?? -90;
    const quiet = f.energyDb - (f.floorDb ?? f.energyDb) < 4;
    for (let y = 0; y < h; y++) {
      const a = 1 - y / (h - 1);
      const hz = LO_HZ * (HI_HZ / LO_HZ) ** a;
      const k = Math.min(f.db.length - 1, Math.max(0, Math.round(hz / f.binHz)));
      // 0 at the median, 1 at 18 dB above it; a quiet room stays dark.
      let v = Math.max(0, Math.min(1, (f.db[k] - med) / 18));
      if (quiet) v *= 0.35;
      // Keep the orange spectrum distinct from the mint pitch trace.
      col[y * 4] = 7 + 248 * Math.min(1, v * 1.3);
      col[y * 4 + 1] = 23 + 189 * v * v;
      col[y * 4 + 2] = 27 + 132 * v * v * v;
      col[y * 4 + 3] = 255;
    }
    this.pending.push({ col, track: f.trackHz, cols });
    if (!this.raf) this.raf = requestAnimationFrame(() => this.draw());
  }

  markStop(): void {
    this.stopMarked = true;
  }

  private draw(): void {
    this.raf = 0;
    const { ctx, width: w, height: h } = this;
    if (this.pending.length === 0) return;
    const shift = Math.min(w, this.pending.reduce((a, p) => a + p.cols, 0));
    if (shift < w) ctx.drawImage(this.canvas, shift, 0, w - shift, h, 0, 0, w - shift, h);
    let x = w - this.pending.reduce((a, p) => a + p.cols, 0);
    for (const p of this.pending) {
      const step = p.cols;
      const img = new ImageData(p.col, 1, h);
      for (let s = 0; s < step; s++) ctx.putImageData(img, x + s, 0);
      if (p.track !== null) {
        ctx.fillStyle = '#7ee0a1';
        ctx.fillRect(x, this.yFor(p.track) - Math.round(this.dpr * 2), step, Math.round(this.dpr * 4));
      }
      if (this.stopMarked) {
        ctx.fillStyle = '#ff5a4f';
        ctx.fillRect(x, 0, Math.max(3, step), h);
        this.stopMarked = false;
      }
      x += step;
    }
    this.pending = [];
    if (this.targetHz !== null) {
      ctx.fillStyle = 'rgba(255,182,39,0.9)';
      const y = this.yFor(this.targetHz);
      for (let xx = w - shift; xx < w; xx += 10 * this.dpr) ctx.fillRect(xx, y - this.dpr, 5 * this.dpr, 2 * this.dpr);
    }
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.resize);
    this.canvas.remove();
  }
}
