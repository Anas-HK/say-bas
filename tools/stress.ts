/**
 * Say Bas stress tests on SYNTHETIC pours (tools/synth.ts).  Usage:  npm run stress
 *
 * Three situations that broke or nearly broke earlier versions of the engine:
 *  1. The cup tone fades shortly before the stop level (a wide cup near the rim): is stop still said, and how late?
 *  2. The person pauses mid-pour and carries on: is the stop still said at the right level?
 *  3. The person stops in time: does the app wrongly repeat "STOP POURING"?
 * Synthetic data only: this checks the logic, not real cups.
 *
 * `npm run stress -- --before` runs the same tests on the engine as it was before the
 * 15 December 2026 audit (tools/before-audit/), to show what the audit changed. It only prints.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { PourEngine, type EngineEvent, type EngineOptions } from '../src/engine/engine';
import { PourEngine as BeforeAuditEngine } from './before-audit/engine';
import { engineOptions } from './run-engine';
import { synthPour, trueCrossing, type SynthOptions } from './synth';

const BEFORE = process.argv.includes('--before');

/** Runs a whole recording through the current engine, or the pre-audit one with --before. */
function runEngine(samples: Float32Array, options: EngineOptions): { events: EngineEvent[] } {
  const engine = BEFORE ? new BeforeAuditEngine(options) : new PourEngine(options);
  for (let i = 0; i < samples.length; i += 128) engine.push(samples.subarray(i, i + 128));
  engine.finish();
  return { events: engine.events as EngineEvent[] };
}

const TARGET = 1850;
const REACTION = 0.6;
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];

type Stop = Extract<EngineEvent, { type: 'stop' }>;
const stopOf = (ev: EngineEvent[]) => ev.find((e): e is Stop => e.type === 'stop');

/** Level error in mm if the person stops one reaction time after the alert (+ = too full), or null if no stop. */
function levelErrorMm(o: Partial<SynthOptions>): number | null {
  const s = synthPour(o);
  const e = runEngine(s.samples, engineOptions(s.sampleRate, { targetHz: TARGET, reactionSec: REACTION }));
  const stop = stopOf(e.events);
  const crossing = trueCrossing(s, TARGET);
  if (!stop || crossing === null) return null;
  // Gap at the moment the person would have stopped, compared with the gap at the stop level.
  return (s.gapAt(crossing) - s.gapAt(stop.t + REACTION)) * 1000;
}

function summarise(name: string, errs: (number | null)[]): string {
  const got = errs.filter((x): x is number => x !== null).sort((a, b) => a - b);
  const missed = errs.length - got.length;
  const med = got.length ? got[Math.floor(got.length / 2)] : NaN;
  const worstLate = got.length ? Math.max(...got) : NaN;
  const worstEarly = got.length ? Math.min(...got) : NaN;
  const over4 = got.filter((x) => x > 4).length;
  const f = (x: number) => (Number.isFinite(x) ? x.toFixed(1) : '-');
  return `| ${name} | ${errs.length} | ${missed} | ${f(med)} | ${f(worstLate)} | ${f(worstEarly)} | ${over4} |`;
}

const rows: string[] = [];

// 1. Tone fades 0.2 to 1.3 s before the ideal alert time.
const fade: (number | null)[] = [];
for (const seed of SEEDS) {
  const ideal = trueCrossing(synthPour({ seed }), TARGET)! - REACTION;
  for (const off of [0.2, 0.4, 0.6, 0.8, 1.0, 1.3]) fade.push(levelErrorMm({ seed, resonanceFadeAtSec: ideal - off }));
}
rows.push(summarise('Cup tone fades before the alert', fade));

// 2. One pause of 1 or 2 s, early or mid-pour.
const pause: (number | null)[] = [];
for (const seed of SEEDS) {
  for (const [atSec, durSec] of [
    [2.8, 1],
    [4, 1],
    [3.5, 2],
  ]) {
    pause.push(levelErrorMm({ seed, pauses: [{ atSec, durSec }], pourEndSec: 7.5 + durSec, durationSec: 9 + durSec }));
  }
}
rows.push(summarise('Pause mid-pour, then carry on', pause));

// 3. The person stops 0.5 to 0.9 s after the alert.
let repeats = 0;
let runs = 0;
for (const seed of SEEDS) {
  const first = synthPour({ seed });
  const stop = stopOf(runEngine(first.samples, engineOptions(first.sampleRate)).events);
  if (!stop) continue;
  const d = first.options;
  const rate = (d.startGapM - d.endGapM) / (d.pourEndSec - d.pourStartSec);
  for (const react of [0.5, 0.7, 0.9]) {
    const pourEndSec = stop.t + react;
    const s = synthPour({ seed, pourEndSec, endGapM: d.startGapM - rate * (pourEndSec - d.pourStartSec), durationSec: pourEndSec + 2 });
    const ev = runEngine(s.samples, engineOptions(s.sampleRate)).events;
    runs++;
    if (ev.some((e) => e.type === 'stillPouring')) repeats++;
  }
}

const md = [
  BEFORE ? '### Stress tests BEFORE the audit (SYNTHETIC pours, `npm run stress -- --before`)' : '### Stress tests (SYNTHETIC pours, `npm run stress`)',
  '',
  'Level error: how much fuller (+) or emptier (-) than the stop level the cup ends, if the person stops one reaction time (0.6 s) after the alert.',
  '',
  '| Situation | Pours | Missed stops | Median level error (mm) | Worst late (mm) | Worst early (mm) | More than 4 mm too full |',
  '|---|---|---|---|---|---|---|',
  ...rows,
  '',
  `Person stops 0.5 to 0.9 s after the alert: "STOP POURING" wrongly repeated in ${repeats} of ${runs} pours.`,
].join('\n');
console.log(md);

const docPath = 'docs/EVALUATION.md';
const doc = readFileSync(docPath, 'utf8');
const start = '<!-- STRESS:START -->';
const end = '<!-- STRESS:END -->';
if (!BEFORE && doc.includes(start) && doc.includes(end)) {
  writeFileSync(docPath, doc.slice(0, doc.indexOf(start) + start.length) + '\n' + md + '\n' + doc.slice(doc.indexOf(end)));
  console.log(`\nUpdated ${docPath}`);
}
