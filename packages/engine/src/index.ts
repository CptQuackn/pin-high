/**
 * @pin-high/engine: pure game logic with no DOM, no clock and no global state.
 * Hole generation, shot physics, best-shot search and scoring.
 */
export * from './constants.js';
export * from './math.js';
export * from './types.js';
export * from './hole.js';
export * from './shot.js';
export * from './ev.js';
export * from './analyze.js';
export * from './score.js';
export * from './score2.js';
export * from './rules.js';
export * from './samples.js';
export * from './round.js';

/**
 * Bump when any change alters hole generation, shot outcomes or scores, and store it with every
 * round and shot so a physics change never rescores past days. 2.0.0 adds the V2 rules (playtest of
 * 2026-11-30, test/golden/v2.json); passing V118 still reproduces prototype v118 exactly.
 */
export const ENGINE_VERSION = '2.0.0';
