import { Feedback } from '../audio/feedback';
import { MicOpenError, openMic, openRecording, type Capture } from '../audio/capture';
import { ScreenAwake } from '../audio/wakelock';
import { PourEngine, RESUME_GRACE_SEC, type EngineEvent, type EngineFrame, type PourResult } from '../engine/engine';
import type { Settings } from './settings';

export type SessionMode = 'pour' | 'teach' | 'demo' | 'probe';

export type StatusKey =
  | 'starting'
  | 'calibrating'
  | 'ready'
  | 'noisy'
  | 'pouring'
  | 'tracking'
  | 'near'
  | 'stop'
  | 'still'
  | 'lost'
  | 'noPour'
  | 'paused'
  | 'waiting'
  | 'done'
  | 'error';

export interface Status {
  key: StatusKey;
  title: string;
  detail: string;
  /** Interrupt the screen reader (errors). */
  assertive: boolean;
  /**
   * Send this to the screen reader. While the microphone is open, the screen reader stays quiet:
   * its voice comes out of the same phone speaker, and the microphone would take it for pouring.
   * Say Bas speaks for itself then (its own voice is masked), or the text is masked if voice is off.
   */
  announce: boolean;
  /** What the screen reader should say, if not the title and detail (kept short while listening). */
  announceText?: string;
}

export interface SessionOutcome {
  result: PourResult | null;
  samples: Float32Array | null;
  sampleRate: number;
  appliedSettings: string;
  /** Set when listening could not start or was cut off (e.g. microphone blocked). */
  error: string | null;
}

export interface SessionConfig {
  mode: SessionMode;
  settings: Settings;
  targetHz: number | null;
  emptyHz: number | null;
  reactionSec: number;
  /** For demo mode: the recording to play. */
  recording?: { samples: Float32Array; sampleRate: number };
  /** Keep the raw audio so it can be saved as a WAV (Test Lab). */
  keepAudio: boolean;
  /** Force the predictive engine on or off (for comparisons). Defaults to on. */
  predictive?: boolean;
}

export interface SessionHandlers {
  onStatus(s: Status): void;
  onFrame?(f: EngineFrame): void;
  onEvent?(e: EngineEvent): void;
  /** Same demo audio, analysed in parallel without prediction or feedback. */
  onThreshold?(t: number): void;
  onDone(o: SessionOutcome): void;
}

const MAX_KEEP_SEC = 90;
/**
 * When listening starts, the screen reader is usually still reading the new screen's heading.
 * Those first moments are not used to learn the room.
 */
const SETTLE_SEC = 1.0;

/** Rough time a screen reader takes to read a short message aloud, including its start-up delay. */
const readAloudSec = (text: string) => 0.5 + text.length * 0.08;

/** Glues an audio source, the engine, and the feedback outputs together for one pour. */
export class PourSession {
  private capture: Capture | null = null;
  private engine: PourEngine | null = null;
  private feedback: Feedback | null = null;
  private readonly awake = new ScreenAwake();
  private ctxT0: number | null = null;
  private chunks: Float32Array[] = [];
  private kept = 0;
  private finished = false;
  private result: PourResult | null = null;
  private status: StatusKey = 'starting';
  private lastActive: Status | null = null;
  private errorMsg: string | null = null;
  private micOpen = false;
  private readonly onVisible = () => {
    if (document.visibilityState === 'visible' && this.capture?.ctx.state === 'suspended') void this.capture.ctx.resume().catch(() => undefined);
  };

  constructor(
    private readonly cfg: SessionConfig,
    private readonly on: SessionHandlers,
  ) {}

  private get voiceOn(): boolean {
    return this.cfg.settings.voice && this.cfg.mode !== 'probe' && this.cfg.mode !== 'demo';
  }

