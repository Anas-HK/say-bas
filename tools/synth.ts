/**
 * SYNTHETIC pour generator, for development and tests only.
 *
 * Produces a physically inspired, but entirely synthetic, recording of water being poured into a
 * straight-sided cup: noise and bubble clicks excite a quarter-wave resonator whose pitch rises
 * as the air gap shrinks, plus its third harmonic, splash noise and room noise. The exact pitch
 * over time is known, which lets tests measure the engine's error. Results on synthetic pours
 * say nothing about real cups; they are always labelled "synthetic".
 */
import { resonanceHz } from '../src/engine/physics';

export interface SynthOptions {
  sampleRate: number;
  durationSec: number;
  pourStartSec: number;
  pourEndSec: number;
  /** Air gap when the pour starts (empty cup depth), metres. */
  startGapM: number;
  /** Air gap when the pour ends, metres. */
  endGapM: number;
  radiusM: number;
  /** Resonance quality factor. Real cups are roughly 10 to 40. */
  q: number;
  /** Level of the resonant part relative to splash noise (linear). */
  resonanceGain: number;
  splashGain: number;
  roomNoise: number;
  seed: number;
  /** Optional steady background tone (e.g. a fridge hum harmonic). */
  backgroundToneHz?: number;
  backgroundToneGain?: number;
  /** Optional beeps leaking from the phone speaker: a 250 Hz tone with distortion harmonics. */
  beeps?: { hz: number; intervalSec: number; durSec: number; gain: number; fromSec: number };
  /** Short gaps where the stream breaks up and the resonance disappears. */
  dropouts?: { atSec: number; durSec: number }[];
  /** A loud clatter just before the pour starts. */
  clatterAtSec?: number;
  /** The person stops pouring for a while and then carries on: silence, and the level stays put. */
  pauses?: { atSec: number; durSec: number }[];
  /** From this time on the cup tone fades away while the splash goes on (a wide cup near the rim). */
  resonanceFadeAtSec?: number;
}

export const DEFAULT_SYNTH: SynthOptions = {
  sampleRate: 48000,
  durationSec: 9,
  pourStartSec: 1.5,
  pourEndSec: 7.5,
  startGapM: 0.085,
  endGapM: 0.008,
  radiusM: 0.04,
  q: 22,
  resonanceGain: 1,
  splashGain: 0.35,
  roomNoise: 0.004,
  seed: 1,
};

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface SynthResult {
  samples: Float32Array;
  sampleRate: number;
  /** True air gap (m) at time t. */
  gapAt: (t: number) => number;
  /** True resonance (Hz) at time t, or null outside the pour. */
  hzAt: (t: number) => number | null;
  options: SynthOptions;
}

