import { DEFAULT_DETECTOR, PourDetector, type DetectorConfig } from './detector';
import { SPEED_OF_SOUND_20C } from './physics';
import { FillPredictor, type FillFit } from './predictor';
import { Framer, SpectrumAnalyzer, fftSizeFor, type Peak } from './spectrum';
import { DEFAULT_TRACKER, ResonanceTracker, type TrackerConfig } from './tracker';

export type Sensitivity = 'low' | 'normal' | 'high';

export interface EngineOptions {
  sampleRate: number;
  /** Stop pitch in Hz. Null means teach mode: follow the pour but never say stop. */
  targetHz: number | null;
  /** Seconds the person needs to stop pouring after hearing the alert. */
  reactionSec: number;
  /** Seconds before the target when the "nearly there" stage starts. */
  nearSec: number;
  /** v2 (default) predicts the crossing time. v1 fires only once the target pitch is reached. */
  predictive: boolean;
  sensitivity: Sensitivity;
  /** Pitch of this cup when empty, if known from teaching; used for the progress gauge. */
  emptyHz?: number | null;
  /** True while the app is speaking, so its own voice is not mistaken for a pour. */
  isSuppressed?: (t: number) => boolean;
  /** True while one of the app's beeps may be reaching the microphone. */
  isBeepActive?: (t: number) => boolean;
  /** Seconds of listening without a pour before the noPour event. */
  noPourSec?: number;
  /**
   * If the pouring sound stops before the stop alert, wait this long for the pour to carry on
   * (people pause to adjust their grip) before ending the pour. 0 ends it at the first pause.
   */
  resumeGraceSec?: number;
  detector?: Partial<DetectorConfig>;
  tracker?: Partial<TrackerConfig>;
}

export type EngineState = 'calibrating' | 'listening' | 'pouring' | 'near' | 'stop' | 'paused' | 'done';

export interface PourResult {
  pourStartT: number;
  pourEndT: number;
  lockT: number | null;
  stopT: number | null;
  stopBy: 'predict' | 'reached' | null;
  stopHz: number | null;
  /** Pitch heard in the last 0.4 s of tracked pouring: the level the pour actually ended at. */
  finalHz: number | null;
  /** Pitch shortly after the tracker first locked (close to the empty-cup pitch). */
  startHz: number | null;
  targetHz: number | null;
  reactionSec: number;
  /** Time from the alert to the end of the pouring sound: the person's real reaction time. */
  observedReactionSec: number | null;
  /** Share of the pour during which the resonance was tracked (0..1). */
  trackCoverage: number;
  /** True if the pour ended while the app was speaking, so pourEndT (and the reaction time) is an estimate. */
  endMasked: boolean;
}

export type EngineEvent =
  | { type: 'calibrated'; t: number; floorDb: number; noisy: boolean }
  | { type: 'pourStart'; t: number }
  | { type: 'lock'; t: number; hz: number }
  | { type: 'lost'; t: number }
  | { type: 'near'; t: number }
  | { type: 'stop'; t: number; hz: number; by: 'predict' | 'reached'; timeToTarget: number | null }
  | { type: 'stillPouring'; t: number }
  | { type: 'pause'; t: number }
  | { type: 'resume'; t: number }
  | { type: 'pourEnd'; t: number; result: PourResult }
  | { type: 'noPour'; t: number };

export interface EngineFrame {
  t: number;
  /** Time-smoothed dB spectrum of this frame (shared buffer; copy if you keep it). */
  db: Float64Array;
  binHz: number;
  energyDb: number;
  floorDb: number | null;
  state: EngineState;
  trackHz: number | null;
  confidence: number;
  timeToTarget: number | null;
  /** 0..1 progress from the starting level to the stop level, when it can be estimated. */
  progress: number | null;
  peaks: Peak[];
}

/**
 * The spectrum is averaged over about 30 ms (see SpectrumAnalyzer), so what the tracker hears is
 * that much behind real time. The prediction adds this known delay to the reaction time.
 */
