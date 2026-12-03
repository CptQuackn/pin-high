/* Putting simulation: read convergence, fit of aim/pace errors to PGA Tour one-putt rates, validation.
   Run: npx tsx experiments/putt-sim.ts */
import { makeZ, type Hole } from '../src/index.js';
import { readPutt, rollPutt, tablePutts } from '../src/putt.js';

/** A plane green: grade (fraction) rising toward +z (so a putt toward -z is downhill), stimp s. */
export function plane(gx: number, gz: number, stimp = 11): Hole {
  return {
    pin: { x: 0, z: 0 },
    af: 5.5 / stimp,
    grad: () => [gx, gz],
    inIsland: () => true,
    inBunker: () => false,
    edgeR: () => 99,
  } as unknown as Hole;
}

const mode = process.argv[2] ?? 'read';
if (mode === 'read') {
  for (const [gx, gz] of [
    [0, 0],
    [0.02, 0],
    [0, 0.02],
    [0.02, 0.02],
    [-0.03, 0.01],
  ]) {
    const H = plane(gx!, gz!);
    for (const [x, z] of [
      [0, -3],
      [2, -5],
      [-6, 1],
    ]) {
      const p = readPutt(H, x!, z!, 0.01);
      const r = rollPutt(H, x!, z!, p.v, p.th, false, 0.01);
      console.log(
        `g=(${gx},${gz}) from (${x},${z}) D=${Math.hypot(x!, z!).toFixed(1)}m  miss ${r.miss.toFixed(3)} m  past ${r.past.toFixed(2)} m  v ${p.v.toFixed(2)}`,
      );
    }
  }
}

/* PGA Tour ShotLink one-putt % and 3-putt % by distance (ft), GolfMagic table (Marcus Potter, ShotLink). */
export const TOUR: [number, number, number, number][] = [
  // ft, one-putt %, three-putt %, expected putts
  [3, 96, 0, 1.046],
  [5, 76, 0, 1.245],
  [7, 56, 0, 1.44],
  [10, 38, 1, 1.625],
  [12, 31, 1, 1.701],
  [15, 23, 1, 1.784],
  [20, 15, 2, 1.874],
  [25, 10, 3, 1.931],
  [30, 7, 5, 1.977],
  [40, 4, 10, 2.058],
  [50, 3, 16, 2.138],
  [60, 2, 23, 2.214],
];

/** Flat green: one-putt rate, expected putts and 3-putt rate (leftover > 1 putt counted via the table). */
export function flatStats(sa: number, sd: number, ft: number, n = 1500, stimp = 11) {
  const H = plane(0, 0, stimp);
  const z = makeZ(n, 99);
  const x = 0,
    zz = -ft / 3.28084;
  const p = readPutt(H, x, zz, 0.01);
  let made = 0,
    e = 0,
    three = 0;
  for (let i = 0; i < n; i++) {
    const r = rollPutt(H, x, zz, p.v * Math.sqrt(Math.max(0.05, 1 + sd * z.g2[i]!)), p.th + sa * z.g1[i]!, true, 0.01);
    if (r.holed) {
      made++;
      e += 1;
      continue;
    }
    const left = tablePutts(Math.hypot(r.x, r.z) * 3.28084);
    e += 1 + left;
    three += left - 1; // expected extra putts beyond a 2-putt
  }
  return { one: (100 * made) / n, putts: e / n, three: (100 * three) / n };
}

if (mode === 'fit') {
  let best: [number, number, number] = [1e9, 0, 0];
  for (let sa = 0.01; sa <= 0.06; sa += 0.0025)
    for (let sd = 0.04; sd <= 0.2; sd += 0.01) {
      let err = 0;
      for (const [ft, one] of TOUR) err += (flatStats(sa, sd, ft, 400).one - one) ** 2;
      if (err < best[0]) best = [err, sa, sd];
    }
  console.log('best coarse', best.map((v) => v.toFixed(4)).join(' '));
  const [, sa, sd] = best;
  console.log('ft   one% sim/tour   putts sim/tour   3putt% sim/tour');
  for (const [ft, one, three, putts] of TOUR) {
    const s = flatStats(sa, sd, ft, 3000);
    console.log(
      `${String(ft).padStart(2)}  ${s.one.toFixed(1).padStart(5)} / ${one}   ${s.putts.toFixed(3)} / ${putts}   ${s.three.toFixed(1)} / ${three}`,
    );
  }
}

