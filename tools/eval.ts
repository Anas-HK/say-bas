/**
 * Say Bas evaluation harness.  Usage:  npm run eval  [-- --plot]
 *
 * REAL recordings:   data/pours/*.wav described in data/pours/ground-truth.csv
 * SYNTHETIC pours:   data/synthetic/*.wav with exact truth in *.json (labelled synthetic everywhere)
 *
 * For every recording it reports:
 *  1. Tracking: how much of the pour the cup tone was followed.
 *  2. Physics check (real only): the level implied by the final pitch vs the ruler measurement.
 *  3. Alert timing for v1 (say stop when the target pitch is reached) and v2 (predict the crossing
 *     and say stop one reaction time early). Error = alert time - (crossing time - reaction time).
 *     Positive = late. For synthetic pours the crossing time is exact. For real pours it comes
 *     from a non-causal smoothed fit of the whole pitch track (see docs/EVALUATION.md for what
 *     that does and does not prove).
 * Results are written between the EVAL markers in docs/EVALUATION.md, and with --plot to
 * eval/report.html.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { decodeWav } from '../src/audio/wav';
import type { EngineEvent, PourResult } from '../src/engine/engine';
import { DEFAULT_TARGET_HZ, SPEED_OF_SOUND_20C, gapFromHz } from '../src/engine/physics';
import { engineOptions, runEngine } from './run-engine';

const REACTION = 0.6;
const C = SPEED_OF_SOUND_20C;
const leff = (hz: number) => C / (4 * hz);

interface TruthRow {
  file: string;
  cup: string;
  diameterCm: number | null;
  temp: string;
  room: string;
  role: 'teach' | 'test';
  finalGapCm: number | null;
  tester: string;
  notes: string;
}

interface Track {
  t: number[];
  hz: number[];
}

interface TimingResult {
  version: 'v1' | 'v2';
  targetHz: number;
  targetKind: string;
  crossing: number | null;
  alert: number | null;
  errorMs: number | null;
  levelErrorMm: number | null;
}

interface FileReport {
  name: string;
  synthetic: boolean;
  cup: string;
  temp: string;
  room: string;
  role: string;
  durationSec: number;
  pour: PourResult | null;
  track: Track;
  smooth: (t: number) => number | null;
  coverage: number;
  physics: { predictedGapCm: number; rulerGapCm: number; errorCm: number } | null;
  timings: TimingResult[];
}

// ---------- helpers ----------

function parseCsv(text: string): Record<string, string>[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith('#'));
  if (lines.length === 0) return [];
  const split = (l: string) => {
    const out: string[] = [];
    let cur = '';
    let q = false;
    for (let i = 0; i < l.length; i++) {
      const ch = l[i];
      if (q) {
        if (ch === '"' && l[i + 1] === '"') {
          cur += '"';
          i++;
        } else if (ch === '"') q = false;
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',') {
        out.push(cur);
        cur = '';
      } else cur += ch;
    }
    out.push(cur);
    return out.map((s) => s.trim());
  };
  const head = split(lines[0]);
  return lines.slice(1).map((l) => {
    const cells = split(l);
    return Object.fromEntries(head.map((h, i) => [h, cells[i] ?? '']));
  });
}

const num = (s: string | undefined) => {
  const v = parseFloat(s ?? '');
  return Number.isFinite(v) ? v : null;
};

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Non-causal smoothing: local robust line fit in effective-length space, +/-0.35 s around t. */
function smoother(track: Track): (t: number) => number | null {
  return (t: number) => {
    const idx: number[] = [];
    for (let i = 0; i < track.t.length; i++) if (Math.abs(track.t[i] - t) <= 0.35) idx.push(i);
    if (idx.length < 6) return null;
    const ts = idx.map((i) => track.t[i] - t);
    const ls = idx.map((i) => leff(track.hz[i]));
    const fit = (w: number[]) => {
      let sw = 0, st = 0, sl = 0;
      for (let k = 0; k < ts.length; k++) {
        sw += w[k];
        st += w[k] * ts[k];
        sl += w[k] * ls[k];
      }
      const tm = st / sw, lm = sl / sw;
      let num_ = 0, den = 0;
      for (let k = 0; k < ts.length; k++) {
        num_ += w[k] * (ts[k] - tm) * (ls[k] - lm);
        den += w[k] * (ts[k] - tm) ** 2;
      }
      const b = den > 0 ? num_ / den : 0;
      return { a: lm - b * tm, b };
    };
    let f = fit(ts.map(() => 1));
    const res = ts.map((x, k) => Math.abs(ls[k] - (f.a + f.b * x)));
    const mad = (median(res) ?? 0) * 1.4826;
    f = fit(res.map((r) => (r <= Math.max(3 * mad, 0.0015) ? 1 : 0.01)));
    return f.a;
  };
}

