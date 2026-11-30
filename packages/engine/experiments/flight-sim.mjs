/* global console */
/* Ball-flight simulation to size how a draw/fade interacts with crosswind (exploration, not engine code).
 *
 * Sourced inputs:
 *  - Ball: 45.93 g, 42.67 mm (Rules of Golf limits: max 1.620 oz, min 1.680 in).
 *  - Air: 1.225 kg/m^3 (ISA sea level, 15 C).
 *  - Calibration targets: TrackMan PGA Tour averages, 5i to PW (ball speed, launch, spin, carry, max height,
 *    landing angle). https://support.trackmangolf.com/hc/en-us/article_attachments/7349802113051
 *  - Validation: TrackMan spin-axis page (150 yd shot, 10 deg axis ~ 11 yd curve; 200 yd ~ 15 yd).
 *
 * Fitted (not sourced): lift/drag coefficients CD = a + b*S, CL = c + d*S (S = r*omega/v), and a spin decay
 * time constant. They are fitted to the TrackMan targets above. Wind is uniform with height (no gradient).
 *
 * Run: node experiments/flight-sim.mjs
 */
const M = 0.04593,
  R = 0.021335,
  A = Math.PI * R * R,
  RHO = 1.225,
  G = 9.81;
const MPH = 0.44704,
  YD = 0.9144;
// TrackMan PGA Tour: club, ball mph, launch deg (from CLUBS), spin rpm, carry yd, height yd, landing deg
const TM = [
  ['5i', 132, 12.1, 5361, 194, 31, 49],
  ['6i', 127, 14.1, 6231, 183, 30, 50],
  ['7i', 120, 16.3, 7097, 172, 32, 50],
  ['8i', 115, 18.1, 7998, 160, 31, 50],
  ['9i', 109, 20.4, 8647, 148, 30, 51],
  ['PW', 102, 24.2, 9304, 136, 29, 52],
];

/* x forward, y up, z right. axisDeg > 0 tilts the spin axis so the ball curves right (fade for a right-hander).
   wind: {x, z} m/s, the air's velocity (z > 0 blows left-to-right). Returns landing info at y = 0. */
function fly(p, mph, launch, rpm, axisDeg = 0, wind = { x: 0, z: 0 }) {
  const [a, b, c, d, tau] = p;
  const v0 = mph * MPH,
    la = (launch * Math.PI) / 180;
  let s = [0, 0, 0, v0 * Math.cos(la), v0 * Math.sin(la), 0];
  const w0 = (rpm * 2 * Math.PI) / 60,
    ax = (axisDeg * Math.PI) / 180;
  const dt = 0.002;
  let t = 0,
    hMax = 0;
  const deriv = (st, tt) => {
    const vx = st[3] - wind.x,
      vy = st[4],
      vz = st[5] - wind.z;
    const v = Math.hypot(vx, vy, vz);
    const w = w0 * Math.exp(-tt / tau);
    const S = (R * w) / v;
    const CD = a + b * S,
      CL = c + d * S;
    const k = (0.5 * RHO * A * v) / M;
    // backspin axis: horizontal, perpendicular to the ball's horizontal travel, tilted by ax about the travel line
    const hx = st[3],
      hz = st[5],
      hn = Math.hypot(hx, hz) || 1;
    // omega x v gives lift; tilting the axis by ax adds a sideways component
    const bx = -hz / hn,
      bz = hx / hn; // backspin axis is +z for a ball moving +x
    const ox = bx * Math.cos(ax),
      oy = -Math.sin(ax),
      oz = bz * Math.cos(ax);
    // lift direction = omega_hat x v_rel_hat
    let lx = oy * vz - oz * vy,
      ly = oz * vx - ox * vz,
      lz = ox * vy - oy * vx;
    const ln = Math.hypot(lx, ly, lz) || 1;
    lx /= ln;
    ly /= ln;
    lz /= ln;
    return [
      st[3],
      st[4],
      st[5],
      -k * CD * vx + k * CL * v * lx,
      -G - k * CD * vy + k * CL * v * ly,
      -k * CD * vz + k * CL * v * lz,
    ];
  };
  for (let i = 0; i < 20000; i++) {
    const k1 = deriv(s, t);
    const s2 = s.map((x, j) => x + (dt / 2) * k1[j]);
    const k2 = deriv(s2, t + dt / 2);
    const s3 = s.map((x, j) => x + (dt / 2) * k2[j]);
    const k3 = deriv(s3, t + dt / 2);
    const s4 = s.map((x, j) => x + dt * k3[j]);
    const k4 = deriv(s4, t + dt);
    const n = s.map((x, j) => x + (dt / 6) * (k1[j] + 2 * k2[j] + 2 * k3[j] + k4[j]));
    t += dt;
    if (n[1] < 0) {
      const f = s[1] / (s[1] - n[1]);
      const L = s.map((x, j) => x + f * (n[j] - x));
      const hv = Math.hypot(L[3], L[5]);
      return {
        carry: Math.hypot(L[0], L[2]) / YD,
        x: L[0] / YD,
        z: L[2] / YD,
        height: hMax / YD,
        land: (Math.atan2(-L[4], hv) * 180) / Math.PI,
        vx: L[3],
        vz: L[5],
        t,
      };
    }
    s = n;
    hMax = Math.max(hMax, s[1]);
  }
  throw new Error('no landing');
}

