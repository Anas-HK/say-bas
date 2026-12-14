import type { Peak } from './spectrum';

export interface TrackerConfig {
  bandMinHz: number;
  bandMaxHz: number;
  /** Peaks must stand this many dB above the local envelope to be considered. */
  minProminence: number;
  /** Frames a candidate needs before the tracker locks onto it. */
  lockHits: number;
  /** Seconds without a matching peak before the lock is dropped. */
  maxMissSec: number;
  /**
   * Accepted distance (natural-log ratio) between a peak and the predicted pitch. A cup resonance
   * is a few percent wide, so its peak jitters by about that much from frame to frame.
   */
  gate: number;
  /** Extra gate width per second since the last accepted peak. */
  gateGrowthPerSec: number;
  /** Filter gains for the smoothed log-pitch (alpha) and its rate of rise (beta). */
  alpha: number;
  beta: number;
  /**
   * Fastest plausible relative pitch rise, per second. df/f = -dL/(L+e): a fast 3 cm/s pour into
   * the last 3 cm of a mug gives about 1/s.
   */
  maxRelRisePerSec: number;
  /** A locked line that has not risen by this ratio after staleSec is treated as a background tone. */
  staleRiseRatio: number;
  staleSec: number;
  /** Frequency of the app's own beeps; peaks near its harmonics are ignored while a beep plays. */
  beepHz: number;
}

export const DEFAULT_TRACKER: TrackerConfig = {
  bandMinHz: 300,
  bandMaxHz: 4000,
  minProminence: 3.5,
  lockHits: 9,
  maxMissSec: 0.45,
  gate: 0.085,
  gateGrowthPerSec: 0.15,
  alpha: 0.3,
  beta: 0.012,
  maxRelRisePerSec: 1.6,
  staleRiseRatio: 1.015,
  staleSec: 1.6,
  beepHz: 250,
};

export interface TrackPoint {
  t: number;
  /** Smoothed resonance estimate in Hz. */
  hz: number;
  /** The raw peak that was accepted this frame. */
  rawHz: number;
  prominence: number;
  confidence: number;
}

interface Hypothesis {
  hz: number;
  firstHz: number;
  firstT: number;
  lastT: number;
  hits: number;
  promSum: number;
  level: number;
}

/**
 * Follows the cup's air-column resonance through the pouring noise.
 * The resonance is a peak that rises steadily; splashes and room tones are not.
 * Internally it runs an alpha-beta filter on log-frequency, so the estimate is smooth and its
 * rising rate is known, while each frame's raw peak can jitter by a few percent.
 */
export class ResonanceTracker {
  locked = false;
  lockT: number | null = null;
  /** Smoothed log-frequency and its rate (1/s). */
  private x = 0;
  private v = 0;
  private lastT = 0;
  private lastHitT = 0;
  private confidence = 0;
  private hypotheses: Hypothesis[] = [];
  private backgroundHz: number[] = [];
  private blacklist: number[] = [];
  private lockStartHz = 0;

  constructor(private readonly cfg: TrackerConfig = DEFAULT_TRACKER, private readonly targetHz: number | null = null) {}

  /** Tonal peaks heard before pouring (fridge hum, a TV) are ignored later. */
  setBackgroundTones(hz: number[]): void {
    this.backgroundHz = hz.slice();
  }

  /** The current estimate, or null if unlocked or if no peak has matched for a moment (do not show a guess). */
  get currentHz(): number | null {
    return this.locked && this.lastT - this.lastHitT <= 0.15 ? Math.exp(this.x) : null;
  }

  get currentConfidence(): number {
    return this.confidence;
  }

  reset(): void {
    this.locked = false;
    this.lockT = null;
    this.hypotheses = [];
    this.confidence = 0;
  }

  private isMasked(hz: number, beepActive: boolean): boolean {
    for (const b of this.backgroundHz) if (Math.abs(Math.log(hz / b)) < 0.02) return true;
    for (const b of this.blacklist) if (Math.abs(Math.log(hz / b)) < 0.03) return true;
    if (beepActive) {
      const n = Math.round(hz / this.cfg.beepHz);
      if (n >= 1 && Math.abs(hz - n * this.cfg.beepHz) < 30) return true;
    }
    return false;
  }

  update(t: number, peaks: Peak[], beepActive = false): TrackPoint | null {
    const cfg = this.cfg;
    const usable = peaks.filter(
      (p) => p.hz >= cfg.bandMinHz && p.hz <= cfg.bandMaxHz && p.prominence >= cfg.minProminence && !this.isMasked(p.hz, beepActive),
    );
    const strongest = Math.max(...usable.map(p => p.db));
    const prominent = usable.filter(p => p.db >= strongest - 15);
    return this.locked ? this.follow(t, prominent) : this.search(t, prominent);
  }