/** Slope of the smoothed effective length (m/s) at t. */
function slopeAt(sm: (t: number) => number | null, t: number): number | null {
  const a = sm(t - 0.05);
  const b = sm(t + 0.05);
  return a !== null && b !== null ? (b - a) / 0.1 : null;
}

function crossingFromSmooth(sm: (t: number) => number | null, track: Track, targetHz: number): number | null {
  if (!track.t.length) return null;
  const target = leff(targetHz);
  for (let t = track.t[0] + 0.3; t <= track.t[track.t.length - 1]; t += 0.005) {
    const l = sm(t);
    if (l !== null && l <= target) return t;
  }
  return null;
}

function stopOf(events: EngineEvent[]) {
  return events.find((e): e is Extract<EngineEvent, { type: 'stop' }> => e.type === 'stop') ?? null;
}
function endOf(events: EngineEvent[]) {
  return events.find((e): e is Extract<EngineEvent, { type: 'pourEnd' }> => e.type === 'pourEnd') ?? null;
}

function timing(samples: Float32Array, sr: number, targetHz: number, kind: string, crossing: number | null, slope: (t: number) => number | null): TimingResult[] {
  return (['v1', 'v2'] as const).map((version) => {
    const e = runEngine(samples, engineOptions(sr, { targetHz, predictive: version === 'v2', reactionSec: REACTION }));
    const stop = stopOf(e.events);
    const alert = stop?.t ?? null;
    let errorMs: number | null = null;
    let levelErrorMm: number | null = null;
    if (alert !== null && crossing !== null) {
      const err = alert - (crossing - REACTION);
      errorMs = err * 1000;
      const s = slope(crossing);
      // Gap shrinks at -slope m/s; a late alert leaves the level higher (less gap) by err * fill rate.
      if (s !== null) levelErrorMm = err * -s * 1000;
    }
    return { version, targetHz, targetKind: kind, crossing, alert, errorMs, levelErrorMm };
  });
}

function analyse(path: string, synthetic: boolean, meta: Partial<TruthRow>, trueSeries?: [number, number][]): Omit<FileReport, 'timings'> & { samples: Float32Array; sr: number } {
  const wav = decodeWav(new Uint8Array(readFileSync(path)));
  const e = runEngine(wav.samples, engineOptions(wav.sampleRate, { targetHz: null }));
  const pour = endOf(e.events)?.result ?? null;
  const track: Track = { t: e.trackHistory.map((p) => p.t), hz: e.trackHistory.map((p) => p.hz) };
  let smooth = smoother(track);
  if (trueSeries) {
    // Synthetic: the truth is known exactly.
    const ts = trueSeries.map((p) => p[0]);
    smooth = (t: number) => {
      if (t < ts[0] || t > ts[ts.length - 1]) return null;
      const i = Math.min(ts.length - 1, Math.max(0, Math.round((t - ts[0]) / 0.01)));
      return leff(trueSeries[i][1]);
    };
  }
  let physics: FileReport['physics'] = null;
  if (!synthetic && pour?.finalHz && meta.finalGapCm !== null && meta.finalGapCm !== undefined && meta.diameterCm) {
    const predictedGapCm = gapFromHz(pour.finalHz, meta.diameterCm / 200) * 100;
    physics = { predictedGapCm, rulerGapCm: meta.finalGapCm, errorCm: predictedGapCm - meta.finalGapCm };
  }
  return {
    name: basename(path),
    synthetic,
    cup: meta.cup ?? '',
    temp: meta.temp ?? '',
    room: meta.room ?? '',
    role: meta.role ?? 'test',
    durationSec: wav.samples.length / wav.sampleRate,
    pour,
    track,
    smooth,
    coverage: pour?.trackCoverage ?? 0,
    physics,
    samples: wav.samples,
    sr: wav.sampleRate,
  };
}