export const PROCESSING_DELAY_SEC = 0.03;

export { RESUME_GRACE_SEC } from './timing';

/**
 * If the cup tone is lost (a wide cup's resonance fades close to the rim), keep projecting the
 * last good fill line for this long, so a stop is still said instead of nothing.
 */
const EXTRAPOLATE_SEC = 1.5;

const SENSITIVITY_ONSET_DB: Record<Sensitivity, number> = { low: 11, normal: 8, high: 5.5 };

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * The Say Bas listening engine. Pure TypeScript with no DOM access, so the same code runs on the
 * phone (fed by the microphone) and in Node (fed by WAV files) for tests and evaluation.
 */
export class PourEngine {
  state: EngineState = 'calibrating';
  readonly fftSize: number;
  readonly hop: number;
  readonly trackHistory: { t: number; hz: number; confidence: number }[] = [];
  readonly events: EngineEvent[] = [];

  private readonly opts: Required<Pick<EngineOptions, 'noPourSec'>> & EngineOptions;
  private previous = 0;
  private inputCount = 0;
  private outputCount = 0;
  private readonly framer: Framer;
  private readonly analyzer: SpectrumAnalyzer;
  private readonly detector: PourDetector;
  private readonly tracker: ResonanceTracker;
  private readonly predictor = new FillPredictor(1.0);
  private readonly c = SPEED_OF_SOUND_20C;
  private listeners: ((e: EngineEvent) => void)[] = [];
  private frameListeners: ((f: EngineFrame) => void)[] = [];

  private listenStartT = 0;
  private noPourSent = false;
  private pourStartT: number | null = null;
  private stopT: number | null = null;
  private stopHz: number | null = null;
  private stopBy: 'predict' | 'reached' | null = null;
  private lastUrgeT = 0;
  private nearSent = false;
  private lostSent = false;
  private lastLockedT = 0;
  private firstLockT: number | null = null;
  private pourFrames = 0;
  private trackedFrames = 0;
  private startLeff: number | null = null;
  private lastFit: FillFit | null = null;
  /** The last fill line measured while the tone was firmly tracked, and when. */
  private lastGood: { t: number; fit: FillFit } | null = null;
  private pausedAt: number | null = null;
  private pausedMasked = false;
  private calibrationPeaks: number[][] = [];

  constructor(options: EngineOptions) {
    if (!Number.isFinite(options.sampleRate) || options.sampleRate < 8000) throw new RangeError('Invalid sample rate');
    this.opts = { noPourSec: 30, ...options };
    this.fftSize = fftSizeFor(48000);
    this.hop = this.fftSize / 4;
    this.framer = new Framer(this.fftSize, this.hop, 48000);
    this.analyzer = new SpectrumAnalyzer(this.fftSize, 48000);
    this.detector = new PourDetector({
      ...DEFAULT_DETECTOR,
      onsetDb: SENSITIVITY_ONSET_DB[options.sensitivity],
      ...options.detector,
    });
    this.tracker = new ResonanceTracker({ ...DEFAULT_TRACKER, ...options.tracker }, options.targetHz);
    if (options.emptyHz) this.startLeff = this.c / (4 * options.emptyHz);
  }

  onEvent(fn: (e: EngineEvent) => void): void {
    this.listeners.push(fn);
  }

  onFrame(fn: (f: EngineFrame) => void): void {
    this.frameListeners.push(fn);
  }

  get timeSec(): number {
    return this.framer.timeSec;
  }

  push(samples: ArrayLike<number>): void {
    if (this.state === 'done') return;
    // Keep FFT bins, overlap and filter gains independent of microphone rate. Interpolate
    // across chunk boundaries using integer sample counters so long sessions never drift.
    const rate = this.opts.sampleRate;
    const accept = (frame: Float64Array, t: number) => this.processFrame(frame, t);
    if (rate === 48000) return this.framer.push(samples, accept);
    const out = new Float32Array(Math.ceil(samples.length * 48000 / rate) + 1);
    let n = 0;
    for (let i = 0; i < samples.length; i++) {
      const x = samples[i];
      while (this.outputCount * rate <= this.inputCount * 48000) {
        const offset = this.inputCount - this.outputCount * rate / 48000;
        out[n++] = x + (this.previous - x) * offset;
        this.outputCount++;
      }
      this.previous = x;
      this.inputCount++;
    }
    this.framer.push(out.subarray(0, n), accept);
  }