if (mode === 'fit2') {
  let best: [number, number, number] = [1e9, 0, 0];
  for (let sa = 0.022; sa <= 0.034; sa += 0.001)
    for (let sd = 0.05; sd <= 0.12; sd += 0.005) {
      let err = 0;
      for (const [ft, one, , putts] of TOUR) {
        const s = flatStats(sa, sd, ft, 500);
        err += (s.one - one) ** 2 + (100 * (s.putts - putts)) ** 2;
      }
      if (err < best[0]) best = [err, sa, sd];
    }
  console.log('best', best.map((v) => v.toFixed(4)).join(' '));
  const [, sa, sd] = best;
  for (const [ft, one, three, putts] of TOUR) {
    const s = flatStats(sa, sd, ft, 3000);
    console.log(
      `${String(ft).padStart(2)}  ${s.one.toFixed(1).padStart(5)} / ${one}   ${s.putts.toFixed(3)} / ${putts}   ${s.three.toFixed(1)} / ${three}`,
    );
  }
}

/** One-putt % from distance ft at heading: ball below the hole for uphill etc. on a plane of grade g toward +z. */
function slopeStats(
  sa: number,
  sd: number,
  ft: number,
  g: number,
  where: 'up' | 'down' | 'side' | 'upside' | 'downside',
  n = 3000,
) {
  const H = plane(0, g);
  const D = ft / 3.28084;
  const ang = { up: -90, down: 90, side: 0, upside: -45, downside: 45 }[where] * (Math.PI / 180);
  const x = D * Math.cos(ang),
    zz = D * Math.sin(ang); // up: ball at -z (below), putting uphill
  const z = makeZ(n, 99);
  const p = readPutt(H, x, zz, 0.01);
  let made = 0,
    e = 0;
  for (let i = 0; i < n; i++) {
    const r = rollPutt(H, x, zz, p.v * Math.sqrt(Math.max(0.05, 1 + sd * z.g2[i]!)), p.th + sa * z.g1[i]!, true, 0.01);
    if (r.holed) {
      made++;
      e += 1;
    } else e += 1 + tablePutts(Math.hypot(r.x, r.z) * 3.28084);
  }
  return `${((100 * made) / n).toFixed(1)}% / ${(e / n).toFixed(3)}`;
}
if (mode === 'slope') {
  const sa = Number(process.argv[3] ?? 0.028),
    sd = Number(process.argv[4] ?? 0.095);
  for (const ft of [5, 8, 15])
    for (const g of [0.01, 0.02, 0.03, 0.04]) {
      console.log(
        `${ft} ft grade ${(g * 100).toFixed(0)}%  up ${slopeStats(sa, sd, ft, g, 'up')}  down ${slopeStats(sa, sd, ft, g, 'down')}  side ${slopeStats(sa, sd, ft, g, 'side')}  up-side ${slopeStats(sa, sd, ft, g, 'upside')}  down-side ${slopeStats(sa, sd, ft, g, 'downside')}`,
      );
    }
}

/** One-putt % and expected putts with the V3 model incl. the downhill term. */
import { downGrade } from '../src/putt.js';
function statsV3(ft: number, g: number, angDeg: number, down: number, n = 4000) {
  const H = plane(0, g);
  const D = ft / 3.28084,
    a = (angDeg * Math.PI) / 180;
  const x = D * Math.cos(a),
    zz = D * Math.sin(a);
  const z = makeZ(n, 99);
  const p = readPutt(H, x, zz, 0.02);
  const sd = 0.095 + down * downGrade(H, x, zz);
  let made = 0,
    e = 0;
  for (let i = 0; i < n; i++) {
    const r = rollPutt(
      H,
      x,
      zz,
      p.v * Math.sqrt(Math.max(0.05, 1 + sd * z.g2[i]!)),
      p.th + 0.028 * z.g1[i]!,
      true,
      0.02,
    );
    if (r.holed) {
      made++;
      e += 1;
    } else e += 1 + tablePutts(Math.hypot(r.x, r.z) * 3.28084);
  }
  return { one: (100 * made) / n, putts: e / n };
}
if (mode === 'down') {
  const g = Number(process.argv[3] ?? 0.02);
  for (let down = 0; down <= 40; down += 4) {
    const up = statsV3(8, g, -90, down),
      dn = statsV3(8, g, 90, down),
      us = statsV3(8, g, -45, down),
      ds = statsV3(8, g, 45, down);
    console.log(
      `down=${down}  8ft ${g * 100}%: up ${up.one.toFixed(1)} down ${dn.one.toFixed(1)} gap ${(up.one - dn.one).toFixed(1)} | up-side ${us.one.toFixed(1)} down-side ${ds.one.toFixed(1)} (${(100 * (1 - ds.one / us.one)).toFixed(0)}% less) | putts up ${up.putts.toFixed(3)} down ${dn.putts.toFixed(3)}`,
    );
  }
}
