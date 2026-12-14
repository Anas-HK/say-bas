import { describe, expect, it } from 'vitest';
import { decodeWav, encodeWav } from '../../src/audio/wav';
import { DEFAULT_TARGET_HZ, effectiveLength, gapFromHz, resonanceHz, speedOfSound } from '../../src/engine/physics';

describe('physics', () => {
  it('matches the worked examples for a 4 cm radius mug', () => {
    expect(resonanceHz(0.025, 0.04)).toBeCloseTo(1750, -1);
    expect(resonanceHz(0.015, 0.04)).toBeCloseTo(2199, -1);
  });

  it('inverts cleanly', () => {
    const hz = resonanceHz(0.031, 0.035);
    expect(gapFromHz(hz, 0.035)).toBeCloseTo(0.031, 6);
    expect(effectiveLength(hz)).toBeCloseTo(0.031 + 0.6 * 0.035, 6);
  });

  it('pitch rises as the gap shrinks, fastest near the rim', () => {
    const r = 0.04;
    const far = resonanceHz(0.06, r) - resonanceHz(0.07, r);
    const near = resonanceHz(0.01, r) - resonanceHz(0.02, r);
    expect(far).toBeGreaterThan(0);
    expect(near).toBeGreaterThan(far * 3);
  });

  it('default target sits about 2 cm below the rim of a typical mug', () => {
    const gapCm = gapFromHz(DEFAULT_TARGET_HZ, 0.04) * 100;
    expect(gapCm).toBeGreaterThan(1.8);
    expect(gapCm).toBeLessThan(2.6);
  });

  it('warmer air raises the speed of sound', () => {
    expect(speedOfSound(20)).toBeCloseTo(343.4, 0);
    expect(speedOfSound(60)).toBeGreaterThan(speedOfSound(20));
  });
});

describe('WAV', () => {
  it('round-trips 16-bit mono within quantisation error', () => {
    const sr = 16000;
    const x = new Float32Array(1000).map((_, i) => 0.8 * Math.sin(i / 7));
    const bytes = encodeWav(x, sr);
    expect(bytes.byteLength).toBe(44 + 2000);
    const back = decodeWav(bytes);
    expect(back.sampleRate).toBe(sr);
    expect(back.channels).toBe(1);
    expect(back.samples.length).toBe(1000);
    for (let i = 0; i < 1000; i++) expect(Math.abs(back.samples[i] - x[i])).toBeLessThan(1 / 16000);
  });

  it('clips out-of-range samples instead of wrapping', () => {
    const back = decodeWav(encodeWav([2, -2], 8000));
    expect(back.samples[0]).toBeCloseTo(1, 3);
    expect(back.samples[1]).toBeCloseTo(-1, 3);
  });

  it('decodes stereo by averaging channels', () => {
    const sr = 8000;
    const buf = new ArrayBuffer(44 + 8);
    const v = new DataView(buf);
    const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    str(0, 'RIFF');
    v.setUint32(4, 44, true);
    str(8, 'WAVE');
    str(12, 'fmt ');
    v.setUint32(16, 16, true);
    v.setUint16(20, 1, true);
    v.setUint16(22, 2, true);
    v.setUint32(24, sr, true);
    v.setUint32(28, sr * 4, true);
    v.setUint16(32, 4, true);
    v.setUint16(34, 16, true);
    str(36, 'data');
    v.setUint32(40, 8, true);
    v.setInt16(44, 16384, true);
    v.setInt16(46, 0, true);
    v.setInt16(48, -16384, true);
    v.setInt16(50, -16384, true);
    const d = decodeWav(new Uint8Array(buf));
    expect(d.channels).toBe(2);
    expect(Array.from(d.samples)).toEqual([0.25, -0.5]);
  });

  it('rejects files that are not WAV', () => {
    expect(() => decodeWav(new Uint8Array(64))).toThrow();
  });
});