  /** Ends the session early (the user pressed Finish). Emits pourEnd if a pour was in progress. */
  finish(): void {
    if (this.state === 'done') return;
    if (this.pausedAt !== null) this.endPour(this.pausedAt, this.pausedMasked);
    else if (this.pourStartT !== null) this.endPour(this.timeSec);
    this.state = 'done';
  }

  private emit(e: EngineEvent): void {
    this.events.push(e);
    for (const fn of this.listeners) fn(e);
  }

  private processFrame(frame: Float64Array, t: number): void {
    if (this.state === 'done') return;
    const opts = this.opts;
    const tr = { ...DEFAULT_TRACKER, ...opts.tracker };
    this.analyzer.analyse(frame);
    const energyDb = this.analyzer.bandDb(tr.bandMinHz, 6000);
    const suppressed = opts.isSuppressed?.(t) ?? false;
    const beep = opts.isBeepActive?.(t) ?? false;
    const peaks = this.analyzer.peaks(tr.bandMinHz, tr.bandMaxHz, tr.minProminence);

    const ev = this.detector.update(t, energyDb, suppressed);
    if (!suppressed && this.state === 'calibrating') {
      this.calibrationPeaks.push(peaks.filter((p) => p.prominence >= 8).map((p) => p.hz));
    }
    if (ev?.type === 'calibrated') {
      this.tracker.setBackgroundTones(this.steadyTones());
      this.state = 'listening';
      this.listenStartT = t;
      this.emit({ type: 'calibrated', t, floorDb: ev.floorDb, noisy: ev.noisy });
    } else if (ev?.type === 'start' && this.state === 'listening') {
      this.beginPour(ev.t);
    } else if (ev?.type === 'start' && this.state === 'paused') {
      this.resumePour(ev.t);
    } else if (ev?.type === 'end' && this.pourStartT !== null && this.state !== 'paused') {
      // Before the alert, a pause is not the end: the person may carry on pouring.
      if (this.stopT === null && (opts.resumeGraceSec ?? 0) > 0) this.pausePour(ev.t, ev.masked);
      else this.endPour(ev.t, ev.masked);
    }
    if (this.state === 'paused' && this.pausedAt !== null && t - this.pausedAt >= (opts.resumeGraceSec ?? 0)) {
      this.endPour(this.pausedAt, this.pausedMasked);
    }

    if (this.state === 'listening' && !this.noPourSent && t - this.listenStartT > opts.noPourSec) {
      this.noPourSent = true;
      this.emit({ type: 'noPour', t });
    }

    let timeToTarget: number | null = null;
    let progress: number | null = null;
    if (this.pourStartT !== null) {
      ({ timeToTarget, progress } = this.trackPour(t, peaks, beep, suppressed));
    }

    if (this.frameListeners.length > 0) {
      const f: EngineFrame = {
        t,
        db: this.analyzer.smoothDb,
        binHz: this.analyzer.binHz,
        energyDb,
        floorDb: this.detector.floorDb,
        state: this.state,
        trackHz: this.tracker.currentHz,
        confidence: this.tracker.currentConfidence,
        timeToTarget,
        progress,
        peaks,
      };
      for (const fn of this.frameListeners) fn(f);
    }
  }