  /**
   * speak: a prompt the person needs while listening. Said in the app's own (masked) voice if
   * voice prompts are on; otherwise sent to the screen reader, and the microphone ignores that time.
   */
  private setStatus(key: StatusKey, title: string, detail: string, opts: { assertive?: boolean; speak?: string; announce?: boolean } = {}): void {
    this.status = key;
    let announce = opts.announce ?? !this.micOpen;
    let announceText: string | undefined;
    if (opts.speak && this.micOpen) {
      if (this.voiceOn) {
        this.feedback?.say(opts.speak);
      } else {
        // Only the short prompt, and the microphone ignores the time it takes to read it.
        announce = true;
        announceText = opts.speak;
        this.feedback?.maskFor(readAloudSec(opts.speak));
      }
    }
    const status: Status = { key, title, detail, assertive: opts.assertive ?? false, announce, announceText };
    if (key !== 'paused' && key !== 'error' && key !== 'done') this.lastActive = status;
    this.on.onStatus(status);
  }

  /** True once the alert has been given: later hints ("move closer") must not replace it. */
  private get alerted(): boolean {
    return this.status === 'stop' || this.status === 'still';
  }

  /** Recording clock, anchored to the first captured sample and paused with Web Audio. */
  get playbackSeconds(): number {
    return this.capture && this.ctxT0 !== null ? Math.max(0, this.capture.ctx.currentTime - this.ctxT0) : 0;
  }

  get currentStatus(): StatusKey {
    return this.status;
  }

  async start(): Promise<void> {
    const { cfg } = this;
    // Not sent to the screen reader from the microphone screens: it would still be talking when listening starts.
    this.setStatus('starting', 'Starting', cfg.mode === 'demo' ? 'Loading the recording.' : 'Allow microphone access if asked. Wait for the cue before pouring.', { announce: cfg.mode === 'demo' });
    try {
      if (cfg.mode === 'demo' && cfg.recording) {
        const rec = await openRecording(cfg.recording.samples, cfg.recording.sampleRate);
        if (this.finished) {
          // The person left while the sound was loading: release it.
          await rec.stop();
          return;
        }
        this.capture = rec;
        rec.onPlaybackEnd(() => window.setTimeout(() => void this.finish(), 300));
        this.setup(rec);
        rec.start();
      } else {
        const mic = await openMic();
        if (this.finished) {
          // The person left while the microphone was opening (e.g. at the permission prompt).
          await mic.stop();
          return;
        }
        this.capture = mic;
        this.micOpen = true;
        mic.onEnded(() => {
          this.errorMsg = 'The microphone was turned off during the pour.';
          this.setStatus('error', 'Microphone stopped', 'The microphone was turned off. Press Finish and start again.', { assertive: true, announce: true });
          void this.finish();
        });
        this.setup(mic);
      }
    } catch (err) {
      const msg = err instanceof MicOpenError ? err.message : 'Something went wrong starting the sound.';
      if (this.finished) return;
      this.setStatus('error', 'Cannot listen', msg, { assertive: true, announce: true });
      this.errorMsg = msg;
      await this.finish();
      return;
    }
    if (cfg.mode !== 'demo') {
      await this.awake.start();
      if (this.finished) await this.awake.stop();
    }
  }