// ---------- run ----------

const reports: FileReport[] = [];

// Synthetic
const synDir = 'data/synthetic';
if (existsSync(synDir)) {
  for (const f of readdirSync(synDir).filter((x) => x.endsWith('.wav')).sort()) {
    const truth = JSON.parse(readFileSync(join(synDir, f.replace(/\.wav$/, '.json')), 'utf8')) as { trueHzSeries: [number, number][] };
    const a = analyse(join(synDir, f), true, { cup: 'synthetic', temp: '-', room: '-', role: 'test' }, truth.trueHzSeries);
    const crossing = crossingFromSmooth(a.smooth, { t: truth.trueHzSeries.map((p) => p[0]), hz: truth.trueHzSeries.map((p) => p[1]) }, DEFAULT_TARGET_HZ);
    const timings = timing(a.samples, a.sr, DEFAULT_TARGET_HZ, 'default', crossing, (t) => slopeAt(a.smooth, t));
    reports.push({ ...a, timings });
  }
}

// Real
const realDir = 'data/pours';
const csvPath = join(realDir, 'ground-truth.csv');
const realRows: TruthRow[] = existsSync(csvPath)
  ? parseCsv(readFileSync(csvPath, 'utf8')).map((r) => ({
      file: r.file,
      cup: r.cup,
      diameterCm: num(r.cup_diameter_cm),
      temp: r.temp,
      room: r.room,
      role: r.role === 'teach' ? 'teach' : 'test',
      finalGapCm: num(r.final_gap_cm),
      tester: r.tester,
      notes: r.notes,
    }))
  : [];
const realAnalysed = realRows
  .filter((r) => r.file && existsSync(join(realDir, r.file)))
  .map((r) => ({ row: r, a: analyse(join(realDir, r.file), false, r) }));
// Taught targets: per cup, median final pitch of its teach recordings.
const taught = new Map<string, number>();
for (const cup of new Set(realAnalysed.map((x) => x.row.cup))) {
  const hz = realAnalysed.filter((x) => x.row.cup === cup && x.row.role === 'teach').map((x) => x.a.pour?.finalHz).filter((v): v is number => !!v);
  const m = median(hz);
  if (m) taught.set(cup, m);
}
for (const { row, a } of realAnalysed) {
  const timings: TimingResult[] = [];
  if (row.role === 'test') {
    const targets: [number, string][] = [[DEFAULT_TARGET_HZ, 'default']];
    const t = taught.get(row.cup);
    if (t) targets.push([t, 'taught']);
    for (const [hz, kind] of targets) {
      const crossing = crossingFromSmooth(a.smooth, a.track, hz);
      timings.push(...timing(a.samples, a.sr, hz, kind, crossing, (tt) => slopeAt(a.smooth, tt)));
    }
  }
  reports.push({ ...a, timings });
}
const missing = realRows.filter((r) => r.file && !existsSync(join(realDir, r.file))).map((r) => r.file);

// ---------- report ----------

const f1 = (x: number | null | undefined, d = 1) => (x === null || x === undefined || !Number.isFinite(x) ? '–' : x.toFixed(d));
const f0 = (x: number | null | undefined) => f1(x, 0);