  /** Peaks present in most calibration frames are steady room tones. */
  private steadyTones(): number[] {
    const frames = this.calibrationPeaks;
    if (frames.length === 0) return [];
    const counts = new Map<number, { n: number; hz: number }>();
    for (const list of frames) {
      for (const hz of list) {
        const key = Math.round(Math.log(hz) / 0.02);
        const c = counts.get(key) ?? { n: 0, hz };
        c.n++;
        counts.set(key, c);
      }
    }
    return [...counts.values()].filter((c) => c.n >= frames.length * 0.6).map((c) => c.hz);
  }

  private beginPour(t: number): void {
    this.pourStartT = t;
    this.state = 'pouring';
    this.lastLockedT = t;
    this.emit({ type: 'pourStart', t });
  }

  private pausePour(t: number, masked: boolean): void {
    this.pausedAt = t;
    this.pausedMasked = masked;
    this.state = 'paused';
    // The level does not change during a pause, so a line fitted across it would be wrong.
    this.predictor.reset();
    this.lastGood = null;
    this.tracker.reset();
    this.emit({ type: 'pause', t });
  }

  private resumePour(t: number): void {
    this.pausedAt = null;
    this.pausedMasked = false;
    this.state = this.nearSent ? 'near' : 'pouring';
    this.lastLockedT = t;
    this.lostSent = false;
    this.emit({ type: 'resume', t });
  }

  private trackPour(t: number, peaks: Peak[], beep: boolean, suppressed: boolean): { timeToTarget: number | null; progress: number | null } {
    const opts = this.opts;
    const wasLocked = this.tracker.locked;
    // While our own voice plays, the spectrum is not the cup's: skip tracking for those frames.
    const point = this.detector.phase === 'pouring' && !suppressed ? this.tracker.update(t, peaks, beep) : null;
    if (this.detector.phase === 'pouring') this.pourFrames++;

    if (point) {
      if (!wasLocked) this.predictor.reset();
      this.trackedFrames++;
      this.lastLockedT = t;
      this.lostSent = false;
      if (!wasLocked) {
        if (this.firstLockT === null) this.firstLockT = t;
        this.emit({ type: 'lock', t, hz: point.hz });
      }
      this.trackHistory.push({ t, hz: point.hz, confidence: point.confidence });
      this.predictor.add(t, point.hz, point.confidence);
    } else if (this.detector.phase === 'pouring' && this.stopT === null && !this.lostSent && t - this.lastLockedT > 2.0) {
      this.lostSent = true;
      this.emit({ type: 'lost', t });
    }

    const fit = this.predictor.fit(t);
    this.lastFit = fit;
    if (this.startLeff === null && this.firstLockT !== null && t - this.firstLockT > 0.3) {
      const early = this.trackHistory.filter((p) => p.t - this.firstLockT! <= 0.3).map((p) => this.c / (4 * p.hz));
      this.startLeff = median(early);
    }

    const target = opts.targetHz;
    let timeToTarget: number | null = null;
    let progress: number | null = null;
    if (target !== null && fit) {
      timeToTarget = FillPredictor.timeToTarget(fit, target, this.c);
      const lt = this.c / (4 * target);
      if (this.startLeff !== null && this.startLeff > lt) {
        progress = Math.max(0, Math.min(1, (this.startLeff - fit.leffNow) / (this.startLeff - lt)));
      }
    }

    const locked = this.tracker.locked;
    const lockedFor = locked && this.tracker.lockT !== null ? t - this.tracker.lockT : 0;
    // Require a sustained rise, not one loud splash or a stationary appliance.
    // Sparse noise matches can fit a steep line. Require consistent tracking across
    // the pour or a dense recent second. A previously strong tone may fade near the rim.
    const credible = this.trackedFrames >= this.pourFrames * 0.35 || (fit?.points ?? 0) >= 50;
    const rising = credible && lockedFor >= 0.55 && fit && fit.points >= 14 && fit.leffNow > 0 &&
      -fit.slope > Math.max(0.002, fit.rmse * 2);
    // Remember the fill line while the cup tone is followed firmly (a clear peak, a filling cup).
    if (point && rising && this.tracker.currentConfidence >= 0.5 && fit) {
      this.lastGood = { t, fit };
    }

    // Only while liquid is audibly going in: a pause or the end of the pour never triggers a stop.
    if (target !== null && this.stopT === null && !suppressed && this.detector.pourAudible) {
      const due = opts.reactionSec + PROCESSING_DELAY_SEC;
      // If the tone fades or the tracker drifts onto splash noise, the last firm fill line, carried
      // forward, still knows roughly when the cup will reach the level. The earlier estimate wins:
      // stopping a little short is safe, overflowing a hot drink is not.
      let carried: { tt: number | null; hz: number } | null = null;
      if (opts.predictive && this.lastGood && this.lastGood.t < t && t - this.lastGood.t <= EXTRAPOLATE_SEC) {
        const g = this.lastGood.fit;
        const leffNow = g.leffNow + g.slope * (t - this.lastGood.t);
        carried = { tt: FillPredictor.timeToTarget({ ...g, leffNow }, target, this.c), hz: this.c / (4 * leffNow) };
      }
      const recent = this.trackHistory.slice(-3).map((p) => p.hz);
      const nowHz = opts.predictive && fit ? this.c / (4 * fit.leffNow) : (median(recent) ?? 0);
      if (rising && nowHz >= target) {
        this.fireStop(t, nowHz, 'reached', timeToTarget);
      } else if (opts.predictive && rising && timeToTarget !== null && timeToTarget <= due) {
        this.fireStop(t, nowHz, 'predict', timeToTarget);
      } else if (carried && carried.tt !== null && carried.tt <= due) {
        this.fireStop(t, carried.hz, 'predict', carried.tt);
      }
      if (!locked && carried) timeToTarget = carried.tt;
      if (rising && this.stopT === null && !this.nearSent && ((timeToTarget !== null && timeToTarget <= opts.nearSec) || (progress !== null && progress >= 0.75))) {
        this.nearSent = true;
        this.state = 'near';
        this.emit({ type: 'near', t });
      }
    }

    // Keep warning only if the pouring sound has carried on, unbroken, well after the alert (a
    // person who stopped in time leaves a quiet gap, and the app's own alert is masked).
    if (
      this.stopT !== null &&
      this.detector.phase === 'pouring' &&
      t - this.stopT >= 1.2 &&
      this.detector.loudFor(t) >= 0.6 &&
      t - this.lastUrgeT >= 1.5
    ) {
      this.lastUrgeT = t;
      this.emit({ type: 'stillPouring', t });
    }
    return { timeToTarget, progress };
  }