  private setup(capture: Capture): void {
    const { cfg } = this;
    const s = cfg.settings;
    const feedback = new Feedback(capture.ctx, {
      beeps: s.beeps && cfg.mode !== 'probe' && cfg.mode !== 'teach',
      vibration: s.vibration,
      voice: s.voice && cfg.mode !== 'probe',
      stopSound: cfg.mode === 'demo' ? 'demo' : s.stopSound,
    });
    this.feedback = feedback;
    void feedback.load();
    if (cfg.mode !== 'demo') feedback.maskFor(SETTLE_SEC);

    this.engine = this.makeEngine(capture, feedback);

    const threshold = cfg.mode === 'demo' && this.on.onThreshold
      ? this.makeEngine(capture, feedback, true) : null;
    capture.onChunk((c) => {
      if (this.finished) return;
      if (this.ctxT0 === null) this.ctxT0 = c.time;
      if (cfg.keepAudio && this.kept < MAX_KEEP_SEC * capture.sampleRate) {
        this.chunks.push(c.samples);
        this.kept += c.samples.length;
      }
      this.engine?.push(c.samples);
      if (threshold && threshold.state !== 'stop') threshold.push(c.samples);
    });

    capture.ctx.addEventListener('statechange', () => {
      if (this.finished) return;
      if (capture.ctx.state === 'suspended') {
        this.setStatus('paused', 'Paused', 'Sound was paused by the phone. Come back to Say Bas to continue.', { assertive: true, announce: true });
        void capture.ctx.resume().catch(() => undefined);
      } else if (capture.ctx.state === 'running' && this.status === 'paused' && this.lastActive) {
        const s = this.lastActive;
        this.setStatus(s.key, s.title, s.detail, { announce: false });
      }
    });
    document.addEventListener('visibilitychange', this.onVisible);

    const quiet = cfg.mode === 'demo' ? 'Playing the demo pour.' : 'Stay quiet for a moment while I listen to the room.';
    this.setStatus('calibrating', 'Listening to the room', quiet);
  }

  private makeEngine(capture: Capture, feedback: Feedback, threshold = false): PourEngine {
    const { cfg } = this;
    const fromMic = cfg.mode !== 'demo';
    const engine = new PourEngine({
      sampleRate: capture.sampleRate,
      targetHz: cfg.mode === 'teach' || cfg.mode === 'probe' ? null : cfg.targetHz,
      emptyHz: cfg.emptyHz,
      reactionSec: cfg.reactionSec,
      nearSec: 2,
      predictive: threshold ? false : cfg.predictive ?? true,
      sensitivity: cfg.settings.sensitivity,
      noPourSec: cfg.mode === 'probe' ? 1e9 : 25,
      // A pause before the alert is not the end of the pour (the recorder splits pours instead).
      resumeGraceSec: cfg.mode === 'probe' ? 0 : RESUME_GRACE_SEC,
      // Only the microphone hears our own sounds; a recording does not.
      isBeepActive: fromMic ? (t) => this.ctxT0 !== null && feedback.isBeepActive(this.ctxT0 + t) : undefined,
      isSuppressed: fromMic ? (t) => this.ctxT0 !== null && feedback.isSpeaking(this.ctxT0 + t) : undefined,
    });
    if (threshold) {
      engine.onEvent(e => { if (e.type === 'stop') this.on.onThreshold?.(e.t); });
      return engine;
    }
    // Engine time starts at the next chunk.
    this.ctxT0 = null;
    engine.onEvent((e) => this.handleEvent(e));
    engine.onFrame((f) => {
      if (f.state === 'pouring' || f.state === 'near') feedback.setProgress(f.trackHz !== null ? f.progress : null, f.state === 'near');
      else feedback.setProgress(null, false);
      this.on.onFrame?.(f);
    });
    return engine;
  }

