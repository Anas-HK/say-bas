export interface DetectorConfig {
  /** Seconds of room sound used to learn the noise floor before listening for a pour. */
  calibrationSec: number;
  /** A pour starts when band energy stays this many dB above the floor... */
  onsetDb: number;
  /** ...for this long. */
  onsetHoldSec: number;
  /** A pour ends when band energy stays below floor + offsetDb... */
  offsetDb: number;
  /** ...for this long. */
  offsetHoldSec: number;
  /** Calibration energy spread (interquartile range, dB) above which the room counts as noisy. */
  noisySpreadDb: number;
}

export const DEFAULT_DETECTOR: DetectorConfig = {
  calibrationSec: 0.7,
  onsetDb: 8,
  onsetHoldSec: 0.12,
  offsetDb: 4,
  offsetHoldSec: 0.5,
  noisySpreadDb: 7,
};

export type DetectorEvent =
  | { type: 'calibrated'; floorDb: number; spreadDb: number; noisy: boolean }
  | { type: 'start'; t: number }
  /** masked: the pour ended while the app was speaking, so t is an estimate (middle of that span). */
  | { type: 'end'; t: number; masked: boolean };

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/** Detects when pouring starts and stops from band energy relative to the learned room noise floor. */
export class PourDetector {
  floorDb: number | null = null;
  phase: 'calibrating' | 'idle' | 'pouring' = 'calibrating';
  private readonly calib: number[] = [];
  private calibStart: number | null = null;
  private runStart: number | null = null;
  private quietStart: number | null = null;
  private maskStart: number | null = null;
  private maskEnd: number | null = null;
  private loudBeforeMask = false;
  private endMasked = false;
  private maskedEstimate = 0;
  /** Last time (while pouring) the sound was quiet or hidden under the app's own output. */
  private lastGapT = 0;

  constructor(private readonly cfg: DetectorConfig = DEFAULT_DETECTOR) {}

  /** True while pouring and the sound has not dipped into a quiet stretch. */
  get pourAudible(): boolean {
    return this.phase === 'pouring' && this.quietStart === null;
  }

  /** Seconds the pouring sound has been heard without a break (quiet or masked), at time t. */
  loudFor(t: number): number {
    return this.phase === 'pouring' ? t - this.lastGapT : 0;
  }

  update(t: number, energyDb: number, suppressed = false): DetectorEvent | null {
    const cfg = this.cfg;
    if (this.phase === 'calibrating') {
      // The app's own output (or a screen reader at start-up) says nothing about the room.
      if (suppressed) return null;
      if (this.calibStart === null) this.calibStart = t;
      this.calib.push(energyDb);
      if (t - this.calibStart >= cfg.calibrationSec) {
        const sorted = [...this.calib].sort((a, b) => a - b);
        // Use a low quantile so a short clatter during calibration does not inflate the floor.
        this.floorDb = quantile(sorted, 0.4);
        const spreadDb = quantile(sorted, 0.75) - quantile(sorted, 0.25);
        this.phase = 'idle';
        return { type: 'calibrated', floorDb: this.floorDb, spreadDb, noisy: spreadDb > cfg.noisySpreadDb };
      }
      return null;
    }

    const floor = this.floorDb as number;
    if (this.phase === 'idle') {
      // Follow the room level: quickly downwards, slowly upwards.
      if (energyDb < floor) this.floorDb = floor * 0.8 + energyDb * 0.2;
      else if (energyDb < floor + 3) this.floorDb = floor * 0.99 + energyDb * 0.01;
      if (!suppressed && energyDb >= floor + cfg.onsetDb) {
        if (this.runStart === null) this.runStart = t;
        if (t - this.runStart >= cfg.onsetHoldSec) {
          this.phase = 'pouring';
          const start = this.runStart;
          this.runStart = null;
          this.quietStart = null;
          this.lastGapT = start;
          return { type: 'start', t: start };
        }
      } else {
        this.runStart = null;
      }
      return null;
    }

    // Pouring: wait for a sustained quiet stretch.
    if (suppressed) {
      // Our own voice is playing: these frames say nothing about the pour. Remember the span.
      if (this.maskStart === null) this.maskStart = t;
      this.maskEnd = t;
      this.lastGapT = t;
      return null;
    }
    if (energyDb < floor + cfg.offsetDb) {
      this.lastGapT = t;
      if (this.quietStart === null) {
        this.quietStart = t;
        // Quiet straight after our voice stopped, while it was loud before: the pour ended somewhere
        // under the voice. The best estimate is the middle of that span.
        this.endMasked = this.maskEnd !== null && this.maskStart !== null && t - this.maskEnd < 0.05 && this.loudBeforeMask;
        this.maskedEstimate = this.endMasked ? (this.maskStart! + this.maskEnd!) / 2 : t;
      }
      if (t - this.quietStart >= cfg.offsetHoldSec) {
        this.phase = 'idle';
        const end = this.endMasked ? this.maskedEstimate : this.quietStart;
        const masked = this.endMasked;
        this.quietStart = null;
        this.maskStart = this.maskEnd = null;
        return { type: 'end', t: end, masked };
      }
    } else {
      this.quietStart = null;
      if (this.maskEnd !== null && t - this.maskEnd > 0.05) this.maskStart = this.maskEnd = null;
    }
    this.loudBeforeMask = this.quietStart === null;
    return null;
  }
}