  private fireStop(t: number, hz: number, by: 'predict' | 'reached', timeToTarget: number | null): void {
    this.stopT = t;
    this.stopHz = hz;
    this.stopBy = by;
    this.state = 'stop';
    this.emit({ type: 'stop', t, hz, by, timeToTarget });
  }

  private endPour(t: number, masked = false): void {
    const start = this.pourStartT as number;
    const tail = this.trackHistory.filter((p) => p.t <= t && p.t >= t - 0.4).map((p) => p.hz);
    const head = this.firstLockT !== null ? this.trackHistory.filter((p) => p.t - this.firstLockT! <= 0.3).map((p) => p.hz) : [];
    const result: PourResult = {
      pourStartT: start,
      pourEndT: t,
      lockT: this.firstLockT,
      stopT: this.stopT,
      stopBy: this.stopBy,
      stopHz: this.stopHz,
      finalHz: median(tail),
      startHz: median(head),
      targetHz: this.opts.targetHz,
      reactionSec: this.opts.reactionSec,
      observedReactionSec: this.stopT !== null ? Math.max(0, t - this.stopT) : null,
      trackCoverage: this.pourFrames > 0 ? this.trackedFrames / this.pourFrames : 0,
      endMasked: masked,
    };
    this.pourStartT = null;
    this.pausedAt = null;
    this.state = 'done';
    this.emit({ type: 'pourEnd', t, result });
  }

  get fit(): FillFit | null {
    return this.lastFit;
  }
}
