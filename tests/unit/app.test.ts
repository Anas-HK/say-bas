import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_REACTION, effectiveReaction, REACTION_LIMITS, updateReaction } from '../../src/app/reaction';
import { DEFAULT_CUP, DEFAULT_CUP_ID, deleteCup, getCup, listCups, makeCup, saveCup, withLevel } from '../../src/store/cups';
import { clear, resetConnection } from '../../src/store/db';
import { clearPours, listPours, poursToCsv, savePour, summarise, type PourLog } from '../../src/store/pours';

function pour(over: Partial<PourLog> = {}): PourLog {
  return {
    id: Math.random().toString(36),
    at: new Date().toISOString(),
    mode: 'pour',
    cupId: 'c1',
    cupName: 'Mug',
    levelName: 'Full',
    targetHz: 1900,
    reactionUsedSec: 0.6,
    stopT: 5,
    stopBy: 'predict',
    pourDurationSec: 6,
    observedReactionSec: 0.7,
    finalHz: 1980,
    trackCoverage: 0.9,
    rating: 'right',
    tester: 'me-blindfold',
    measuredGapCm: 1.5,
    notes: '',
    micSettings: 'ec=false',
    ...over,
  };
}

describe('adaptive reaction time', () => {
  it('moves towards the measured reaction time', () => {
    let s = DEFAULT_REACTION;
    for (let i = 0; i < 6; i++) s = updateReaction(s, 1.0, null);
    expect(s.learnedSec).toBeGreaterThan(0.95);
    expect(s.samples).toBe(6);
  });

  it('a run of overflows makes the alert come earlier, within limits', () => {
    let s = DEFAULT_REACTION;
    const before = effectiveReaction(s);
    for (let i = 0; i < 3; i++) s = updateReaction(s, null, 'over');
    expect(effectiveReaction(s)).toBeGreaterThan(before + 0.3);
    for (let i = 0; i < 50; i++) s = updateReaction(s, 1.9, 'over');
    expect(effectiveReaction(s)).toBeLessThanOrEqual(REACTION_LIMITS.max);
  });

  it('stopping short makes the alert come later', () => {
    const s = updateReaction(DEFAULT_REACTION, null, 'short');
    expect(effectiveReaction(s)).toBeLessThan(effectiveReaction(DEFAULT_REACTION));
  });

  it('one slow pour moves the timing by at most 0.25 s', () => {
    const s = updateReaction(DEFAULT_REACTION, 1.9, null);
    expect(s.learnedSec - DEFAULT_REACTION.learnedSec).toBeCloseTo(0.25, 6);
  });

  it('ignores impossible measurements', () => {
    const s = updateReaction(DEFAULT_REACTION, 12, null);
    expect(s).toEqual(DEFAULT_REACTION);
    expect(updateReaction(DEFAULT_REACTION, NaN, null)).toEqual(DEFAULT_REACTION);
  });
});

describe('storage', () => {
  beforeEach(async () => {
    resetConnection();
    await clear('cups');
    await clearPours();
  });

  it('always offers the default cup first', async () => {
    const cups = await listCups();
    expect(cups[0].id).toBe(DEFAULT_CUP_ID);
    expect(await getCup('missing')).toEqual(DEFAULT_CUP);
  });

  it('saves, updates and deletes taught cups', async () => {
    let cup = makeCup('  Steel glass ');
    expect(cup.name).toBe('Steel glass');
    cup = withLevel(cup, 'Full', 2100, 780);
    cup = withLevel(cup, 'Room for milk', 1900, null);
    cup = withLevel(cup, 'full', 2150, null); // same name replaces
    await saveCup(cup);
    const back = await getCup(cup.id);
    expect(back.levels.map((l) => l.name).sort()).toEqual(['Room for milk', 'full']);
    expect(back.levels.find((l) => l.name === 'full')!.targetHz).toBe(2150);
    expect(back.emptyHz).toBe(780);
    expect((await listCups()).length).toBe(2);
    await deleteCup(cup.id);
    expect((await listCups()).length).toBe(1);
  });

  it('refuses to overwrite the default cup', async () => {
    await expect(saveCup(DEFAULT_CUP)).rejects.toThrow();
  });

  it('logs pours newest first', async () => {
    await savePour(pour({ id: 'a', at: '2026-12-14T10:00:00Z' }));
    await savePour(pour({ id: 'b', at: '2026-12-14T11:00:00Z' }));
    expect((await listPours()).map((p) => p.id)).toEqual(['b', 'a']);
  });
});

describe('pour log export', () => {
  it('writes CSV with escaping', () => {
    const csv = poursToCsv([pour({ notes: 'steel, "hot" chai' })]);
    const [header, row] = csv.trim().split('\n');
    expect(header.split(',')[0]).toBe('at');
    expect(row).toContain('"steel, ""hot"" chai"');
    expect(row).toContain('me-blindfold');
  });

  it('summarises only real pours', () => {
    const s = summarise([
      pour(),
      pour({ rating: 'over', tester: 'someone-else', observedReactionSec: 0.9, measuredGapCm: null }),
      pour({ rating: null }),
      pour({ mode: 'demo' }),
      pour({ mode: 'teach' }),
    ]);
    expect(s.total).toBe(3);
    expect(s.rated).toBe(2);
    expect(s.right).toBe(1);
    expect(s.over).toBe(1);
    expect(s.byTester).toEqual({ 'me-blindfold': 2, 'someone-else': 1 });
    expect(s.meanObservedReaction).toBeCloseTo((0.7 + 0.9 + 0.7) / 3);
    expect(s.measured).toBe(2);
  });
});
