import { FFT } from './fft';

export function hannWindow(n: number): Float64Array {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
  return w;
}

/** Picks an FFT size of roughly 40 ms at the given sample rate (2048 at 48 kHz, 1024 at 16 kHz). */
export function fftSizeFor(sampleRate: number): number {
  const target = sampleRate * 0.04;
  let n = 256;
  while (n < target) n <<= 1;
  return n;
}

/**
 * Splits a stream of samples into overlapping frames.
 * Calls onFrame with a frame buffer (reused) and the time of the frame centre in seconds.
 */
export class Framer {
  private readonly ring: Float64Array;
  private readonly frame: Float64Array;
  private write = 0;
  private filled = 0;
  private sinceHop = 0;
  private samplesSeen = 0;

  constructor(
    readonly size: number,
    readonly hop: number,
    readonly sampleRate: number,
  ) {
    this.ring = new Float64Array(size);
    this.frame = new Float64Array(size);
  }

  get timeSec(): number {
    return this.samplesSeen / this.sampleRate;
  }

  push(chunk: ArrayLike<number>, onFrame: (frame: Float64Array, centreSec: number) => void): void {
    const { size, hop, ring, frame } = this;
    for (let i = 0; i < chunk.length; i++) {
      ring[this.write] = chunk[i];
      this.write = (this.write + 1) % size;
      if (this.filled < size) this.filled++;
      this.samplesSeen++;
      this.sinceHop++;
      if (this.filled === size && this.sinceHop >= hop) {
        this.sinceHop = 0;
        // Oldest sample sits at the write index.
        const tail = size - this.write;
        frame.set(ring.subarray(this.write), 0);
        if (this.write > 0) frame.set(ring.subarray(0, this.write), tail);
        onFrame(frame, (this.samplesSeen - size / 2) / this.sampleRate);
      }
    }
  }
}

export interface Peak {
  /** Interpolated frequency in Hz. */
  hz: number;
  /** Level in dB of the peak bin. */
  db: number;
  /** Height above the local spectral envelope, in dB. */
  prominence: number;
}

/** Turns frames into dB spectra, band energy and prominent peaks. */
export class SpectrumAnalyzer {
  readonly bins: number;
  readonly binHz: number;
  readonly db: Float64Array;
  private readonly fft: FFT;
  private readonly win: Float64Array;
  private readonly windowed: Float64Array;
  private readonly power: Float64Array;
  private readonly env: Float64Array;
  private readonly prefix: Float64Array;
  private readonly envHalfWidth: number;
  /** Time-smoothed spectrum (dB). A single frame of noise has random +/-6 dB bumps; averaging ~30 ms removes most of them. */
  private readonly ridge: Float64Array;
  readonly smoothDb: Float64Array;
  private readonly smoothPower: Float64Array;
  private readonly alpha: number;
  private primed = false;

  constructor(
    readonly size: number,
    readonly sampleRate: number,
    hop = size / 4,
    smoothingSec = 0.03,
  ) {
    this.ridge = new Float64Array(size / 2 + 1);
    this.smoothDb = new Float64Array(size / 2 + 1);
    this.smoothPower = new Float64Array(size / 2 + 1);
    this.alpha = 1 - Math.exp(-hop / sampleRate / smoothingSec);
    this.fft = new FFT(size);
    this.win = hannWindow(size);
    this.windowed = new Float64Array(size);
    this.bins = size / 2 + 1;
    this.binHz = sampleRate / size;
    this.power = new Float64Array(this.bins);
    this.db = new Float64Array(this.bins);
    this.env = new Float64Array(this.bins);
    this.prefix = new Float64Array(this.bins + 1);
    // Envelope smoothing width of about +/-360 Hz: wide enough to ignore a resonance, narrow enough to follow the noise colour.
    this.envHalfWidth = Math.max(3, Math.round(360 / this.binHz));
  }

  /** Analyse one frame. Results are in this.db (dB re full scale sine). */
  analyse(frame: ArrayLike<number>): void {
    const { size, win, windowed, power, db } = this;
    for (let i = 0; i < size; i++) windowed[i] = frame[i] * win[i];
    this.fft.power(windowed, power);
    // Normalise so a full-scale sine reads about 0 dB.
    const norm = 4 / (size * size * 0.25);
    const a = this.primed ? this.alpha : 1;
    const sp = this.smoothPower;
    for (let k = 0; k < this.bins; k++) {
      const p = power[k] * norm;
      db[k] = 10 * Math.log10(p + 1e-14);
      sp[k] += a * (p - sp[k]);
      this.smoothDb[k] = 10 * Math.log10(sp[k] + 1e-14);
    }
    this.primed = true;
  }

  /** Mean power in a frequency band, in dB. */
  bandDb(loHz: number, hiHz: number): number {
    const lo = Math.max(1, Math.floor(loHz / this.binHz));
    const hi = Math.min(this.bins - 1, Math.ceil(hiHz / this.binHz));
    let sum = 0;
    for (let k = lo; k <= hi; k++) sum += 10 ** (this.db[k] / 10);
    return 10 * Math.log10(sum / Math.max(1, hi - lo + 1) + 1e-14);
  }

  /** Local spectral envelope (moving average of dB), used to measure how much a peak stands out. */
  private computeEnvelope(): void {
    const { smoothDb: db, env, prefix, bins, envHalfWidth } = this;
    prefix[0] = 0;
    for (let k = 0; k < bins; k++) prefix[k + 1] = prefix[k] + db[k];
    for (let k = 0; k < bins; k++) {
      const lo = Math.max(0, k - envHalfWidth);
      const hi = Math.min(bins - 1, k + envHalfWidth);
      env[k] = (prefix[hi + 1] - prefix[lo]) / (hi - lo + 1);
    }
  }

  /** Local maxima in [loHz, hiHz] that stand out from the envelope by at least minProminence dB, strongest first. */
  peaks(loHz: number, hiHz: number, minProminence: number, maxPeaks = 8): Peak[] {
    this.computeEnvelope();
    const { smoothDb: values, ridge: db, env, binHz } = this;
    // Average adjacent bins to follow broad glass resonances through fine splash peaks.
    for (let k = 1; k < this.bins - 1; k++) db[k] = (values[k - 1] + 2 * values[k] + values[k + 1]) / 4;
    const lo = Math.max(2, Math.floor(loHz / binHz));
    const hi = Math.min(this.bins - 3, Math.ceil(hiHz / binHz));
    const out: Peak[] = [];
    for (let k = lo; k <= hi; k++) {
      const v = db[k];
      if (v <= db[k - 1] || v < db[k + 1] || v <= db[k - 2] || v < db[k + 2]) continue;
      const prominence = v - env[k];
      if (prominence < minProminence) continue;
      // Parabolic interpolation on the dB values for sub-bin accuracy.
      const a = db[k - 1];
      const c = db[k + 1];
      const denom = a - 2 * v + c;
      const delta = denom !== 0 ? (0.5 * (a - c)) / denom : 0;
      out.push({ hz: (k + Math.max(-0.5, Math.min(0.5, delta))) * binHz, db: v, prominence });
    }
    out.sort((x, y) => y.prominence - x.prominence);
    return out.length > maxPeaks ? out.slice(0, maxPeaks) : out;
  }
}
