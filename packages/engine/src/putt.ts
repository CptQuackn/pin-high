/**
 * Putting by simulation (rules V3). Instead of a formula for slope, the putt is rolled on the real green:
 * the player reads the line, then a stroke with aim and pace errors is rolled out many times. Slope, break,
 * ridges and running off the green all come from the green itself.
 *
 * Sourced inputs (docs/SOURCES.md, "Putting simulation"):
 * - Hole 108 mm across (Rules of Golf) and capture speed 1.31 m/s at the front of the hole (Holmes 1991, as
 *   cited by Hurrion 2016); off-centre the limit falls with the chord the ball crosses, sqrt(1 - (d/R)^2).
 * - Rolling deceleration 5.49 / stimp m/s^2 from the stimpmeter definition (1.83 m/s release, stimp in feet),
 *   slope acceleration 5/7 g x grade for a rolling ball (no game exaggeration: SG and FRM are not used here).
 * - Pace: aim to finish 17 in (0.43 m) past the hole (Pelz).
 * - Aim and pace error sizes are fitted so flat-green one-putt rates match PGA Tour ShotLink by distance
 *   (experiments/putt-sim.ts). Leftover putts use the PUTT table (Broadie / ShotLink).
 */
import { CW, FT, G, K, PUTT, WATER_EV } from './constants.js';
import type { Hole } from './hole.js';
import { lerp } from './math.js';
import type { Samples } from './samples.js';

export const CUP_R = 0.054;
export const V_CAP = 1.31;
export const PAST = 0.43;

export interface PuttModel {
  /** Aim error, standard deviation (radians). */
  sa: number;
  /** Distance error, standard deviation as a fraction of the planned roll. */
  sd: number;
  /** Error samples (pairs of standard normals). */
  z: Samples;
  /** Integration step (s). */
  dt: number;
  /** Extra distance error per unit of downhill grade along the putt (0 = physics only). */
  down: number;
}

/** Expected putts on a flat green by distance (ft): the sourced PUTT table. */
export function tablePutts(dft: number): number {
  const e = PUTT[PUTT.length - 1]![1];
  for (let i = 1; i < PUTT.length; i++) {
    if (dft <= PUTT[i]![0]) {
      const a = PUTT[i - 1]!;
      const b = PUTT[i]!;
      return lerp(a[1], b[1], (dft - a[0]) / (b[0] - a[0]));
    }
  }
  return e;
}

export interface PuttRoll {
  holed: boolean;
  /** Where it stopped (or the pin when holed). */
  x: number;
  z: number;
  /** Left the green: 'water' or 'bunker'; null if it stayed on. */
  off: 'water' | 'bunker' | null;
  /** Closest pass of the hole: signed side miss (m, + = passed left of it) and roll left after it (m). */
  miss: number;
  past: number;
}

/** Rolls one putt from (x, z) at speed v toward heading th (radians). `cup` false ignores the hole (for reading). */
export function rollPutt(hole: Hole, x: number, z: number, v: number, th: number, cup: boolean, dt: number): PuttRoll {
  const a0 = hole.af; // 5.5 / stimp m/s^2
  const pin = hole.pin;
  let vx = v * Math.cos(th);
  let vz = v * Math.sin(th);
  let best = 1e9;
  let miss = 0;
  let pastFrom = -1;
  let travelled = 0;
  for (let i = 0; i < 6000; i++) {
    const g = hole.grad(x, z);
    const ax = -K * G * g[0];
    const az = -K * G * g[1];
    const s = Math.hypot(vx, vz);
    if (s < a0 * dt && Math.hypot(ax, az) <= a0) break;
    const f = s > 0 ? Math.max(0, 1 - (a0 * dt) / s) : 0;
    vx = vx * f + ax * dt;
    vz = vz * f + az * dt;
    const ox = x;
    const oz = z;
    x += vx * dt;
    z += vz * dt;
    const sx = x - ox;
    const sz = z - oz;
    const sl = sx * sx + sz * sz;
    const t = sl > 0 ? Math.max(0, Math.min(1, ((pin.x - ox) * sx + (pin.z - oz) * sz) / sl)) : 0;
    const cx = ox + sx * t - pin.x;
    const cz = oz + sz * t - pin.z;
    const d = Math.hypot(cx, cz);
    const sp = Math.hypot(vx, vz);
    if (cup && d < CUP_R && sp < V_CAP * Math.sqrt(1 - (d / CUP_R) * (d / CUP_R)))
      return { holed: true, x: pin.x, z: pin.z, off: null, miss: 0, past: 0 };
    if (d < best) {
      best = d;
      // which side of the hole the ball passed, looking along its travel (+ = left: heading must turn clockwise)
      miss = sx * cz - sz * cx >= 0 ? d : -d;
      pastFrom = travelled + Math.sqrt(sl) * t;
    }
    travelled += Math.sqrt(sl);
    if (!hole.inIsland(x, z))
      return { holed: false, x, z, off: hole.inBunker(x, z) ? 'bunker' : 'water', miss, past: travelled - pastFrom };
  }
  return { holed: false, x, z, off: null, miss, past: travelled - pastFrom };
}

/** Reads the putt: heading and speed whose perfect stroke runs over the hole and would stop PAST beyond it. */
export function readPutt(hole: Hole, x: number, z: number, dt: number): { th: number; v: number } {
  const pin = hole.pin;
  const D = Math.hypot(pin.x - x, pin.z - z);
  let th = Math.atan2(pin.z - z, pin.x - x);
  let v = Math.sqrt(2 * hole.af * (D + PAST));
  for (let k = 0; k < 16; k++) {
    const r = rollPutt(hole, x, z, v, th, false, dt);
    if (Math.abs(r.miss) < 0.01 && Math.abs(r.past - PAST) < 0.05) break;
    th -= Math.atan2(r.miss, Math.max(D, 0.3)) * 0.9;
    const want = D + PAST;
    const got = D + Math.max(-D * 0.9, r.past);
    v *= Math.sqrt(Math.max(0.25, Math.min(4, want / got)));
  }
  return { th, v };
}