function err(p) {
  if (p[4] < 2 || p[0] < 0.1 || p[2] < -0.2) return 1e9;
  let e = 0;
  for (const [, mph, la, rpm, carry, h, ld] of TM) {
    const r = fly(p, mph, la, rpm);
    e += ((r.carry - carry) / 2) ** 2 + ((r.height - h) / 1) ** 2 + ((r.land - ld) / 1) ** 2;
  }
  return e;
}

function nelderMead(f, x0, steps, iters = 600) {
  let pts = [x0, ...x0.map((_, i) => x0.map((v, j) => (i === j ? v + steps[j] : v)))].map((x) => ({ x, f: f(x) }));
  for (let it = 0; it < iters; it++) {
    pts.sort((p, q) => p.f - q.f);
    const n = x0.length,
      c = x0.map((_, j) => pts.slice(0, n).reduce((s, p) => s + p.x[j], 0) / n);
    const w = pts[n],
      lin = (t) => c.map((v, j) => v + t * (w.x[j] - v));
    const r = { x: lin(-1) };
    r.f = f(r.x);
    if (r.f < pts[0].f) {
      const e = { x: lin(-2) };
      e.f = f(e.x);
      pts[n] = e.f < r.f ? e : r;
    } else if (r.f < pts[n - 1].f) pts[n] = r;
    else {
      const k = { x: lin(0.5) };
      k.f = f(k.x);
      if (k.f < w.f) pts[n] = k;
      else
        pts = pts.map((p, i) =>
          i === 0 ? p : ((q) => ({ x: q, f: f(q) }))(p.x.map((v, j) => pts[0].x[j] + 0.5 * (v - pts[0].x[j]))),
        );
    }
  }
  pts.sort((p, q) => p.f - q.f);
  return pts[0];
}

const fit = nelderMead(err, [0.22, 0.3, 0.05, 0.9, 20], [0.05, 0.2, 0.05, 0.3, 10], 1500);
const P = fit.x;
const out = [];
const log = (...a) => out.push(a.join(' '));
log(
  'fitted CD = %a + %b S, CL = %c + %d S, spin tau (s):'.replace(/%./g, '#'),
  P.map((v) => v.toFixed(4)).join(', '),
  ' err',
  fit.f.toFixed(2),
);
log('\nCalibration vs TrackMan PGA Tour (sim / TrackMan):');
log('club  carry yd     height yd    landing deg');
for (const [n, mph, la, rpm, carry, h, ld] of TM) {
  const r = fly(P, mph, la, rpm);
  log(
    n.padEnd(5),
    `${r.carry.toFixed(0)} / ${carry}`.padEnd(12),
    `${r.height.toFixed(0)} / ${h}`.padEnd(12),
    `${r.land.toFixed(0)} / ${ld}`,
  );
}

