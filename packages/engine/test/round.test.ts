import { describe, expect, it } from 'vitest';
import { makeHole, roundKeys } from '../src/index.js';

describe('roundKeys', () => {
  it('gives nine different green styles, the same every time', () => {
    for (const base of ['2026-11-30', '2026-12-01', '2027-02-14', 'casual-abc123']) {
      const keys = roundKeys(base);
      expect(keys).toHaveLength(9);
      expect(new Set(keys.map((k) => makeHole(k).type)).size).toBe(9);
      expect(roundKeys(base)).toEqual(keys);
    }
  });
  it('keeps the plain key when its style is new', () => {
    expect(roundKeys('2026-12-01')[0]).toBe('2026-12-01/1');
  });
});
