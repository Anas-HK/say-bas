import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeWav } from '../../src/audio/wav';
import { PourEngine } from '../../src/engine/engine';
import { engineOptions, runEngine } from '../../tools/run-engine';

const demo = decodeWav(readFileSync('public/demo/pour.wav'));
const meta = JSON.parse(readFileSync('public/demo/demo.json', 'utf8')) as { targetHz: number };

describe('Sample rates and interfering sounds', () => {
  it('keeps the recorded alert consistent across input rates and uneven chunks', () => {
    const stops = [32000, 44100, 48000].map(rate => {
      const samples = Float32Array.from({ length: Math.floor(rate * demo.samples.length / demo.sampleRate) }, (_, i) => {
        const pos = i * demo.sampleRate / rate;
        const k = Math.floor(pos);
        const x = demo.samples[k];
        return x + ((demo.samples[k + 1] ?? x) - x) * (pos - k);
      });
      const engine = new PourEngine(engineOptions(rate, { targetHz: meta.targetHz }));
      for (let i = 0; i < samples.length; i += 731) engine.push(samples.subarray(i, i + 731));
      const stop = engine.events.find(e => e.type === 'stop');
      expect(stop?.by).toBe('predict');
      return stop!.t;
    });
    expect(Math.max(...stops) - Math.min(...stops)).toBeLessThan(0.1);
  });

  it.each([0, 1, 2, 3, 4, 5, 6, 7])('does not issue a stop on synthetic broadband noise, seed %i', seed => {
    let state = 234 + seed;
    const samples = Float32Array.from({ length: 48000 * 8 }, (_, i) => {
      if (i < 48000) return 0;
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      return (state / 4294967296 - 0.5) * 0.2;
    });
    const engine = runEngine(samples, engineOptions(48000));
    expect(engine.events.some(e => e.type === 'pourStart')).toBe(true);
    expect(engine.events.some(e => e.type === 'stop')).toBe(false);
  });

  it.each([1250, 3200])('ignores a new stationary %i Hz tone after calibration', hz => {
    const samples = Float32Array.from({ length: 48000 * 5 }, (_, i) =>
      i < 48000 ? 0 : 0.25 * Math.sin(2 * Math.PI * hz * i / 48000));
    const engine = runEngine(samples, engineOptions(48000));
    expect(engine.events.some(e => e.type === 'stop')).toBe(false);
  });
});
