import type { Rating } from '../app/reaction';
import { clear, getAll, put } from './db';

export type Tester = 'me-open' | 'me-blindfold' | 'someone-else' | 'unspecified';

export const TESTER_LABEL: Record<Tester, string> = {
  'me-open': 'Me, eyes open',
  'me-blindfold': 'Me, blindfolded',
  'someone-else': 'Someone else',
  unspecified: 'Not recorded',
};

export interface PourLog {
  id: string;
  at: string;
  mode: 'pour' | 'teach' | 'demo';
  cupId: string;
  cupName: string;
  levelName: string;
  targetHz: number | null;
  reactionUsedSec: number;
  stopT: number | null;
  stopBy: 'predict' | 'reached' | null;
  pourDurationSec: number;
  observedReactionSec: number | null;
  finalHz: number | null;
  trackCoverage: number;
  rating: Rating | null;
  tester: Tester;
  /** Gap from the liquid to the rim measured with a ruler after the pour, in cm. */
  measuredGapCm: number | null;
  notes: string;
  micSettings: string;
}

export async function listPours(): Promise<PourLog[]> {
  const all = await getAll<PourLog>('pours');
  return all.sort((a, b) => b.at.localeCompare(a.at));
}

export async function savePour(p: PourLog): Promise<void> {
  await put('pours', p);
}

export async function clearPours(): Promise<void> {
  await clear('pours');
}

const COLUMNS: (keyof PourLog)[] = [
  'at',
  'mode',
  'cupName',
  'levelName',
  'targetHz',
  'reactionUsedSec',
  'stopT',
  'stopBy',
  'pourDurationSec',
  'observedReactionSec',
  'finalHz',
  'trackCoverage',
  'rating',
  'tester',
  'measuredGapCm',
  'notes',
  'micSettings',
];

function cell(v: unknown): string {
  if (v === null || v === undefined) return '';
  const s = typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(3)) : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function poursToCsv(pours: PourLog[]): string {
  const lines = [COLUMNS.join(',')];
  for (const p of pours) lines.push(COLUMNS.map((c) => cell(p[c])).join(','));
  return lines.join('\n') + '\n';
}

export interface PourSummary {
  total: number;
  rated: number;
  right: number;
  short: number;
  over: number;
  meanObservedReaction: number | null;
  measured: number;
  /** Mean of measured gap minus intended gap is not known in general; we report the mean measured gap. */
  meanMeasuredGapCm: number | null;
  byTester: Partial<Record<Tester, number>>;
}

export function summarise(pours: PourLog[]): PourSummary {
  const real = pours.filter((p) => p.mode === 'pour');
  const rated = real.filter((p) => p.rating !== null);
  const reactions = real.map((p) => p.observedReactionSec).filter((x): x is number => x !== null);
  const gaps = real.map((p) => p.measuredGapCm).filter((x): x is number => x !== null);
  const byTester: Partial<Record<Tester, number>> = {};
  for (const p of real) byTester[p.tester] = (byTester[p.tester] ?? 0) + 1;
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  return {
    total: real.length,
    rated: rated.length,
    right: rated.filter((p) => p.rating === 'right').length,
    short: rated.filter((p) => p.rating === 'short').length,
    over: rated.filter((p) => p.rating === 'over').length,
    meanObservedReaction: mean(reactions),
    measured: gaps.length,
    meanMeasuredGapCm: mean(gaps),
    byTester,
  };
}