  private handleEvent(e: EngineEvent): void {
    const fb = this.feedback;
    const mode = this.cfg.mode;
    this.on.onEvent?.(e);
    // Once STOP has been given, nothing may replace it on screen or talk over it.
    if (this.alerted && (e.type === 'lost' || e.type === 'near' || e.type === 'noPour' || e.type === 'lock' || e.type === 'resume')) return;
    switch (e.type) {
      case 'calibrated': {
        if (mode === 'demo') {
          this.setStatus('ready', 'Waiting for the pour', 'The recording starts pouring in a moment.');
          break;
        }
        if (mode === 'probe') {
          this.setStatus('ready', 'Record now', 'Pour cold water. No stop alert in recording mode.');
          break;
        }
        fb?.readyCue();
        const what = mode === 'teach' ? 'Pour slowly to your level, then stop.' : 'Cold water only. Keep checking the level.';
        if (e.noisy) {
          this.setStatus('noisy', 'Pour now', `It is noisy here, so I may struggle. ${what}`, { speak: 'Pour now. It is a bit noisy here.' });
        } else {
          this.setStatus('ready', 'Pour now', what, { speak: 'Pour now' });
        }
        break;
      }
      case 'pourStart':
        this.setStatus('pouring', 'Pouring', 'Listening for the cup.');
        break;
      case 'lock':
        if (this.status === 'near') break;
        this.setStatus('tracking', 'Tracking the tone', mode === 'pour' ? 'Keep checking the water level.' : 'Stop at your own level.');
        break;
      case 'pause':
        if (mode === 'teach') this.setStatus('waiting', 'Stopped?', 'I will save this level in a moment. Pour again to carry on.');
        else this.setStatus('waiting', 'Paused', 'Pour again to carry on, or press Finish.');
        break;
      case 'resume':
        this.setStatus('pouring', 'Pouring', 'Listening for the cup.');
        break;
      case 'lost':
        if (mode === 'pour') {
          this.setStatus('lost', 'Pause pouring', 'I lost the cup tone. Check the level before continuing.', { speak: 'Pause. Check the level.' });
          break;
        }
        this.setStatus('lost', 'I cannot hear the cup', 'Move the phone closer, with the bottom edge pointing at the cup.', { speak: 'Move the phone closer' });
        break;
      case 'near':
        this.setStatus('near', 'Nearly there', 'Get ready to stop.');
        break;
      case 'stop':
        // The alert itself is the voice clip (or chime) and the vibration, which are masked.
        fb?.stopAlert();
        this.setStatus('stop', 'STOP', 'Stop pouring now.', { assertive: true });
        break;
      case 'stillPouring':
        // The recorded pour cannot respond to our warning. Say the bilingual cue once.
        if (mode === 'demo') break;
        fb?.stopAlert(true);
        this.setStatus('still', 'STOP POURING', 'The pouring sound is still audible.', { assertive: true });
        break;
      case 'noPour':
        this.setStatus('noPour', 'No pouring heard yet', 'Start pouring, or press Finish.', { speak: 'I have not heard pouring yet' });
        break;
      case 'pourEnd':
        if (mode === 'probe') {
          // The recorder keeps listening across pours until the user stops it.
          if (this.capture && this.feedback) this.engine = this.makeEngine(this.capture, this.feedback);
          break;
        }
        this.result = e.result;
        window.setTimeout(() => void this.finish(), 150);
        break;
    }
  }

  /** Stops listening and reports the outcome. Safe to call more than once. */
  async finish(): Promise<void> {
    if (this.finished) return;
    this.finished = true;
    document.removeEventListener('visibilitychange', this.onVisible);
    // Pressing Finish says nothing about when the water stopped. Only an acoustic
    // end may supply a reaction-time observation.
    const manual = this.result === null && this.cfg.mode === 'pour';
    this.engine?.finish();
    if (manual && this.result) this.result.observedReactionSec = null;
    this.feedback?.dispose();
    await this.awake.stop();
    const sampleRate = this.capture?.sampleRate ?? 0;
    const appliedSettings = this.capture?.appliedSettings ?? '';
    await this.capture?.stop();
    this.micOpen = false;
    let samples: Float32Array | null = null;
    if (this.cfg.keepAudio && this.chunks.length) {
      samples = new Float32Array(this.kept);
      let o = 0;
      for (const c of this.chunks) {
        samples.set(c, o);
        o += c.length;
      }
    }
    const result = this.result ?? this.engine?.events.find((e): e is Extract<EngineEvent, { type: 'pourEnd' }> => e.type === 'pourEnd')?.result ?? null;
    // The next screen (result, or the recorder's saved message) speaks for itself.
    if (this.status !== 'error') this.setStatus('done', 'Done', result ? 'The pour has finished.' : 'Stopped listening.', { announce: false });
    this.on.onDone({ result, samples, sampleRate, appliedSettings, error: this.errorMsg });
  }
}