function summary(rs: FileReport[], version: 'v1' | 'v2', kind: string) {
  const ts = rs.flatMap((r) => r.timings.filter((t) => t.version === version && t.targetKind === kind));
  const errs = ts.map((t) => t.errorMs).filter((x): x is number => x !== null);
  const lvl = ts.map((t) => t.levelErrorMm).filter((x): x is number => x !== null);
  const missed = ts.filter((t) => t.crossing !== null && t.alert === null).length;
  const early = ts.filter((t) => t.crossing === null && t.alert !== null).length;
  const absMed = median(errs.map(Math.abs));
  const within = errs.filter((e) => Math.abs(e) <= 150).length;
  return { n: ts.length, scored: errs.length, medErr: median(errs), absMed, within, medLvl: median(lvl), absLvl: median(lvl.map(Math.abs)), missed, early };
}

function section(title: string, rs: FileReport[], kinds: string[]): string {
  if (!rs.length) return `### ${title}\n\nNo recordings yet.\n`;
  let md = `### ${title}\n\n`;
  md += `Recordings: ${rs.length}. Median share of each pour where the cup tone was tracked: ${f0((median(rs.map((r) => r.coverage)) ?? 0) * 100)}%.\n\n`;
  md += '| Version | Target | Pours scored | Median timing error (ms, + = late) | Median abs. error (ms) | Within ±150 ms | Median level error (mm, + = too full) | Missed stops | Stops with no crossing |\n|---|---|---|---|---|---|---|---|---|\n';
  for (const kind of kinds) {
    for (const v of ['v1', 'v2'] as const) {
      const s = summary(rs, v, kind);
      if (!s.n) continue;
      md += `| ${v} | ${kind} | ${s.scored} of ${s.n} | ${f0(s.medErr)} | ${f0(s.absMed)} | ${s.within} | ${f1(s.medLvl)} | ${s.missed} | ${s.early} |\n`;
    }
  }
  md += '\n<details><summary>Per recording</summary>\n\n| File | Cup | Water | Room | Role | Tracked | Final pitch (Hz) | Reached stop level at (s) | v1 error (ms) | v2 error (ms) | v2 level error (mm) |\n|---|---|---|---|---|---|---|---|---|---|---|\n';
  for (const r of rs) {
    const pick = (v: string) => r.timings.find((t) => t.version === v && t.targetKind === (r.timings.some((x) => x.targetKind === 'taught') ? 'taught' : 'default'));
    md += `| ${r.name} | ${r.cup} | ${r.temp} | ${r.room} | ${r.role} | ${f0(r.coverage * 100)}% | ${f0(r.pour?.finalHz)} | ${f1(pick('v2')?.crossing, 2)} | ${f0(pick('v1')?.errorMs)} | ${f0(pick('v2')?.errorMs)} | ${f1(pick('v2')?.levelErrorMm)} |\n`;
  }
  md += '\n</details>\n';
  return md;
}

const syn = reports.filter((r) => r.synthetic);
const real = reports.filter((r) => !r.synthetic);
const phys = real.filter((r) => r.physics);
let md = `_Generated by \`npm run eval\` on ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC. Reaction time used: ${REACTION} s. Default stop pitch: ${DEFAULT_TARGET_HZ} Hz._\n\n`;
md += section('Real recordings', real, ['taught', 'default']);
if (missing.length) md += `\nListed in ground-truth.csv but not found: ${missing.join(', ')}\n`;
md += '\n#### Physics check (real recordings with a ruler measurement)\n\n';
if (phys.length) {
  const errs = phys.map((r) => r.physics!.errorCm);
  md += `Recordings: ${phys.length}. Median error of the gap implied by the final pitch vs the ruler: ${f1(median(errs), 2)} cm (median absolute ${f1(median(errs.map(Math.abs)), 2)} cm).\n\n| File | Cup | Final pitch (Hz) | Gap from pitch (cm) | Ruler gap (cm) | Error (cm) |\n|---|---|---|---|---|---|\n`;
  for (const r of phys) md += `| ${r.name} | ${r.cup} | ${f0(r.pour?.finalHz)} | ${f1(r.physics!.predictedGapCm, 2)} | ${f1(r.physics!.rulerGapCm, 2)} | ${f1(r.physics!.errorCm, 2)} |\n`;
} else md += 'No ruler measurements yet.\n';
md += '\n' + section('SYNTHETIC pours (generated by tools/synth.ts, not real audio)', syn, ['default']);

