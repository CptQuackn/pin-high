/**
 * V2 scoring (Keven, 2026-11-30). Linear from the best shot (1000) to a ball in the water (0), in expected
 * strokes; the hole score blends the decision (averaged over the spread) and where the ball actually finished,
 * 50/50. A holed ball scores 1000 and a wet one 0 whatever the decision. No typical player.
 */
import type { Analysis } from './analyze.js';
import { WATER_EV } from './constants.js';
import { evOf } from './ev.js';
import type { Hole } from './hole.js';
import { clamp } from './math.js';
import { V2, type Rules } from './rules.js';
import type { Tier } from './score.js';
import type { Outcome } from './types.js';

/** 1000 at no loss, 0 at the loss of a ball in the water (span floored at 0.5 strokes). */
export function linScore(cost: number, best: number): number {
  const span = Math.max(0.5, WATER_EV - best);
  return Math.round(clamp(1000 * (1 - cost / span), 0, 1000));
}

/** Decision and ball weighted 50/50 (a design choice, not sourced). */
export function scoreMix(dec: number, ball: number): number {
  return Math.round(0.5 * dec + 0.5 * ball);
}

/**
 * Tier cut-offs for the linear score, from strokes lost on a typical 2.6-stroke span: 0.04 = 985,
 * 0.15 = 940, 0.3 = 885, 0.6 = 770, 1.0 = 615, 1.6 = 385. Design choice, not sourced.
 */
export const TIERS_V2: readonly Tier[] = [
  { min: 985, n: 'Pro line', c: 3 },
  { min: 940, n: 'Dialed in', c: 3 },
  { min: 885, n: 'Sharp read', c: 3 },
  { min: 770, n: 'Solid', c: 2 },
  { min: 615, n: 'Decent', c: 2 },
  { min: 385, n: 'Costly', c: 1 },
  { min: 0, n: 'Wrong read', c: 1 },
];

export interface HoleScoreV2 {
  /** Strokes the decision loses against the best shot, averaged over the spread (>= 0). */
  cost: number;
  /** Strokes the ball's actual finish loses against the best shot (>= 0). */
  ball: number;
  decisionScore: number;
  ballScore: number;
  /** Hole score, 0 to 1000. */
  total: number;
}

/** Scores a hole from its analysis and the ball's actual finish (one draw from the spread). */
export function scoreHoleV2(hole: Hole, res: Analysis, finish: Outcome, rules: Rules = V2): HoleScoreV2 {
  const best = res.pro.ev2;
  const cost = Math.max(0, res.mine - best);
  const ball = Math.max(0, evOf(hole, finish, rules) - best);
  const decisionScore = linScore(cost, best);
  const ballScore = linScore(ball, best);
  const total = finish.s === 'water' ? 0 : finish.s === 'holed' ? 1000 : scoreMix(decisionScore, ballScore);
  return { cost, ball, decisionScore, ballScore, total };
}
