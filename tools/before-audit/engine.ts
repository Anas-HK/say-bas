/**
 * The engine as it was BEFORE the 15 December 2026 audit, kept only so `npm run stress -- --before`
 * can show what the audit fixed. The app uses src/engine/engine.ts. Do not edit.
 */
import { DEFAULT_DETECTOR, PourDetector, type DetectorConfig } from './detector';
import { SPEED_OF_SOUND_20C } from '../../src/engine/physics';
import { FillPredictor, type FillFit } from '../../src/engine/predictor';
import { Framer, SpectrumAnalyzer, fftSizeFor, type Peak } from '../../src/engine/spectrum';
import { DEFAULT_TRACKER, ResonanceTracker, type TrackerConfig } from '../../src/engine/tracker';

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
  detector?: Partial<DetectorConfig>;
  tracker?: Partial<TrackerConfig>;
}

export type EngineState = 'calibrating' | 'listening' | 'pouring' | 'near' | 'stop' | 'done';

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
  private calibrationPeaks: number[][] = [];

  constructor(options: EngineOptions) {
    this.opts = { noPourSec: 30, ...options };
    this.fftSize = fftSizeFor(options.sampleRate);
    this.hop = this.fftSize / 4;
    this.framer = new Framer(this.fftSize, this.hop, options.sampleRate);
    this.analyzer = new SpectrumAnalyzer(this.fftSize, options.sampleRate);
    this.detector = new PourDetector({
      ...DEFAULT_DETECTOR,
      onsetDb: SENSITIVITY_ONSET_DB[options.sensitivity],
      ...options.detector,
    });
    this.tracker = new ResonanceTracker({ ...DEFAULT_TRACKER, ...options.tracker });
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
    this.framer.push(samples, (frame, t) => this.processFrame(frame, t));
  }

  /** Ends the session early (the user pressed Finish). Emits pourEnd if a pour was in progress. */
  finish(): void {
    if (this.state === 'done') return;
    if (this.pourStartT !== null) this.endPour(this.timeSec);
    this.state = 'done';
  }

  private emit(e: EngineEvent): void {
    this.events.push(e);
    for (const fn of this.listeners) fn(e);
  }

  private processFrame(frame: Float64Array, t: number): void {
    const opts = this.opts;
    const tr = { ...DEFAULT_TRACKER, ...opts.tracker };
    this.analyzer.analyse(frame);
    const energyDb = this.analyzer.bandDb(tr.bandMinHz, 6000);
    const suppressed = opts.isSuppressed?.(t) ?? false;
    const beep = opts.isBeepActive?.(t) ?? false;
    const peaks = this.analyzer.peaks(tr.bandMinHz, tr.bandMaxHz, tr.minProminence);

    const ev = this.detector.update(t, energyDb, suppressed);
    if (this.state === 'calibrating') {
      this.calibrationPeaks.push(peaks.filter((p) => p.prominence >= 8).map((p) => p.hz));
    }
    if (ev?.type === 'calibrated') {
      this.tracker.setBackgroundTones(this.steadyTones());
      this.state = 'listening';
      this.listenStartT = t;
      this.emit({ type: 'calibrated', t, floorDb: ev.floorDb, noisy: ev.noisy });
    } else if (ev?.type === 'start' && this.state === 'listening') {
      this.beginPour(ev.t);
    } else if (ev?.type === 'end' && this.pourStartT !== null) {
      this.endPour(ev.t, ev.masked);
    }

    if (this.state === 'listening' && !this.noPourSent && t - this.listenStartT > opts.noPourSec) {
      this.noPourSent = true;
      this.emit({ type: 'noPour', t });
    }

    let timeToTarget: number | null = null;
    let progress: number | null = null;
    if (this.pourStartT !== null && this.state !== 'done') {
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

  private trackPour(t: number, peaks: Peak[], beep: boolean, suppressed: boolean): { timeToTarget: number | null; progress: number | null } {
    const opts = this.opts;
    const wasLocked = this.tracker.locked;
    // While our own voice plays, the spectrum is not the cup's: skip tracking for those frames.
    const point = this.detector.phase === 'pouring' && !suppressed ? this.tracker.update(t, peaks, beep) : null;
    if (this.detector.phase === 'pouring') this.pourFrames++;

    if (point) {
      this.trackedFrames++;
      this.lastLockedT = t;
      this.lostSent = false;
      if (!wasLocked) {
        if (this.firstLockT === null) this.firstLockT = t;
        this.emit({ type: 'lock', t, hz: point.hz });
      }
      this.trackHistory.push({ t, hz: point.hz, confidence: point.confidence });
      this.predictor.add(t, point.hz, point.confidence);
    } else if (this.detector.phase === 'pouring' && !this.lostSent && t - this.lastLockedT > 2.0) {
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

    if (target !== null && this.stopT === null && this.tracker.locked) {
      const lockedFor = this.tracker.lockT !== null ? t - this.tracker.lockT : 0;
      const recent = this.trackHistory.slice(-3).map((p) => p.hz);
      const nowHz = opts.predictive && fit ? this.c / (4 * fit.leffNow) : (median(recent) ?? 0);
      if (lockedFor >= 0.25 && nowHz >= target) {
        this.fireStop(t, nowHz, 'reached', timeToTarget);
      } else if (opts.predictive && timeToTarget !== null && lockedFor >= 0.35 && timeToTarget <= opts.reactionSec + PROCESSING_DELAY_SEC) {
        this.fireStop(t, nowHz, 'predict', timeToTarget);
      } else if (!this.nearSent && ((timeToTarget !== null && timeToTarget <= opts.nearSec) || (progress !== null && progress >= 0.75))) {
        this.nearSent = true;
        this.state = 'near';
        this.emit({ type: 'near', t });
      }
    }

    if (this.stopT !== null && this.detector.phase === 'pouring' && t - this.stopT >= 1.0 && t - this.lastUrgeT >= 1.5) {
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
    this.state = 'done';
    this.emit({ type: 'pourEnd', t, result });
  }

  get fit(): FillFit | null {
    return this.lastFit;
  }
}