/** Strokes still needed after a missed putt that stopped at r. */
function leftover(hole: Hole, r: PuttRoll, collarEv: number): number {
  if (r.off === 'water') return WATER_EV;
  const dft = Math.hypot(r.x - hole.pin.x, r.z - hole.pin.z) * FT;
  if (r.off === 'bunker') return 2.45 + 0.006 * Math.min(dft, 80);
  return tablePutts(dft) + (hole.edgeR(r.x, r.z) < CW ? collarEv : 0);
}

/** Expected strokes to hole out from (x, z) on the green, by simulation. */
export function simPutts(hole: Hole, x: number, z: number, m: PuttModel, collarEv: number): number {
  const D = Math.hypot(hole.pin.x - x, hole.pin.z - z);
  if (D < CUP_R) return 0;
  const p = readPutt(hole, x, z, m.dt);
  const sd = m.down ? m.sd + m.down * downGrade(hole, x, z) : m.sd;
  const n = m.z.g1.length;
  let e = 0;
  for (let i = 0; i < n; i++) {
    const th = p.th + m.sa * m.z.g1[i]!;
    const v = p.v * Math.sqrt(Math.max(0.05, 1 + sd * m.z.g2[i]!));
    const r = rollPutt(hole, x, z, v, th, true, m.dt);
    e += r.holed ? 1 : 1 + leftover(hole, r, collarEv);
  }
  return e / n;
}

/** Average downhill grade along the straight line from (x, z) to the hole (0 when the putt is uphill). */
export function downGrade(hole: Hole, x: number, z: number): number {
  const pin = hole.pin;
  const D = Math.hypot(pin.x - x, pin.z - z);
  if (D < 1e-6) return 0;
  const ux = (pin.x - x) / D;
  const uz = (pin.z - z) / D;
  let s = 0;
  for (let k = 0; k < 5; k++) {
    const t = (k + 0.5) / 5;
    const g = hole.grad(x + (pin.x - x) * t, z + (pin.z - z) * t);
    s += g[0] * ux + g[1] * uz;
  }
  return Math.max(0, -s / 5);
}

/* ---------- the putting field: expected putts on a polar grid around the pin, interpolated ---------- */

const RING_STEP = 1.2;
const RINGS: number[] = (() => {
  const r: number[] = [];
  for (let v = 0.12; v < 40; v *= RING_STEP) r.push(v);
  return r;
})();
const SECTORS = 40;

interface Field {
  vals: Float64Array;
}

function field(hole: Hole, m: PuttModel, collarEv: number): Field {
  const key = `putt:${m.sa}:${m.sd}:${m.down}:${m.dt}:${m.z.g1.length}:${collarEv}`;
  const hit = hole.memo.get(key) as Field | undefined;
  if (hit) return hit;
  const vals = new Float64Array(RINGS.length * SECTORS);
  for (let i = 0; i < RINGS.length; i++)
    for (let j = 0; j < SECTORS; j++) {
      const a = (j / SECTORS) * Math.PI * 2;
      const x = hole.pin.x + RINGS[i]! * Math.cos(a);
      const z = hole.pin.z + RINGS[i]! * Math.sin(a);
      vals[i * SECTORS + j] = hole.inIsland(x, z) ? simPutts(hole, x, z, m, collarEv) : NaN;
    }
  const f = { vals };
  hole.memo.set(key, f);
  return f;
}

/**
 * Expected putts from (x, z): interpolated from the hole's putting field (computed once per hole), or simulated
 * directly where a grid neighbour lies off the green.
 */
export function puttsAt(hole: Hole, x: number, z: number, m: PuttModel, collarEv: number): number {
  const dx = x - hole.pin.x;
  const dz = z - hole.pin.z;
  const r = Math.hypot(dx, dz);
  if (r < CUP_R) return 0;
  if (r < RINGS[0]!) return 1;
  const f = field(hole, m, collarEv);
  const lr = Math.log(r / RINGS[0]!) / Math.log(RING_STEP);
  let a = Math.atan2(dz, dx) / (Math.PI * 2);
  if (a < 0) a += 1;
  const aj = a * SECTORS;
  const j0 = Math.floor(aj) % SECTORS;
  const j1 = (j0 + 1) % SECTORS;
  const tj = aj - Math.floor(aj);
  /* bilinear in (log r, angle); corners off the green are left out and the weights renormalised. Near the
     edge with no corner on the green, step inward to the nearest ring that has one. */
  for (let i0 = Math.min(Math.floor(lr), RINGS.length - 2); i0 >= 0; i0--) {
    const ti = Math.max(0, Math.min(1, lr - i0));
    let s = 0;
    let w = 0;
    const add = (i: number, j: number, wt: number) => {
      const v = f.vals[i * SECTORS + j]!;
      if (v === v && wt > 0) {
        s += v * wt;
        w += wt;
      }
    };
    add(i0, j0, (1 - ti) * (1 - tj));
    add(i0, j1, (1 - ti) * tj);
    add(i0 + 1, j0, ti * (1 - tj));
    add(i0 + 1, j1, ti * tj);
    if (w > 1e-9) return s / w;
  }
  return simPutts(hole, x, z, m, collarEv);
}
