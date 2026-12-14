/**
 * Engine tests on SYNTHETIC pours (tools/synth.ts). These check the logic and guard against
 * regressions; they are not evidence about real cups. Real-recording results live in docs/EVALUATION.md.
 */
import { describe, expect, it } from 'vitest';
import { PourDetector } from '../../src/engine/detector';
import type { EngineEvent } from '../../src/engine/engine';
import { FillPredictor } from '../../src/engine/predictor';
import { DEFAULT_TRACKER, ResonanceTracker } from '../../src/engine/tracker';
import { engineOptions, runEngine } from '../../tools/run-engine';
import { synthPour, trueCrossing, type SynthOptions } from '../../tools/synth';

const TARGET = 1850;
const REACTION = 0.6;

function stopOf(events: EngineEvent[]) {
  return events.find((e): e is Extract<EngineEvent, { type: 'stop' }> => e.type === 'stop');
}
function endOf(events: EngineEvent[]) {
  return events.find((e): e is Extract<EngineEvent, { type: 'pourEnd' }> => e.type === 'pourEnd');
}

/** Alert timing error: positive means late. The ideal alert is one reaction time before the true crossing. */
function alertError(o: Partial<SynthOptions>, predictive = true) {
  const s = synthPour(o);
  const e = runEngine(s.samples, engineOptions(s.sampleRate, { predictive, targetHz: TARGET, reactionSec: REACTION }));
  const stop = stopOf(e.events);
  const crossing = trueCrossing(s, TARGET);
  if (!stop || crossing === null) return { err: NaN, levelMm: NaN, engine: e, synth: s };
  const err = stop.t - (crossing - REACTION);
  const o2 = s.options;
  const fillRate = (o2.startGapM - o2.endGapM) / (o2.pourEndSec - o2.pourStartSec);
  // How much fuller (+) or emptier (-) than the stop level the cup ends, if the person reacts in REACTION s.
  return { err, levelMm: err * fillRate * 1000, engine: e, synth: s };
}

describe('PourDetector', () => {
  it('calibrates, then finds the start and end of a burst', () => {
    const d = new PourDetector();
    const events: string[] = [];
    let start = 0;
    let end = 0;
    for (let i = 0; i < 400; i++) {
      const t = i * 0.01;
      const loud = t >= 1.5 && t < 3;
      const ev = d.update(t, loud ? -40 : -70);
      if (ev) events.push(ev.type);
      if (ev?.type === 'start') start = ev.t;
      if (ev?.type === 'end') end = ev.t;
    }
    expect(events).toEqual(['calibrated', 'start', 'end']);
    expect(start).toBeCloseTo(1.5, 1);
    expect(end).toBeCloseTo(3, 1);
  });

  it('ignores loud sound while the app itself is speaking', () => {
    const d = new PourDetector();
    const types: string[] = [];
    for (let i = 0; i < 300; i++) {
      const ev = d.update(i * 0.01, i > 100 ? -40 : -70, i > 100);
      if (ev) types.push(ev.type);
    }
    expect(types).toEqual(['calibrated']);
  });

  it('estimates the end of a pour hidden under the app\'s own voice', () => {
    const d = new PourDetector();
    let end: { t: number; masked: boolean } | null = null;
    for (let i = 0; i < 500; i++) {
      const t = i * 0.01;
      // Pouring 1.0-3.2 s; the app speaks 3.0-3.4 s; quiet afterwards.
      const loud = (t >= 1 && t < 3.2) || (t >= 3 && t < 3.4);
      const ev = d.update(t, loud ? -40 : -70, t >= 3 && t < 3.4);
      if (ev?.type === 'end') end = ev;
    }
    expect(end).not.toBeNull();
    expect(end!.masked).toBe(true);
    expect(end!.t).toBeGreaterThan(3.0);
    expect(end!.t).toBeLessThan(3.4);
  });

  it('does not learn the room from frames where the app (or a screen reader) is talking', () => {
    const d = new PourDetector();
    let floor: number | null = null;
    for (let i = 0; i < 200; i++) {
      const talking = i < 100;
      const ev = d.update(i * 0.01, talking ? -30 : -70, talking);
      if (ev?.type === 'calibrated') floor = ev.floorDb;
    }
    expect(floor).toBeCloseTo(-70, 0);
  });

  it('flags an unsteady room as noisy', () => {
    const d = new PourDetector();
    let noisy = false;
    for (let i = 0; i < 100; i++) {
      const ev = d.update(i * 0.01, i % 2 ? -40 : -70);
      if (ev?.type === 'calibrated') noisy = ev.noisy;
    }
    expect(noisy).toBe(true);
  });
});

