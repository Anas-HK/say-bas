/**
 * Beeps, vibration and voice.
 *
 * Design choice: with echo cancellation off, the phone's speaker leaks straight into its own
 * microphone. Progress beeps are pitched at 250 Hz, below the 300 to 4000 Hz band where cup
 * resonances live, with a few harmonics so a small phone speaker (which plays little at 250 Hz)
 * can still be heard; the tracker ignores 250 Hz harmonics while a beep may be audible.
 * Everything else the app plays (the start cue, the voice, the stop alert) and the stop
 * vibration (a buzzing phone on a table rattles into the microphone) is masked: the detector
 * ignores those moments.
 */

export const BEEP_HZ = 250;
const BEEP_SEC = 0.06;
/** Extra time a beep may still be heard by the mic (speaker + input latency). */
const BEEP_TAIL_SEC = 0.15;
/** Stop vibration: one short pulse, so the rattle it makes is over before most people react. */
const STOP_VIBRATION = [250];
const URGENT_VIBRATION = [300, 100, 300];

export interface FeedbackOptions {
  beeps: boolean;
  vibration: boolean;
  voice: boolean;
  /** 'bas' and 'voice' play a recorded word ("Bas!" or "Stop!"); 'chime' plays two bright notes. */
  stopSound: 'bas' | 'voice' | 'chime' | 'demo';
}

/** Only live alerts must be short for microphone masking. The recording demo has no mic. */
const STOP_CLIPS = { demo: 'demo/bas-stop.wav', bas: 'sounds/bas.wav', voice: 'sounds/stop.wav' } as const;

export class Feedback {
  private beepTimes: number[] = [];
  private nextBeep = 0;
  private intervalSec: number | null = null;
  private timer: number | null = null;
  private stopClip: AudioBuffer | null = null;
  private speakingUntil = 0;
  private speaking = false;
  /** Even if the speech end event never fires (it is unreliable on some phones), stop masking by then. */
  private speakingHardLimit = 0;
  /** Kept on the object: Chrome can garbage-collect a local utterance and never fire its end event. */
  private utterance: SpeechSynthesisUtterance | null = null;
  private beepWave: PeriodicWave | null = null;

  constructor(
    private readonly ctx: AudioContext,
    private readonly opts: FeedbackOptions,
  ) {}

  async load(): Promise<void> {
    if (this.opts.stopSound === 'chime') return;
    try {
      const res = await fetch(new URL(STOP_CLIPS[this.opts.stopSound], document.baseURI).href);
      const bytes = await res.arrayBuffer();
      this.stopClip = await this.ctx.decodeAudioData(bytes);
    } catch {
      this.stopClip = null;
    }
  }

  /** Beep rate follows progress: like a parking sensor, faster as the cup fills. Null stops beeping. */
  setProgress(progress: number | null, near: boolean): void {
    if (!this.opts.beeps || progress === null) {
      this.intervalSec = null;
      return;
    }
    const p = Math.max(0, Math.min(1, progress));
    const slow = 0.9;
    const fast = near ? 0.16 : 0.3;
    this.intervalSec = slow + (fast - slow) * p * p;
    if (this.timer === null) this.timer = window.setInterval(() => this.tick(), 25);
  }

  private tick(): void {
    if (this.intervalSec === null) return;
    const now = this.ctx.currentTime;
    if (this.nextBeep < now) this.nextBeep = now + 0.02;
    if (this.nextBeep - now < 0.1) {
      this.beep(this.nextBeep, 0.18, BEEP_HZ, BEEP_SEC, true);
      this.nextBeep += this.intervalSec;
    }
  }

  private beep(at: number, gain: number, hz: number, dur: number, rich = false): void {
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    if (rich) {
      // 250 Hz plus harmonics: audible on a small speaker, and every partial is one the tracker masks.
      this.beepWave ??= this.ctx.createPeriodicWave(new Float32Array([0, 0, 0, 0, 0]), new Float32Array([0, 1, 0.6, 0.4, 0.25]));
      osc.setPeriodicWave(this.beepWave);
    } else {
      osc.type = 'sine';
    }
    osc.frequency.value = hz;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(gain, at + 0.01);
    g.gain.setValueAtTime(gain, at + dur - 0.015);
    g.gain.linearRampToValueAtTime(0, at + dur);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(at);
    osc.stop(at + dur + 0.01);
    this.beepTimes.push(at);
    if (this.beepTimes.length > 64) this.beepTimes.shift();
  }