const docPath = 'docs/EVALUATION.md';
const doc = readFileSync(docPath, 'utf8');
const start = '<!-- EVAL:START -->';
const end = '<!-- EVAL:END -->';
if (!doc.includes(start) || !doc.includes(end)) throw new Error(`${docPath} is missing the EVAL markers`);
writeFileSync(docPath, doc.slice(0, doc.indexOf(start) + start.length) + '\n' + md + '\n' + doc.slice(doc.indexOf(end)));
console.log(md);
console.log(`Updated ${docPath}`);

// ---------- optional HTML plot report ----------
if (process.argv.includes('--plot')) {
  mkdirSync('eval', { recursive: true });
  const plots = reports.map((r) => {
    const W = 760, H = 240, pad = 36;
    const tmax = Math.max(r.durationSec, 1);
    const x = (t: number) => pad + (t / tmax) * (W - 2 * pad);
    const lo = 300, hi = 4000;
    const y = (hz: number) => H - pad - (Math.log(hz / lo) / Math.log(hi / lo)) * (H - 2 * pad);
    const dots = r.track.t.map((t, i) => `<circle cx="${x(t).toFixed(1)}" cy="${y(r.track.hz[i]).toFixed(1)}" r="1.6" fill="#7ee0a1"/>`).join('');
    let sm = '';
    for (let t = 0; t <= tmax; t += 0.02) {
      const l = r.smooth(t);
      if (l !== null) sm += `${sm ? 'L' : 'M'}${x(t).toFixed(1)},${y(C / (4 * l)).toFixed(1)}`;
    }
    const marks = r.timings
      .map((t) => {
        const col = t.version === 'v1' ? '#ff8a80' : '#ffb627';
        const ty = y(t.targetHz);
        return `<line x1="${pad}" x2="${W - pad}" y1="${ty}" y2="${ty}" stroke="#ffb627" stroke-dasharray="4 4" opacity="0.5"/>` +
          (t.alert !== null ? `<line x1="${x(t.alert)}" x2="${x(t.alert)}" y1="${pad}" y2="${H - pad}" stroke="${col}" stroke-width="2"/><text x="${x(t.alert) + 3}" y="${pad + (t.version === 'v1' ? 10 : 22)}" fill="${col}" font-size="11">${t.version} ${t.targetKind}</text>` : '') +
          (t.crossing !== null ? `<line x1="${x(t.crossing)}" x2="${x(t.crossing)}" y1="${pad}" y2="${H - pad}" stroke="#9fd3ff" stroke-dasharray="2 3"/>` : '');
      })
      .join('');
    return `<section><h3>${r.synthetic ? 'SYNTHETIC: ' : ''}${r.name}</h3><p>${r.cup} ${r.temp} ${r.room} ${r.role} · tracked ${f0(r.coverage * 100)}%</p><svg viewBox="0 0 ${W} ${H}" width="100%"><rect width="${W}" height="${H}" fill="#120c09"/>${dots}<path d="${sm}" fill="none" stroke="#fff7ea" stroke-width="1.5"/>${marks}</svg></section>`;
  });
  writeFileSync(
    'eval/report.html',
    `<!doctype html><meta charset="utf-8"><title>Say Bas evaluation</title><style>body{background:#17110d;color:#fff7ea;font-family:system-ui;max-width:820px;margin:auto;padding:1rem}h3{margin-bottom:0}p{color:#dccbb4;margin-top:.2rem}</style><h1>Say Bas evaluation plots</h1><p>Green: tracked cup tone. White: smoothed / true curve. Blue dotted: crossing of the stop level. Red: v1 alert. Amber: v2 alert. Dashed amber: stop pitch.</p>${plots.join('')}`,
  );
  console.log('Wrote eval/report.html');
}
