import type { Sensitivity } from '../engine/engine';
import { DEFAULT_REACTION, effectiveReaction, type ReactionState } from './reaction';

export type StopSound = 'bas' | 'voice' | 'chime';

export interface Settings {
  onboarded: boolean;
  beeps: boolean;
  vibration: boolean;
  /** Spoken guidance such as "Pour now". Turn off if TalkBack already reads the screen aloud. */
  voice: boolean;
  /** What plays at the stop moment: a voice saying "Bas" (Urdu for enough), a voice saying "Stop", or a chime. */
  stopSound: StopSound;
  reactionMode: 'auto' | 'manual';
  manualReactionSec: number;
  reaction: ReactionState;
  sensitivity: Sensitivity;
  /** Shows ruler and tester fields after each pour, and lets you save recordings. */
  testMode: boolean;
  showSoundPicture: boolean;
  cupId: string;
  levelId: string;
}

export const DEFAULT_SETTINGS: Settings = {
  onboarded: false,
  beeps: false,
  vibration: true,
  voice: true,
  stopSound: 'bas',
  reactionMode: 'auto',
  manualReactionSec: 0.6,
  reaction: DEFAULT_REACTION,
  sensitivity: 'normal',
  testMode: false,
  showSoundPicture: true,
  cupId: 'default',
  levelId: 'default',
};

const KEY = 'say-bas-settings-v1';

let temporary: Settings | null = null;

function storage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadSettings(): Settings {
  if (temporary) return temporary;
  let raw: string | null | undefined;
  try { raw = storage()?.getItem(KEY); } catch { return { ...DEFAULT_SETTINGS }; }
  if (!raw) return { ...DEFAULT_SETTINGS };
  try {
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return { ...DEFAULT_SETTINGS, ...parsed, reaction: { ...DEFAULT_REACTION, ...parsed.reaction } };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s: Settings): void {
  const target = storage();
  temporary = s;
  try {
    if (target) {
      target.setItem(KEY, JSON.stringify(s));
      temporary = null;
    }
  } catch { /* Keep the current session usable if persistent storage is disabled. */ }
}

export function updateSettings(patch: Partial<Settings>): Settings {
  const next = { ...loadSettings(), ...patch };
  saveSettings(next);
  return next;
}

export function reactionFor(s: Settings): number {
  return s.reactionMode === 'manual' ? s.manualReactionSec : effectiveReaction(s.reaction);
}