describe('FillPredictor', () => {
  it('predicts the crossing time of a steady fill exactly', () => {
    const p = new FillPredictor(1.0);
    const c = 343;
    // Effective length falls 1.5 cm/s from 10 cm.
    for (let t = 0; t <= 2; t += 0.01) p.add(t, c / (4 * (0.1 - 0.015 * t)));
    const fit = p.fit(2)!;
    expect(fit.slope).toBeCloseTo(-0.015, 5);
    const target = c / (4 * 0.04);
    expect(FillPredictor.timeToTarget(fit, target)).toBeCloseTo(2, 3);
  });

  it('shrugs off a few outliers', () => {
    const p = new FillPredictor(1.0);
    const c = 343;
    for (let t = 0; t <= 1; t += 0.01) {
      const hz = c / (4 * (0.08 - 0.01 * t));
      p.add(t, Math.round(t * 100) % 17 === 0 ? hz * 1.4 : hz);
    }
    expect(p.fit(1)!.slope).toBeCloseTo(-0.01, 3);
  });

  it('refuses to predict when the cup is not filling', () => {
    const p = new FillPredictor(1.0);
    for (let t = 0; t <= 1; t += 0.01) p.add(t, 1000);
    expect(FillPredictor.timeToTarget(p.fit(1)!, 1850)).toBeNull();
  });

  it('needs enough data before fitting', () => {
    const p = new FillPredictor(1.0);
    p.add(0, 1000);
    p.add(0.01, 1001);
    expect(p.fit(0.01)).toBeNull();
  });
});

describe('ResonanceTracker', () => {
  it('ignores a steady tone that never rises', () => {
    const tr = new ResonanceTracker(DEFAULT_TRACKER);
    let dropped = false;
    let wasLocked = false;
    for (let i = 0; i < 300; i++) {
      tr.update(i * 0.01, [{ hz: 1200, db: -30, prominence: 15 }]);
      if (tr.locked) wasLocked = true;
      if (wasLocked && !tr.locked) dropped = true;
    }
    expect(dropped).toBe(true);
    // Once blacklisted, the same tone does not lock again.
    for (let i = 300; i < 400; i++) tr.update(i * 0.01, [{ hz: 1200, db: -30, prominence: 15 }]);
    expect(tr.locked).toBe(false);
  });

  it('prefers the fundamental over the third harmonic', () => {
    const tr = new ResonanceTracker(DEFAULT_TRACKER);
    for (let i = 0; i < 10; i++) {
      tr.update(i * 0.01, [
        { hz: 2400, db: -20, prominence: 14 },
        { hz: 800, db: -25, prominence: 9 },
      ]);
    }
    expect(tr.currentHz).not.toBeNull();
    expect(Math.abs(tr.currentHz! - 800)).toBeLessThan(20);
  });
});