  private search(t: number, peaks: Peak[]): TrackPoint | null {
    for (const p of peaks) {
      // Start with a plausible air column (at least 5 cm effective depth).
      // A harmonic already beyond the requested level is not an approaching cup tone.
      if (p.hz > Math.min(1700, this.targetHz ?? Infinity)) continue;
      let match: Hypothesis | null = null;
      let best = Infinity;
      for (const h of this.hypotheses) {
        const d = Math.abs(Math.log(p.hz / h.hz));
        if (d < 0.05 && t - h.lastT < 0.15 && d < best) {
          best = d;
          match = h;
        }
      }
      if (match) {
        if (match.lastT !== t) {
          match.hz = match.hz * 0.6 + p.hz * 0.4;
          match.lastT = t;
          match.hits++;
          match.promSum += p.prominence;
          match.level += p.db;
        }
      } else {
        this.hypotheses.push({ hz: p.hz, firstHz: p.hz, firstT: t, lastT: t, hits: 1, promSum: p.prominence, level: p.db });
      }
    }
    this.hypotheses = this.hypotheses.filter((h) => t - h.lastT <= 0.2);

    const ready = this.hypotheses.filter((h) => h.hits >= this.cfg.lockHits);
    if (ready.length === 0) return null;
    ready.sort((a, b) => (b.promSum + b.level) / b.hits - (a.promSum + a.level) / a.hits);
    let chosen = ready[0];
    // A quarter-wave tube also rings at 3x and 5x. If a candidate sits at a third of the chosen one, it is the fundamental.
    const fundamental = this.hypotheses.find((h) => h.hits >= 3 && Math.abs(Math.log(chosen.hz / 3 / h.hz)) < 0.06);
    if (fundamental) chosen = fundamental;

    this.locked = true;
    this.lockT = t;
    this.x = Math.log(chosen.hz);
    const span = chosen.lastT - chosen.firstT;
    this.v = span > 0.02 ? Math.max(0, Math.min(this.cfg.maxRelRisePerSec, Math.log(chosen.hz / chosen.firstHz) / span)) : 0;
    this.lockStartHz = chosen.hz;
    this.lastT = t;
    this.lastHitT = t;
    this.confidence = 0.5;
    this.hypotheses = [];
    return { t, hz: chosen.hz, rawHz: chosen.hz, prominence: chosen.promSum / chosen.hits, confidence: this.confidence };
  }

  private follow(t: number, peaks: Peak[]): TrackPoint | null {
    const cfg = this.cfg;
    const dt = Math.max(1e-4, t - this.lastT);
    this.lastT = t;
    const xp = this.x + this.v * dt;
    const sinceHit = t - this.lastHitT;
    const gate = cfg.gate + cfg.gateGrowthPerSec * sinceHit;

    let best: Peak | null = null;
    let bestScore = -Infinity;
    let bestR = 0;
    for (const p of peaks) {
      const r = Math.log(p.hz) - xp;
      if (Math.abs(r) > gate) continue;
      const score = p.prominence + p.db - 95 * Math.abs(r);
      if (score > bestScore) {
        bestScore = score;
        best = p;
        bestR = r;
      }
    }

    if (!best) {
      // Coast on the predicted rise, but not for long.
      this.x = xp;
      this.confidence *= 0.85;
      if (sinceHit > cfg.maxMissSec) this.dropLock(false);
      return null;
    }

    const hitDt = Math.max(dt, Math.min(sinceHit, 0.2));
    this.x = xp + cfg.alpha * bestR;
    this.v = Math.max(0, Math.min(cfg.maxRelRisePerSec, this.v + (cfg.beta * bestR) / hitDt));
    this.lastHitT = t;
    this.confidence = this.confidence * 0.85 + 0.15 * Math.min(1, best.prominence / 12);

    const hz = Math.exp(this.x);
    // A line that never rises is a room tone, not a filling cup.
    if (this.lockT !== null && t - this.lockT > cfg.staleSec && hz < this.lockStartHz * cfg.staleRiseRatio) {
      this.dropLock(true);
      return null;
    }
    return { t, hz, rawHz: best.hz, prominence: best.prominence, confidence: this.confidence };
  }

  private dropLock(blacklist: boolean): void {
    if (blacklist) this.blacklist.push(Math.exp(this.x));
    this.locked = false;
    this.lockT = null;
    this.confidence = 0;
  }
}
