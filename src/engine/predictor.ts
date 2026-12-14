import { SPEED_OF_SOUND_20C } from './physics';

export interface FillFit {
  /** Effective air-column length (gap + end correction) now, in metres. */
  leffNow: number;
  /** Rate of change of the effective length in metres per second (negative while filling). */
  slope: number;
  /** Root-mean-square residual of the fit, metres. */
  rmse: number;
  points: number;
}

interface Point {
  t: number;
  leff: number;
  w: number;
}

function weightedLine(points: Point[], tRef: number): { a: number; b: number } | null {
  let sw = 0;
  let st = 0;
  let sl = 0;
  for (const p of points) {
    sw += p.w;
    st += p.w * (p.t - tRef);
    sl += p.w * p.leff;
  }
  if (sw <= 0) return null;
  const tm = st / sw;
  const lm = sl / sw;
  let num = 0;
  let den = 0;
  for (const p of points) {
    const dt = p.t - tRef - tm;
    num += p.w * dt * (p.leff - lm);
    den += p.w * dt * dt;
  }
  if (den <= 1e-12) return null;
  const b = num / den;
  return { a: lm - b * tm, b };
}

/**
 * Predicts when the cup will reach the stop level.
 *
 * For a cup with straight sides poured at a steady rate, the gap shrinks linearly in time, and
 * so does the effective length c / (4f). Fitting a line in that space (instead of in Hz, where the
 * pitch accelerates towards the rim) gives a stable time-to-target estimate.
 */
export class FillPredictor {
  private points: Point[] = [];

  constructor(
    private readonly windowSec = 1.0,
    private readonly c = SPEED_OF_SOUND_20C,
  ) {}

  reset(): void {
    this.points = [];
  }

  add(t: number, hz: number, weight = 1): void {
    this.points.push({ t, leff: this.c / (4 * hz), w: Math.max(0.05, weight) });
    const cutoff = t - this.windowSec * 2;
    while (this.points.length > 0 && this.points[0].t < cutoff) this.points.shift();
  }

  /** Robust line fit over the last windowSec, evaluated at time t. Null until there is enough data. */
  fit(t: number): FillFit | null {
    const recent = this.points.filter((p) => t - p.t <= this.windowSec);
    if (recent.length < 6) return null;
    if (recent[recent.length - 1].t - recent[0].t < 0.35) return null;

    let line = weightedLine(recent, t);
    if (!line) return null;
    // One pass of outlier rejection (a splash that briefly fooled the tracker).
    const resid = recent.map((p) => Math.abs(p.leff - (line!.a + line!.b * (p.t - t))));
    const sorted = [...resid].sort((x, y) => x - y);
    const mad = sorted[Math.floor(sorted.length / 2)] * 1.4826;
    const limit = Math.max(3 * mad, 0.0015);
    const kept = recent.filter((_, i) => resid[i] <= limit);
    if (kept.length >= 5) line = weightedLine(kept, t) ?? line;

    let ss = 0;
    for (const p of kept) ss += (p.leff - (line.a + line.b * (p.t - t))) ** 2;
    return { leffNow: line.a, slope: line.b, rmse: Math.sqrt(ss / Math.max(1, kept.length)), points: kept.length };
  }

  /** Seconds until the effective length reaches that of targetHz, or null if the cup is not filling. */
  static timeToTarget(fit: FillFit, targetHz: number, c = SPEED_OF_SOUND_20C): number | null {
    const target = c / (4 * targetHz);
    if (fit.slope > -0.0008) return null; // slower than 0.8 mm/s: not a meaningful fill rate
    return (fit.leffNow - target) / -fit.slope;
  }
}
