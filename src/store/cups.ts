import { DEFAULT_TARGET_HZ } from '../engine/physics';
import { get, getAll, newId, put, remove } from './db';

export interface CupLevel {
  id: string;
  name: string;
  targetHz: number;
  taughtAt: string;
}

export interface Cup {
  id: string;
  name: string;
  /** Pitch of the empty cup heard while teaching, used for the progress gauge. */
  emptyHz: number | null;
  levels: CupLevel[];
  createdAt: string;
}

export const DEFAULT_CUP_ID = 'default';

/** Used when no cup has been taught. Not stored; always available. */
export const DEFAULT_CUP: Cup = {
  id: DEFAULT_CUP_ID,
  name: 'Any cup',
  emptyHz: null,
  levels: [{ id: 'default', name: 'About 2 cm from the top', targetHz: DEFAULT_TARGET_HZ, taughtAt: '' }],
  createdAt: '',
};

export async function listCups(): Promise<Cup[]> {
  const cups = await getAll<Cup>('cups');
  cups.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return [DEFAULT_CUP, ...cups];
}

export async function getCup(id: string): Promise<Cup> {
  if (id === DEFAULT_CUP_ID) return DEFAULT_CUP;
  return (await get<Cup>('cups', id)) ?? DEFAULT_CUP;
}

export async function saveCup(cup: Cup): Promise<void> {
  if (cup.id === DEFAULT_CUP_ID) throw new Error('The default cup cannot be changed');
  await put('cups', cup);
}

export async function deleteCup(id: string): Promise<void> {
  if (id === DEFAULT_CUP_ID) return;
  await remove('cups', id);
}

export function makeCup(name: string): Cup {
  return { id: newId('cup'), name: name.trim() || 'My cup', emptyHz: null, levels: [], createdAt: new Date().toISOString() };
}

/** Adds a taught level, or replaces a level with the same name. */
export function withLevel(cup: Cup, name: string, targetHz: number, emptyHz: number | null): Cup {
  const clean = name.trim() || 'My level';
  const others = cup.levels.filter((l) => l.name.toLowerCase() !== clean.toLowerCase());
  return {
    ...cup,
    emptyHz: emptyHz ?? cup.emptyHz,
    levels: [...others, { id: newId('lvl'), name: clean, targetHz, taughtAt: new Date().toISOString() }],
  };
}
