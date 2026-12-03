/**
 * Rule sets. V118 reproduces the prototype exactly (test/golden/v118.json). V2 is the model playtested on
 * 2026-11-30 (experiments/playtest/build.cjs, test/golden/v2.json). Sources for every V2 number are in
 * docs/SOURCES.md; the ones marked "not sourced" there are design choices.
 */
import type { PuttModel } from './putt.js';
import { makeZ, Z0, type Samples } from './samples.js';

export interface Rules {
  readonly id: 'v118' | 'v2' | 'v3';
  /** Swing-based spread: dispersion grows with distance from a 100% swing (V118: no spread). */
  readonly swingSpread: boolean;
  /** Fraction of stock carry a swing can reach, and the range the best-shot search uses. */
  readonly minSwing: number;
  readonly maxSwing: number;
  /** Samples every decision is averaged over. */
  readonly samples: Samples;
  /** Shape vs wind from the ball-flight sim instead of v118's placeholders. */
  readonly shapeWindSim: boolean;
  /** Extra strokes for a ball resting in the collar rough (0 = none). */
  readonly collarEv: number;
  /** A ball that stops inside the bevel ring drops. */
  readonly lipDrop: boolean;
  /** Let a roll run 60 s instead of 22.4 s fine / 15 s coarse, so it never freezes mid-slope. */
  readonly longRolls: boolean;
  /** Price putts by simulating them on the green (src/putt.ts) instead of the puttEV formula. */
  readonly putt: PuttModel | null;
}

export const V118: Rules = {
  id: 'v118',
  swingSpread: false,
  minSwing: 0.8,
  maxSwing: 1,
  samples: Z0,
  shapeWindSim: false,
  collarEv: 0,
  lipDrop: false,
  longRolls: false,
  putt: null,
};

export const V2: Rules = {
  id: 'v2',
  swingSpread: true,
  minSwing: 0.7,
  maxSwing: 1.1,
  samples: makeZ(8, 4242),
  shapeWindSim: true,
  // Broadie (Every Shot Counts) rough minus putting at the same distance: 10 yd .36, 20 yd .38, 30 yd .35
  collarEv: 0.36,
  lipDrop: true,
  longRolls: true,
  putt: null,
};

/**
 * V2 spread multiplier (Keven's swing idea, asymmetric): .25 at a full swing, +3 per unit under, +10 per
 * unit over. Direction (over-swing wider) from the Golf Digest effort test; the factors are not sourced.
 */
export function spreadK(swing: number): number {
  return swing < 1 ? 0.25 + 3 * (1 - swing) : 0.25 + 10 * (swing - 1);
}

/**
 * V3 (2026-12-01, Keven): V2 plus putts simulated on the real green. Aim error .028 rad and distance error 9.5%
 * are fitted so flat-green one-putt rates match PGA Tour ShotLink (experiments/putt-sim.ts fit2). The downhill
 * term (+10 x downhill grade on the distance error) is fitted to one number: Broadie, 8 ft uphill putts holed
 * ~5 points more often than downhill, at an assumed 2% grade (the grade is not published). Physics alone makes
 * downhill easier (the ball reaches the hole slower); the Tour gap is a human-skill effect.
 */
export const V3: Rules = {
  ...V2,
  id: 'v3',
  putt: { sa: 0.028, sd: 0.095, z: makeZ(64, 4243), dt: 0.02, down: 10 },
};
