/**
 * V3 (simulated putting) snapshot. test/golden/v3.json was written by this engine when V3 was introduced
 * (2026-12-01); regenerate only for an intentional change: UPDATE_GOLDEN=1 npx vitest run test/golden-v3.test.ts
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { analyzeSync, evOf, makeHole, NEU, puttsAt, simPutts, V3 } from '../src/index.js';

const file = fileURLToPath(new URL('./golden/v3.json', import.meta.url));
const KEYS = ['2026-12-01/4', '2026-11-30/1'];

function capture() {
  const m = V3.putt!;
  return KEYS.map((key) => {
    const H = makeHole(key);
    const pts: [number, number][] = [];
    for (let k = 0; k < 12; k++) {
      const r = 0.3 + k * 0.9;
      const a = k * 1.3;
      const x = H.pin.x + r * Math.cos(a);
      const z = H.pin.z + r * Math.sin(a);
      if (H.inIsland(x, z)) pts.push([x, z]);
    }
    const putts = pts.map(([x, z]) => [puttsAt(H, x, z, m, V3.collarEv), simPutts(H, x, z, m, V3.collarEv)]);
    const ev = pts.map(([x, z]) => evOf(H, { s: 'green', x, z, near: null }, V3));
    const res = analyzeSync(H, { club: 5, spin: 1, shape: NEU, hand: 'R' }, H.pin, { rules: V3 });
    const { hand: _h, ...sel } = res.best.sel;
    void _h;
    return { key, putts, ev, best: { ev: res.best.ev, ev2: res.best.ev2, sel, aim: res.best.aim }, mine: res.mine };
  });
}

describe('v3 snapshot: simulated putting', () => {
  it('matches test/golden/v3.json', () => {
    const now = JSON.parse(JSON.stringify(capture()));
    if (process.env.UPDATE_GOLDEN || !existsSync(file)) writeFileSync(file, JSON.stringify(now, null, 1) + '\n');
    expect(now).toEqual(JSON.parse(readFileSync(file, 'utf8')));
  }, 120_000);
});