// validation: TrackMan spin-axis page, 150 yd shot -> 9i-ish, 200 yd shot -> 5i-ish
log('\nValidation vs TrackMan spin-axis page (curve yd at 10 deg axis):');
for (const [n, target] of [
  ['9i', 11],
  ['5i', 15],
]) {
  const c = TM.find((r) => r[0] === n);
  const r = fly(P, c[1], c[2], c[3], 10);
  log(`${n} carry ${r.carry.toFixed(0)} yd: sim ${r.z.toFixed(1)} yd, TrackMan ~${target} yd (150/200 yd shot)`);
}

// shape vs crosswind. Game "Draw"/"Fade" = curve 4.5% of distance; find the axis that gives that in calm air.
function axisFor(c, pct) {
  let lo = 0,
    hi = 30;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2,
      r = fly(P, c[1], c[2], c[3], m);
    if (r.z / r.carry < pct) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}
log('\nShape vs crosswind, 10 mph left-to-right (wind pushes the ball right). Right-handed: draw curves left.');
log(
  'Drift = how far the wind moved the landing vs the same shot in calm air. "Side speed" = sideways ball speed at landing (mph, + = right).',
);
for (const n of ['7i', 'PW', '5i']) {
  const c = TM.find((r) => r[0] === n);
  const ax1 = axisFor(c, 0.045);
  log(`\n${n} (Draw/Fade = ${ax1.toFixed(1)} deg spin axis, Hard = ${axisFor(c, 0.09).toFixed(1)} deg)`);
  log('shape        drift yd  carry chg yd  landing deg  side speed calm -> wind');
  for (const [name, axd] of [
    ['Hard draw', -axisFor(c, 0.09)],
    ['Draw', -ax1],
    ['Neutral', 0],
    ['Fade', ax1],
    ['Hard fade', axisFor(c, 0.09)],
  ]) {
    const calm = fly(P, c[1], c[2], c[3], axd);
    const wind = fly(P, c[1], c[2], c[3], axd, { x: 0, z: 10 * MPH });
    log(
      name.padEnd(12),
      (wind.z - calm.z).toFixed(2).padStart(7),
      (wind.carry - calm.carry).toFixed(2).padStart(12),
      `${calm.land.toFixed(1)} -> ${wind.land.toFixed(1)}`.padStart(16),
      `${(calm.vz / MPH).toFixed(1)} -> ${(wind.vz / MPH).toFixed(1)}`.padStart(18),
    );
  }
}
// sensitivity: spin decay off
const fitNo = nelderMead((p) => err([...p, 1e6]), P.slice(0, 4), [0.05, 0.2, 0.05, 0.3], 1200);
const Pn = [...fitNo.x, 1e6];
const c7 = TM[2];
const axN = (() => {
  let lo = 0,
    hi = 30;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2,
      r = fly(Pn, c7[1], c7[2], c7[3], m);
    if (r.z / r.carry < 0.045) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
})();
log(
  '\nSensitivity, no spin decay (refit err ' +
    fitNo.f.toFixed(2) +
    '), 7i drift yd: ' +
    [
      ['Draw', -axN],
      ['Neutral', 0],
      ['Fade', axN],
    ]
      .map(
        ([nm, a]) =>
          nm +
          ' ' +
          (fly(Pn, c7[1], c7[2], c7[3], a, { x: 0, z: 10 * MPH }).z - fly(Pn, c7[1], c7[2], c7[3], a).z).toFixed(2),
      )
      .join(', '),
);
console.log(out.join('\n'));