describe('PourEngine on synthetic pours', () => {
  const scenarios: [string, Partial<SynthOptions>][] = [
    ['baseline 48 kHz', {}],
    ['16 kHz recording', { sampleRate: 16000 }],
    ['44.1 kHz recording', { sampleRate: 44100 }],
    ['clatter before the pour', { clatterAtSec: 1.2 }],
    ['own beeps leaking into the mic', { beeps: { hz: 250, intervalSec: 0.3, durSec: 0.06, gain: 0.3, fromSec: 2 } }],
    ['stream breaks up twice', { dropouts: [{ atSec: 3, durSec: 0.15 }, { atSec: 5.5, durSec: 0.2 }] }],
    ['steady background tone', { backgroundToneHz: 1200, backgroundToneGain: 0.02 }],
    ['fast pour', { pourEndSec: 4.5, durationSec: 6 }],
    ['slow pour', { pourEndSec: 11.5, durationSec: 13 }],
    ['narrow glass', { radiusM: 0.03 }],
    ['damped cup (low Q)', { q: 12 }],
    ['noisy room', { roomNoise: 0.03 }],
    ['other random seed', { seed: 4 }],
  ];

  it.each(scenarios)('v2 ends the pour within 3 mm of the stop level: %s', (_name, o) => {
    const { err, levelMm, engine } = alertError(o, true);
    expect(Number.isFinite(err)).toBe(true);
    expect(Math.abs(levelMm)).toBeLessThan(3);
    expect(Math.abs(err)).toBeLessThan(0.3);
    expect(endOf(engine.events)!.result.trackCoverage).toBeGreaterThan(0.6);
  });

  it('v1 (no prediction) is late by about one reaction time, which is why v2 exists', () => {
    const v1 = alertError({}, false);
    const v2 = alertError({}, true);
    expect(v1.err).toBeGreaterThan(REACTION * 0.8);
    expect(v1.err).toBeLessThan(REACTION * 1.3);
    expect(v1.levelMm).toBeGreaterThan(5);
    expect(Math.abs(v2.levelMm)).toBeLessThan(Math.abs(v1.levelMm) / 4);
  });

  it('teach mode never says stop and reports the final pitch', () => {
    const s = synthPour({ endGapM: 0.015 });
    const e = runEngine(s.samples, engineOptions(s.sampleRate, { targetHz: null }));
    expect(stopOf(e.events)).toBeUndefined();
    const r = endOf(e.events)!.result;
    const trueFinal = s.hzAt(s.options.pourEndSec - 0.2)!;
    expect(r.finalHz).not.toBeNull();
    expect(Math.abs(r.finalHz! / trueFinal - 1)).toBeLessThan(0.06);
    expect(r.startHz).not.toBeNull();
    expect(Math.abs(r.startHz! / s.hzAt(s.options.pourStartSec + 0.3)! - 1)).toBeLessThan(0.06);
  });

  it('a taught target from one pour stops the next pour close to that level', () => {
    const teach = synthPour({ endGapM: 0.018, seed: 11 });
    const taught = endOf(runEngine(teach.samples, engineOptions(teach.sampleRate, { targetHz: null })).events)!.result.finalHz!;
    const pour = synthPour({ seed: 12 });
    const e = runEngine(pour.samples, engineOptions(pour.sampleRate, { targetHz: taught }));
    const stop = stopOf(e.events)!;
    // Where the level would be if the person stopped exactly one reaction time later.
    const gapAfterReaction = pour.gapAt(stop.t + REACTION);
    expect(Math.abs(gapAfterReaction - 0.018)).toBeLessThan(0.004);
  });

  it('measures the person\'s real reaction time from when the pouring sound stops', () => {
    const s = synthPour({});
    const e = runEngine(s.samples, engineOptions(s.sampleRate));
    const r = endOf(e.events)!.result;
    expect(r.observedReactionSec).toBeCloseTo(r.pourEndT - r.stopT!, 6);
    expect(r.pourEndT).toBeCloseTo(s.options.pourEndSec, 1);
  });

  it('keeps warning if pouring continues after stop', () => {
    const { engine } = alertError({});
    expect(engine.events.some((e) => e.type === 'stillPouring')).toBe(true);
  });

  it('a pause before the alert does not end the pour: the stop still comes at the right level', () => {
    const o: Partial<SynthOptions> = { pauses: [{ atSec: 3.2, durSec: 1.2 }], pourEndSec: 8.7, durationSec: 10 };
    const { levelMm, engine } = alertError(o, true);
    const types = engine.events.map((e) => e.type);
    expect(types).toContain('pause');
    expect(types).toContain('resume');
    expect(types.filter((x) => x === 'pourEnd')).toHaveLength(1);
    expect(Number.isFinite(levelMm)).toBe(true);
    expect(Math.abs(levelMm)).toBeLessThan(3);
  });

  it('without the resume grace, the same pause would end the pour and no stop would be said', () => {
    const s = synthPour({ pauses: [{ atSec: 3.2, durSec: 1.2 }], pourEndSec: 8.7, durationSec: 10 });
    const e = runEngine(s.samples, engineOptions(s.sampleRate, { resumeGraceSec: 0 }));
    expect(stopOf(e.events)).toBeUndefined();
    expect(endOf(e.events)!.result.pourEndT).toBeLessThan(3.5);
  });

  it('a pour that really ends early is reported at its real end time once the grace runs out', () => {
    const s = synthPour({ endGapM: 0.04, pourEndSec: 5, durationSec: 9.5 });
    const e = runEngine(s.samples, engineOptions(s.sampleRate));
    const end = endOf(e.events)!;
    expect(stopOf(e.events)).toBeUndefined();
    expect(end.result.pourEndT).toBeCloseTo(5, 1);
    // Reported during the recording (grace ran out), not only when the recording stopped.
    expect(e.events.some((x) => x.type === 'pause')).toBe(true);
  });

  it('still says stop if the cup tone fades out shortly before the alert', () => {
    const base = synthPour({});
    const ideal = trueCrossing(base, TARGET)! - REACTION;
    const { levelMm, engine } = alertError({ resonanceFadeAtSec: ideal - 0.6 }, true);
    const stop = stopOf(engine.events);
    expect(stop).toBeDefined();
    expect(Math.abs(levelMm)).toBeLessThan(4);
  });

  it('does not repeat the alert when the person stopped in time', () => {
    // Find when the alert comes, then make a pour that ends 0.7 s after it at the same fill rate.
    const first = alertError({}, true);
    const stopT = stopOf(first.engine.events)!.t;
    const d = first.synth.options;
    const rate = (d.startGapM - d.endGapM) / (d.pourEndSec - d.pourStartSec);
    const pourEndSec = stopT + 0.7;
    const s = synthPour({ pourEndSec, endGapM: d.startGapM - rate * (pourEndSec - d.pourStartSec), durationSec: pourEndSec + 2 });
    const e = runEngine(s.samples, engineOptions(s.sampleRate));
    const types = e.events.map((x) => x.type);
    expect(types).toContain('stop');
    expect(types).not.toContain('stillPouring');
    expect(endOf(e.events)!.result.observedReactionSec!).toBeCloseTo(0.7, 1);
  });

  it('reports noPour when nothing happens', () => {
    const sr = 16000;
    const quiet = new Float32Array(sr * 4).map((_, i) => Math.sin(i) * 0.001);
    const e = runEngine(quiet, engineOptions(sr, { noPourSec: 2 }));
    const types = e.events.map((x) => x.type);
    expect(types).toContain('calibrated');
    expect(types).toContain('noPour');
    expect(types).not.toContain('pourStart');
  });

  it('runs faster than real time by a wide margin', () => {
    const s = synthPour({});
    const t0 = performance.now();
    runEngine(s.samples, engineOptions(s.sampleRate));
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(s.options.durationSec * 1000 * 0.25);
  });
});
