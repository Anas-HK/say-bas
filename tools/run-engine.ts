import { PourEngine, type EngineOptions } from '../src/engine/engine';
import { RESUME_GRACE_SEC } from '../src/engine/timing';

/** Runs the engine over a whole recording in 128-sample chunks, like an AudioWorklet would deliver them. */
export function runEngine(samples: Float32Array, options: EngineOptions): PourEngine {
  const engine = new PourEngine(options);
  for (let i = 0; i < samples.length; i += 128) engine.push(samples.subarray(i, i + 128));
  engine.finish();
  return engine;
}

export function engineOptions(sampleRate: number, overrides: Partial<EngineOptions> = {}): EngineOptions {
  return {
    sampleRate,
    targetHz: 1850,
    reactionSec: 0.6,
    nearSec: 2,
    predictive: true,
    sensitivity: 'normal',
    // Same as the app (src/app/session.ts), so tests and evaluation see what a user would.
    resumeGraceSec: RESUME_GRACE_SEC,
    ...overrides,
  };
}