  /** Short "get ready" cue that the user can start pouring. */
  readyCue(): void {
    const t = this.ctx.currentTime + 0.02;
    this.beep(t, 0.25, BEEP_HZ, 0.09);
    this.beep(t + 0.14, 0.25, BEEP_HZ * 1.5, 0.12);
    // Our own cue must not count as the start of a pour.
    this.speakingUntil = Math.max(this.speakingUntil, t + 0.26 + BEEP_TAIL_SEC + 0.1);
  }

  /** True if one of our beeps may be reaching the microphone at this AudioContext time. */
  isBeepActive(ctxTime: number): boolean {
    for (const b of this.beepTimes) if (ctxTime >= b - 0.01 && ctxTime <= b + BEEP_SEC + BEEP_TAIL_SEC) return true;
    return false;
  }

  /** True while our own voice or alert is playing (so it is not mistaken for pouring). */
  isSpeaking(ctxTime: number): boolean {
    return ctxTime < this.speakingUntil || (this.speaking && ctxTime < this.speakingHardLimit);
  }

  /** Treat the next few seconds as the app's own sound (e.g. a screen reader reading our text). */
  maskFor(sec: number): void {
    this.speakingUntil = Math.max(this.speakingUntil, this.ctx.currentTime + sec);
  }

  stopAlert(urgent = false): void {
    this.intervalSec = null;
    // Nothing may talk over the stop alert.
    try {
      if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
    } catch {
      /* ignore */
    }
    this.speaking = false;
    const t = this.ctx.currentTime + 0.005;
    let soundEnd: number;
    if (this.opts.stopSound !== 'chime' && this.stopClip) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.stopClip;
      const g = this.ctx.createGain();
      g.gain.value = urgent ? 1 : 0.9;
      src.connect(g).connect(this.ctx.destination);
      src.start(t);
      soundEnd = t + this.stopClip.duration;
    } else {
      // Chime: a bright two-note alert, clearly different from the beeps.
      for (const [dt, hz] of [
        [0, 1320],
        [0.12, 1760],
      ] as const) {
        this.beep(t + dt, urgent ? 0.5 : 0.4, hz, 0.12);
      }
      soundEnd = t + 0.24;
    }
    if (this.opts.vibration && 'vibrate' in navigator) {
      const pattern = urgent ? URGENT_VIBRATION : STOP_VIBRATION;
      navigator.vibrate(pattern);
      soundEnd = Math.max(soundEnd, t + pattern.reduce((a, b) => a + b, 0) / 1000);
    }
    this.speakingUntil = Math.max(this.speakingUntil, soundEnd + 0.2);
  }

  /** Speaks a short status message, if voice prompts are on. */
  say(text: string, { force = false } = {}): void {
    if ((!this.opts.voice && !force) || typeof speechSynthesis === 'undefined') return;
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      this.utterance = u;
      u.lang = 'en';
      u.rate = 1.05;
      this.speaking = true;
      const now = this.ctx.currentTime;
      // An estimate in case the end event never fires (it is unreliable on some phones), and a hard
      // limit so a lost end event can never leave the app deaf.
      this.speakingUntil = Math.max(this.speakingUntil, now + 0.35 + text.length * 0.07);
      this.speakingHardLimit = now + 1.5 + text.length * 0.12;
      u.onend = () => {
        if (this.utterance === u) this.utterance = null;
        this.speaking = false;
        this.speakingUntil = Math.max(this.speakingUntil, this.ctx.currentTime + 0.25);
      };
      u.onerror = () => {
        this.speaking = false;
      };
      speechSynthesis.speak(u);
    } catch {
      this.speaking = false;
    }
  }

  dispose(): void {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    this.intervalSec = null;
    try {
      if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
    } catch {
      /* ignore */
    }
  }
}
