/**
 * Parity with the playtest of 2026-11-30 (rules V2). test/golden/v2.json was captured by
 * `node scripts/capture-golden.cjs v2` from the engine text that experiments/playtest/build.cjs builds
 * (v118 plus the playtest patches). Every number must match exactly. Holes are unchanged from v118.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  analyzeSync,
  evChoice,
  geom,
  hazOf,
  landFrom,
  linScore,
  makeHole,
  outcomeAt,
  scoreHoleV2,
  scoreMix,
  V2,
  type Hand,
  type Point,
  type Selection,
} from '../src/index.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
const golden: any = JSON.parse(readFileSync(fileURLToPath(new URL('./golden/v2.json', import.meta.url)), 'utf8'));
const plain = <T>(o: T): T => JSON.parse(JSON.stringify(o));

describe('v2 parity: shots', () => {
  for (const gh of golden.holes) {
    it(`hole ${gh.key}`, () => {
      const H = makeHole(gh.key);
      for (const s of gh.shots) {
        const sel: Selection = s.sel;
        const aim: Point = s.aim;
        const g = geom(H, sel, aim, V2);
        expect(plain(g)).toEqual(s.geom);
        const L = landFrom(g, aim, 0, 0);
        expect(plain(L)).toEqual(s.landing);
        expect(plain(outcomeAt(H, sel, L, null, false, V2))).toEqual(s.coarse);
        const rec: number[] = [];
        expect(plain(outcomeAt(H, sel, L, rec, false, V2))).toEqual(s.fine);
        expect({ n: rec.length, sum: rec.reduce((a, b) => a + b, 0), last: rec.slice(-2) }).toEqual(s.rec);
        expect(evChoice(H, sel, aim, { g1: [0], g2: [0] }, false, V2)).toBe(s.evCoarse);
        expect(evChoice(H, sel, aim, { g1: [0], g2: [0] }, true, V2)).toBe(s.evFine);
        expect(plain(hazOf(H, sel, aim, { g1: [0], g2: [0] }, false, V2))).toEqual(s.hzCoarse);
        expect(evChoice(H, sel, aim, V2.samples, false, V2)).toBe(s.evSpread);
      }
    });
  }
});

describe('v2 parity: best-shot search and scoring', () => {
  for (const ga of golden.analyses) {
    it(`analysis ${ga.key}${ga.plainOnly ? ' (plain only)' : ''}${ga.sel.hand === 'L' ? ' (left-handed)' : ''}`, () => {
      const H = makeHole(ga.key);
      const sel: Selection = { ...ga.sel, hand: ga.sel.hand as Hand };
      const opts = ga.plainOnly ? { spins: [1], shapes: [2], rules: V2 } : { rules: V2 };
      const res = analyzeSync(H, sel, ga.aim, opts);
      const { hand: _h, ...bestSel } = res.best.sel;
      void _h;
      expect({ ev: res.best.ev, ev2: res.best.ev2, sel: bestSel, aim: plain(res.best.aim) }).toEqual(ga.best);
      expect(res.mine).toBe(ga.mine);
      expect(plain(res.hz)).toEqual(ga.hz);
      expect({
        nx: res.heat.nx,
        step: res.heat.step,
        S: res.heat.S,
        min: res.heat.min,
        vals: Array.from(res.heat.vals, (v) => (v === v ? v : null)),
      }).toEqual(ga.heat);
      const out = outcomeAt(H, sel, landFrom(geom(H, sel, ga.aim, V2), ga.aim, 0, 0), null, false, V2);
      expect(plain(out)).toEqual(ga.score.out);
      const sc = scoreHoleV2(H, res, out, V2);
      expect({ cost: sc.cost, ball: sc.ball, out: plain(out), total: sc.total }).toEqual(ga.score);
    });
  }
});

describe('v2 parity: score functions', () => {
  it('linScore and scoreMix match', () => {
    for (const s of golden.scoring) {
      if ('lin' in s) expect(linScore(s.cost, s.best)).toBe(s.lin);
      else expect(scoreMix(s.dec, s.ball)).toBe(s.mix);
    }
  });
});
