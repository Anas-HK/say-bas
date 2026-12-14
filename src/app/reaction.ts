/**
 * Adaptive reaction time.
 *
 * Say Bas has to speak before the cup reaches the stop level, early enough for the person to
 * stop pouring. After every pour it knows two things:
 *  - observed: seconds between its alert and the end of the pouring sound (measured, not guessed)
 *  - rating:   what the person says happened (stopped short, just right, overflowed)
 * The learned time follows the observed times; the rating adds a small correction on top.
 */

export type Rating = 'short' | 'right' | 'over';

export interface ReactionState {
  learnedSec: number;
  offsetSec: number;
  samples: number;
}

export const REACTION_LIMITS = { min: 0.25, max: 1.6, offsetMin: -0.4, offsetMax: 0.6 } as const;
/** Slower than this after the stop alert is not a reaction, it is someone deciding to keep pouring. */
const MAX_OBSERVED_SEC = 2;
const MAX_STEP_SEC = 0.25;

export const DEFAULT_REACTION: ReactionState = { learnedSec: 0.6, offsetSec: 0, samples: 0 };

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

export function effectiveReaction(s: ReactionState): number {
  return clamp(s.learnedSec + s.offsetSec, REACTION_LIMITS.min, REACTION_LIMITS.max);
}

export function updateReaction(s: ReactionState, observedSec: number | null, rating: Rating | null): ReactionState {
  let { learnedSec, offsetSec, samples } = s;
  if (observedSec !== null && Number.isFinite(observedSec) && observedSec > 0.1 && observedSec < MAX_OBSERVED_SEC) {
    // The first measurements count more, later ones smooth out day-to-day variation.
    const alpha = samples < 3 ? 0.5 : 0.3;
    // One unusual pour (someone kept pouring on purpose) should not swing the timing much.
    const step = clamp(alpha * (observedSec - learnedSec), -MAX_STEP_SEC, MAX_STEP_SEC);
    learnedSec = clamp(learnedSec + step, REACTION_LIMITS.min, REACTION_LIMITS.max);
    samples += 1;
  }
  if (rating === 'over') offsetSec += 0.12;
  else if (rating === 'short') offsetSec -= 0.1;
  offsetSec = clamp(offsetSec, REACTION_LIMITS.offsetMin, REACTION_LIMITS.offsetMax);
  return { learnedSec, offsetSec, samples };
}