export function synthPour(partial: Partial<SynthOptions> = {}): SynthResult {
  const o: SynthOptions = { ...DEFAULT_SYNTH, ...partial };
  const sr = o.sampleRate;
  const n = Math.round(o.durationSec * sr);
  const out = new Float32Array(n);
  const rand = mulberry32(o.seed);
  const gauss = () => {
    const u = Math.max(1e-12, rand());
    const v = rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };

  const pauses = o.pauses ?? [];
  const pausedTotal = pauses.reduce((a, p) => a + p.durSec, 0);
  /** Seconds of actual pouring between the start of the pour and t (pauses do not count). */
  const pouredFor = (t: number): number => {
    let x = Math.min(t, o.pourEndSec) - o.pourStartSec;
    for (const p of pauses) x -= Math.max(0, Math.min(t, p.atSec + p.durSec) - p.atSec);
    return Math.max(0, x);
  };
  const inPause = (t: number) => pauses.some((p) => t >= p.atSec && t < p.atSec + p.durSec);
  const gapAt = (t: number): number => {
    if (t <= o.pourStartSec) return o.startGapM;
    if (t >= o.pourEndSec) return o.endGapM;
    const a = pouredFor(t) / (o.pourEndSec - o.pourStartSec - pausedTotal);
    return o.startGapM + (o.endGapM - o.startGapM) * a;
  };
  const hzAt = (t: number): number | null =>
    t < o.pourStartSec || t > o.pourEndSec ? null : resonanceHz(gapAt(t), o.radiusM);

  // Two resonators (fundamental and 3rd harmonic) with time-varying centre frequency.
  const res = [
    { y1: 0, y2: 0, mult: 1, gain: 1 },
    { y1: 0, y2: 0, mult: 3, gain: 0.35 },
  ];
  let lp = 0;
  let pink = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const inPour = t >= o.pourStartSec && t <= o.pourEndSec;
    let dropped = false;
    for (const d of o.dropouts ?? []) if (t >= d.atSec && t < d.atSec + d.durSec) dropped = true;
    if (inPause(t)) dropped = true;
    // Smooth 40 ms ramps at the start and end of the stream.
    const ramp = Math.min(1, (t - o.pourStartSec) / 0.04, (o.pourEndSec - t) / 0.04);
    const env = inPour && !dropped ? Math.max(0, ramp) : 0;

    // Excitation: noise plus sparse bubble impulses.
    let x = gauss() * 0.6;
    if (rand() < 0.004) x += (rand() < 0.5 ? -1 : 1) * (3 + rand() * 4);
    x *= env;

    let s = 0;
    const gap = gapAt(t);
    for (const r of res) {
      const f = resonanceHz(gap, o.radiusM) * r.mult;
      if (f >= sr / 2 - 200) continue;
      const bw = f / o.q;
      const rr = Math.exp((-Math.PI * bw) / sr);
      const a1 = 2 * rr * Math.cos((2 * Math.PI * f) / sr);
      const a2 = -rr * rr;
      const y = (1 - rr) * x + a1 * r.y1 + a2 * r.y2;
      r.y2 = r.y1;
      r.y1 = y;
      s += y * r.gain;
    }
    const fade = o.resonanceFadeAtSec !== undefined && t > o.resonanceFadeAtSec ? Math.exp(-(t - o.resonanceFadeAtSec) / 0.08) : 1;
    s *= o.resonanceGain * 6 * fade;

    // Splash: broadband, slightly low-passed noise while pouring.
    lp = lp * 0.6 + gauss() * 0.4;
    s += lp * o.splashGain * 0.15 * env;

    // Room noise: gently pink.
    pink = pink * 0.95 + gauss() * 0.05;
    s += (pink * 3 + gauss() * 0.3) * o.roomNoise;

    if (o.backgroundToneHz) s += Math.sin(2 * Math.PI * o.backgroundToneHz * t) * (o.backgroundToneGain ?? 0.01);

    if (o.beeps && t >= o.beeps.fromSec) {
      const phase = (t - o.beeps.fromSec) % o.beeps.intervalSec;
      if (phase < o.beeps.durSec) {
        const w = Math.sin((Math.PI * phase) / o.beeps.durSec);
        const b = o.beeps.hz;
        // A small phone speaker distorts: add harmonics that land inside the tracking band.
        s += o.beeps.gain * w * (Math.sin(2 * Math.PI * b * t) + 0.3 * Math.sin(2 * Math.PI * 2 * b * t) + 0.2 * Math.sin(2 * Math.PI * 3 * b * t) + 0.1 * Math.sin(2 * Math.PI * 4 * b * t));
      }
    }

    if (o.clatterAtSec !== undefined && t >= o.clatterAtSec && t < o.clatterAtSec + 0.08) {
      s += gauss() * 0.2 * (1 - (t - o.clatterAtSec) / 0.08);
    }
    out[i] = s;
  }

  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
  const scale = peak > 0 ? 0.5 / peak : 1;
  for (let i = 0; i < n; i++) out[i] *= scale;

  return { samples: out, sampleRate: sr, gapAt, hzAt, options: o };
}

/** Time at which the true resonance first reaches targetHz, or null. */
export function trueCrossing(result: SynthResult, targetHz: number): number | null {
  const o = result.options;
  for (let t = o.pourStartSec; t <= o.pourEndSec; t += 0.001) {
    const hz = result.hzAt(t);
    if (hz !== null && hz >= targetHz) return t;
  }
  return null;
}
