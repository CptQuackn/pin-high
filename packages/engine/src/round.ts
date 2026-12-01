/**
 * Hole keys for a 9-hole round. Every hole in a round uses a different green style (archetype): Keven,
 * 2026-11-30. Hole i takes the key `${base}/${i}`; if that green style is already in the round it tries
 * `${base}/${i}.2`, `.3`, ... until it finds a new one. Deterministic, so a daily round is the same for everyone.
 * makeHole is unchanged, so no golden file moves.
 */
import { ARCHETYPES, makeHole } from './hole.js';

export const ROUND_HOLES = 9;

export function roundKeys(base: string, n: number = ROUND_HOLES): string[] {
  if (n > ARCHETYPES.length) throw new Error(`a round can have at most ${ARCHETYPES.length} different green styles`);
  const used = new Set<string>();
  const keys: string[] = [];
  for (let i = 1; i <= n; i++) {
    let key = `${base}/${i}`;
    let type = makeHole(key).type;
    for (let j = 2; used.has(type); j++) {
      key = `${base}/${i}.${j}`;
      type = makeHole(key).type;
    }
    used.add(type);
    keys.push(key);
  }
  return keys;
}
