import { describe, expect, it } from 'vitest';
import { FFT, naiveDftPower } from '../../src/engine/fft';
import { Framer, SpectrumAnalyzer, fftSizeFor, hannWindow } from '../../src/engine/spectrum';

function sine(n: number, hz: number, sr: number, amp = 0.5, phase = 0): Float64Array {
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = amp * Math.sin((2 * Math.PI * hz * i) / sr + phase);
  return out;
}

function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

describe('FFT', () => {
  it('matches a naive DFT on random input', () => {
    const rand = seeded(7);
    const x = Array.from({ length: 64 }, () => rand() * 2 - 1);
    const fast = new FFT(64).power(x, new Float64Array(33));
    const slow = naiveDftPower(x);
    for (let k = 0; k <= 32; k++) expect(fast[k]).toBeCloseTo(slow[k], 6);
  });

  it('rejects sizes that are not powers of two', () => {
    expect(() => new FFT(100)).toThrow();
  });

  it('puts a bin-centred sine in the right bin', () => {
    const n = 1024;
    const sr = 16000;
    const hz = (sr / n) * 40;
    const p = new FFT(n).power(sine(n, hz, sr), new Float64Array(n / 2 + 1));
    let best = 0;
    for (let k = 1; k < p.length; k++) if (p[k] > p[best]) best = k;
    expect(best).toBe(40);
  });
});

describe('Spectrum analysis', () => {
  it('chooses ~40 ms frames for common sample rates', () => {
    expect(fftSizeFor(48000)).toBe(2048);
    expect(fftSizeFor(44100)).toBe(2048);
    expect(fftSizeFor(16000)).toBe(1024);
  });

  it('Hann window is symmetric and zero at the ends', () => {
    const w = hannWindow(9);
    expect(w[0]).toBeCloseTo(0);
    expect(w[8]).toBeCloseTo(0);
    expect(w[4]).toBeCloseTo(1);
    expect(w[2]).toBeCloseTo(w[6]);
  });

  it.each([440, 1234.5, 1850, 3100])('finds a %f Hz sine in noise within one bin', (hz) => {
    const sr = 48000;
    const n = fftSizeFor(sr);
    const a = new SpectrumAnalyzer(n, sr);
    const rand = seeded(hz);
    const frame = sine(n, hz, sr, 0.1).map((v) => v + (rand() - 0.5) * 0.05);
    a.analyse(frame);
    const peaks = a.peaks(300, 4000, 5);
    expect(peaks.length).toBeGreaterThan(0);
    expect(Math.abs(peaks[0].hz - hz)).toBeLessThan(a.binHz);
  });

  it('reads a full-scale sine at about 0 dB', () => {
    const sr = 48000;
    const n = 2048;
    const a = new SpectrumAnalyzer(n, sr);
    a.analyse(sine(n, (sr / n) * 100, sr, 1));
    expect(a.db[100]).toBeGreaterThan(-1.5);
    expect(a.db[100]).toBeLessThan(1.5);
  });

  it('follows a rising chirp frame by frame', () => {
    const sr = 48000;
    const n = 2048;
    const hop = 512;
    const dur = 2;
    const f0 = 800;
    const f1 = 2400;
    const total = sr * dur;
    const sig = new Float64Array(total);
    let phase = 0;
    for (let i = 0; i < total; i++) {
      const f = f0 + ((f1 - f0) * i) / total;
      phase += (2 * Math.PI * f) / sr;
      sig[i] = 0.3 * Math.sin(phase);
    }
    const a = new SpectrumAnalyzer(n, sr, hop, 0.0001);
    const framer = new Framer(n, hop, sr);
    const errors: number[] = [];
    framer.push(sig, (frame, t) => {
      a.analyse(frame);
      const p = a.peaks(300, 4000, 3)[0];
      const truth = f0 + ((f1 - f0) * t) / dur;
      if (p) errors.push(Math.abs(p.hz - truth));
    });
    errors.sort((x, y) => x - y);
    expect(errors.length).toBeGreaterThan(150);
    expect(errors[Math.floor(errors.length / 2)]).toBeLessThan(a.binHz);
  });
});

describe('Framer', () => {
  it('emits a frame every hop once full, timestamped at the frame centre', () => {
    const f = new Framer(8, 4, 100);
    const times: number[] = [];
    const firsts: number[] = [];
    const data = Array.from({ length: 20 }, (_, i) => i);
    // Push in uneven chunks to check the ring buffer.
    f.push(data.slice(0, 3), (fr, t) => (times.push(t), firsts.push(fr[0])));
    f.push(data.slice(3, 13), (fr, t) => (times.push(t), firsts.push(fr[0])));
    f.push(data.slice(13), (fr, t) => (times.push(t), firsts.push(fr[0])));
    expect(firsts).toEqual([0, 4, 8, 12]);
    expect(times).toEqual([0.04, 0.08, 0.12, 0.16]);
  });
});
