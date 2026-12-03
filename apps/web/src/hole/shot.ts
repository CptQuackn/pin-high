import * as THREE from 'three';
import * as E from '@pin-high/engine';
import type { Shot } from '../rounds';
import {
  type HoleCtx,
  type ShotApi,
  type Anim,
  type FlightPath,
  type FlightParams,
  type Sfx,
  $,
  buf,
  touch,
  RULES,
  TR,
} from './ctx';

export function initShot(hs: HoleCtx): Omit<ShotApi, 'revealTok'> {
  /* ---------- shot ---------- */
  const fmtFt = (ft: number) =>
    ft < 30 ? Math.floor(ft) + ' ft ' + (Math.round((ft - Math.floor(ft)) * 12) % 12) + ' in' : Math.round(ft) + ' ft';
  /* landing bounces: each hop is lower and shorter than the last */
  function hopOffset(t: number, h0: number) {
    let h = h0,
      dur = 0.5;
    while (h > 0.02) {
      if (t <= dur) {
        const u = t / dur;
        return 4 * h * u * (1 - u);
      }
      t -= dur;
      h *= 0.42;
      dur *= 0.65;
    }
    return 0;
  }
  /* everything about one shot, deterministic: where it lands, how it rolls, and how it should fly */
  function flightParams(sel: E.Selection, g: E.ShotGeom, L: E.Landing, S0: E.Point): FlightParams {
    const spinK = [0.8, 1, 1.25][sel.spin],
      apexK = spinK; /* low spin and draw fly lower, high spin and fade fly higher */
    const bulge =
      -Math.sign(g.curve) *
      Math.min(
        14,
        0.75 * Math.abs(g.curve),
      ); /* a draw starts right of its finish line and bends back left, a fade the opposite; a hard shape bows ~10 yd off the line with a 7i (placeholder size, no iron data found) */
    const cl = E.CLUBS[sel.club],
      kc = E.clamp((g.carry * E.YD) / cl.y, 0.45, 1); /* a softer swing flies lower */
    return {
      bulge,
      H: (cl.h / E.YD) * Math.pow(kc, 0.7) * apexK,
      m0: Math.tan((cl.la * Math.PI) / 180) * apexK,
      m1: Math.tan((cl.ld * Math.PI) / 180) * Math.sqrt(spinK),
      R: Math.hypot(L.x - S0.x, L.z - S0.z),
    }; /* a draw comes down flatter (-6% landing angle per step), a fade steeper */
  }
  function planShot(sel: E.Selection, aim: E.Point, z?: { g1: number; g2: number }): { out: E.Outcome; anim: Anim } {
    const g = hs.geom(sel, aim),
      L = z ? E.landFrom(g, aim, z.g1, z.g2) : E.landFrom(g, aim, 0, 0),
      rec: number[] = [];
    const out = hs.outcomeAt(sel, L, rec);
    if (!rec.length) rec.push(L.x, L.z);
    const S0 = {
      x: hs.H.P.x,
      z: hs.H.P.z,
    }; /* the real tee: the same world point every shot, whatever the camera, wind, shape or aim */
    const Tf = 1.9 + g.carry / 160;
    const hopK =
        (sel.spin === 2 ? 0.5 : sel.spin === 0 ? 1.25 : 1) *
        E.clamp(0.6 + (0.7 * (E.CLUBS[sel.club].rel - 1.92)) / 1.54, 0.6, 1.3),
      h0 = out.s === 'water' || out.s === 'bunker' ? 0 : 0.7 * hopK;
    const fp = flightParams(sel, g, L, S0);
    return { out, anim: Object.assign({ Tf, S0, L, rec, last: 0, h0, t0: 0 }, fp) };
  }
  /* flight arc and landing marker stay on screen after the shot, so "View the green" shows the whole last shot */
  const FLN = 64,
    flGeo = new THREE.BufferGeometry();
  flGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(FLN * 3), 3));
  const flLine = new THREE.Line(
    flGeo,
    new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45, depthTest: false }),
  );
  flLine.renderOrder = 3;
  flLine.frustumCulled = false;
  flLine.visible = false;
  hs.scene.add(flLine);
  const landMark = new THREE.Mesh(
    new THREE.RingGeometry(0.3, 0.44, 24),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      depthTest: false,
      side: THREE.DoubleSide,
    }),
  );
  landMark.rotation.x = -Math.PI / 2;
  landMark.renderOrder = 6;
  landMark.visible = false;
  hs.scene.add(landMark);

  /* ball flight: a ball is launched fast and slows horizontally, so it peaks a little past halfway and comes down steeper than it went up */
  function flightAt(a: FlightPath, t: number) {
    t = E.clamp(t, 0, 1);
    const u = 1 - Math.pow(1 - t, 1.12),
      k = a.bulge * 4 * u * (1 - u),
      gy = hs.yTop(a.L.x, a.L.z) + 0.22;
    return {
      x: E.lerp(a.S0.x, a.L.x, u) + a.L.rx * k,
      z: E.lerp(a.S0.z, a.L.z, u) + a.L.rz * k,
      y: gy + flightH(a, u),
    };
  }
  /* height along the flight: two smooth cubic pieces, rising at the club's launch angle to a peak 62% of the way along, then
   falling to the green at the club's landing angle (steeper for short clubs) */
  function flightH(a: FlightPath, u: number) {
    const xa = 0.62,
      H = a.H,
      R = a.R;
    if (u <= xa) {
      const q = u / xa,
        h = xa * R;
      return (q * q * q - 2 * q * q + q) * h * a.m0 + (-2 * q * q * q + 3 * q * q) * H;
    }
    const q = (u - xa) / (1 - xa),
      h = (1 - xa) * R;
    return (2 * q * q * q - 3 * q * q + 1) * H + (q * q * q - q * q) * h * -a.m1;
  }
  /* soft glow sprite, comet trail and landing particles */
  const glowTex = (function () {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!,
      r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(255,255,255,1)');
    r.addColorStop(0.35, 'rgba(255,255,255,.55)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  })();
  const CT = 30,
    ctGeo = new THREE.BufferGeometry(),
    ctPos = new Float32Array(CT * 3),
    ctCol = new Float32Array(CT * 3);
  ctGeo.setAttribute('position', new THREE.BufferAttribute(ctPos, 3));
  ctGeo.setAttribute('color', new THREE.BufferAttribute(ctCol, 3));
  const comet = new THREE.Points(
    ctGeo,
    new THREE.PointsMaterial({
      size: 0.8,
      map: glowTex,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    }),
  );
  comet.renderOrder = 5;
  comet.frustumCulled = false;
  comet.visible = false;
  hs.scene.add(comet);
  function cometAt(a: FlightPath, t: number) {
    comet.visible = true;
    for (let i = 0; i < CT; i++) {
      const f = flightAt(a, Math.max(0, t - i * 0.011)),
        q = Math.pow(1 - i / CT, 1.7) * (t < 0.03 ? t / 0.03 : 1);
      ctPos[i * 3] = f.x;
      ctPos[i * 3 + 1] = f.y;
      ctPos[i * 3 + 2] = f.z;
      ctCol[i * 3] = q;
      ctCol[i * 3 + 1] = q;
      ctCol[i * 3 + 2] = q * 0.92;
    }
    touch(ctGeo);
    touch(ctGeo, 'color');
  }
  function cometOff() {
    comet.visible = false;
  }
  const NSP = 90,
    spGeo = new THREE.BufferGeometry(),
    spPos = new Float32Array(NSP * 3),
    spCol = new Float32Array(NSP * 3),
    spV = new Float32Array(NSP * 3),
    spLife = new Float32Array(NSP),
    spBase = new Float32Array(NSP * 3);
  spGeo.setAttribute('position', new THREE.BufferAttribute(spPos, 3));
  spGeo.setAttribute('color', new THREE.BufferAttribute(spCol, 3));
  const sparks = new THREE.Points(
    spGeo,
    new THREE.PointsMaterial({
      size: 0.55,
      map: glowTex,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    }),
  );
  sparks.renderOrder = 6;
  sparks.frustumCulled = false;
  hs.scene.add(sparks);
  let spN = 0;
  function sparkAt(x: number, y: number, z: number, hex: number, n: number, speed: number) {
    const c = new THREE.Color(hex);
    for (let k = 0; k < n; k++) {
      const i = spN++ % NSP,
        th = Math.random() * 6.283,
        r = (0.35 + Math.random() * 0.65) * speed;
      spPos[i * 3] = x;
      spPos[i * 3 + 1] = y + 0.1;
      spPos[i * 3 + 2] = z;
      spV[i * 3] = Math.cos(th) * r;
      spV[i * 3 + 1] = (0.5 + Math.random()) * speed * 0.9;
      spV[i * 3 + 2] = Math.sin(th) * r;
      spBase[i * 3] = c.r;
      spBase[i * 3 + 1] = c.g;
      spBase[i * 3 + 2] = c.b;
      spLife[i] = 0.5 + Math.random() * 0.5;
    }
  }
  const ripple = new THREE.Mesh(
    new THREE.RingGeometry(0.9, 1, 40),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  ripple.rotation.x = -Math.PI / 2;
  ripple.renderOrder = 6;
  ripple.visible = false;
  hs.scene.add(ripple);
  let rippleT = -1,
    rippleMax = 3;
  function fxUpdate(dt: number) {
    for (let i = 0; i < NSP; i++) {
      if (spLife[i] > 0) {
        spLife[i] -= dt;
        spV[i * 3 + 1] -= 16 * dt;
        spPos[i * 3] += spV[i * 3] * dt;
        spPos[i * 3 + 1] += spV[i * 3 + 1] * dt;
        spPos[i * 3 + 2] += spV[i * 3 + 2] * dt;
        const q = Math.max(0, spLife[i] * 1.6);
        spCol[i * 3] = spBase[i * 3] * q;
        spCol[i * 3 + 1] = spBase[i * 3 + 1] * q;
        spCol[i * 3 + 2] = spBase[i * 3 + 2] * q;
      } else {
        spCol[i * 3] = spCol[i * 3 + 1] = spCol[i * 3 + 2] = 0;
      }
    }
    touch(spGeo);
    touch(spGeo, 'color');
    if (rippleT >= 0) {
      rippleT += dt;
      const u = rippleT / 0.7;
      if (u >= 1) {
        ripple.visible = false;
        rippleT = -1;
      } else {
        ripple.visible = true;
        ripple.scale.setScalar(0.4 + u * rippleMax);
        ripple.material.opacity = 0.7 * (1 - u) * (1 - u);
      }
    }
  }
  function impactFx(a: Anim) {
    const o = hs.state.outcome!,
      x = a.L.x,
      z = a.L.z,
      y = hs.yTop(x, z) + 0.15,
      water = o.s === 'water',
      sand = o.s === 'bunker';
    const col = water ? 0xcfe8ff : sand ? 0xe6d29a : 0xd2f5a8;
    sparkAt(x, y, z, col, water ? 34 : sand ? 22 : 16, water ? 4.5 : 3.2);
    ripple.position.set(x, y, z);
    ripple.material.color.set(col);
    rippleMax = water ? 4.5 : 2.4;
    rippleT = 0;
    if (water) {
      SFX.splash();
      buzz([40, 30, 60]);
    } else {
      SFX.land(sand);
      buzz(14);
    }
  }
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion:reduce)').matches;
  function buzz(p: number | number[]) {
    try {
      if (navigator.vibrate && SFX.on) navigator.vibrate(p);
    } catch {
      /* vibration unsupported */
    }
  }
  /* sound was removed in the playtest (2026-11-30); SFX keeps its interface and only the flag, which now gates vibration */
  const SFX: Sfx = (function () {
    let on = hs.opts.vibrate !== false;
    const none = () => {};
    return {
      get on() {
        return on;
      },
      set(v: boolean) {
        on = v;
        try {
          localStorage.setItem('pinhigh:snd', v ? '1' : '0');
        } catch {
          /* storage blocked */
        }
      },
      unlock: none,
      strike: none,
      land: none,
      splash: none,
      cup: none,
      tick: none,
      reveal: none,
    };
  })();
  /* confetti */
  const FXC = (function () {
    const cv = $<HTMLCanvasElement>('fx'),
      g = cv.getContext('2d')!;
    interface Bit {
      x: number;
      y: number;
      vx: number;
      vy: number;
      w: number;
      h: number;
      r: number;
      vr: number;
      c: string;
      a: number;
    }
    let P: Bit[] = [],
      run = false,
      W = 0,
      Hh = 0;
    function size() {
      const d = Math.min(2, window.devicePixelRatio || 1);
      W = cv.width = innerWidth * d;
      Hh = cv.height = innerHeight * d;
    }
    function loop() {
      g.clearRect(0, 0, W, Hh);
      const d = Math.min(2, window.devicePixelRatio || 1);
      P = P.filter((p) => p.y < Hh + 40 && p.a > 0);
      for (const p of P) {
        p.vy += 0.35 * d;
        p.vx *= 0.992;
        p.x += p.vx;
        p.y += p.vy;
        p.r += p.vr;
        p.a -= 0.004;
        g.save();
        g.globalAlpha = Math.max(0, Math.min(1, p.a));
        g.translate(p.x, p.y);
        g.rotate(p.r);
        g.fillStyle = p.c;
        g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        g.restore();
      }
      if (P.length) requestAnimationFrame(loop);
      else {
        run = false;
        g.clearRect(0, 0, W, Hh);
      }
    }
    return {
      burst(n: number, palette: string[]) {
        if (reduced) return;
        size();
        const d = Math.min(2, window.devicePixelRatio || 1);
        for (let i = 0; i < n; i++) {
          const side = i % 2 ? 1 : -1;
          P.push({
            x: W / 2 + side * W * 0.18 + (Math.random() - 0.5) * W * 0.1,
            y: Hh * 0.38,
            vx: (Math.random() * 9 + 3) * (Math.random() < 0.5 ? -1 : 1) * d * 0.6 + side * 2 * d,
            vy: -(Math.random() * 13 + 7) * d,
            w: (5 + Math.random() * 5) * d,
            h: (3 + Math.random() * 4) * d,
            r: Math.random() * 6,
            vr: (Math.random() - 0.5) * 0.4,
            c: palette[i % palette.length],
            a: 1.2,
          });
        }
        if (!run) {
          run = true;
          requestAnimationFrame(loop);
        }
      },
    };
  })();
  /* the reveal: score counts up with ticks, then the tier lands */
  hs.revealTok = 0;
  function revealScore(total: number, holed: boolean) {
    const tok = ++hs.revealTok,
      el = $('rTotal'),
      tr = tierOf(total),
      nx = nextTier(total),
      tEl = $('rTier'),
      nEl = $('rNext'),
      card = document.querySelector<HTMLElement>('#result .card');
    tEl.className = 'tier';
    tEl.textContent = '';
    nEl.textContent = '';
    el.className = '';
    const land = () => {
      if (tok !== hs.revealTok) return;
      el.textContent = String(total);
      el.className = 't' + tr.c;
      tEl.textContent = holed ? 'Holed out! · ' + tr.n : tr.n;
      tEl.className = 'tier t' + tr.c + ' on';
      nEl.textContent = nx ? nx[0] - total + ' points from ' + nx[1] : 'Nobody does better on this green';
      const sb = $('scoreBox');
      sb.classList.remove('hit');
      void sb.offsetWidth;
      if (!reduced) sb.classList.add('hit');
      SFX.reveal(tr.c, total >= 985 || holed);
      buzz(total >= 900 ? [30, 50, 30, 50, 60] : total >= 450 ? [25] : [60]);
      if (total >= 900 || holed)
        FXC.burst(total >= 985 || holed ? 130 : 80, ['#ffc83d', '#7be3a0', '#ffffff', '#ff8c72', '#8cc8ff']);
    };
    if (card && !reduced) {
      card.classList.remove('pop');
      void card.offsetWidth;
      card.classList.add('pop');
    }
    if (reduced) {
      land();
      return;
    }
    const d = Math.min(1500, 450 + total * 0.9),
      t0 = performance.now();
    let lastTk = -1;
    el.textContent = '0';
    (function step(now) {
      if (tok !== hs.revealTok) return;
      const u = E.clamp((now - t0) / d, 0, 1),
        e = 1 - Math.pow(1 - u, 3),
        v = Math.round(total * e),
        tk = Math.floor(v / 30);
      el.textContent = String(v);
      if (tk !== lastTk) {
        lastTk = tk;
        SFX.tick(e);
      }
      if (u < 1) requestAnimationFrame(step);
      else land();
    })(t0);
  }
  function setFlight(a: FlightPath) {
    const arr = buf(flGeo);
    for (let i = 0; i < FLN; i++) {
      const f = flightAt(a, i / (FLN - 1));
      arr[i * 3] = f.x;
      arr[i * 3 + 1] = f.y;
      arr[i * 3 + 2] = f.z;
    }
    touch(flGeo);
    landMark.position.set(a.L.x, hs.yTop(a.L.x, a.L.z) + 0.1, a.L.z);
  }
  /* after the shot: the best spot to aim at (gold ring) and where that shot would finish (gold dot) */
  const bestMat = new THREE.MeshBasicMaterial({
    color: 0xffc83d,
    transparent: true,
    opacity: 0.95,
    depthTest: false,
    side: THREE.DoubleSide,
  });
  const bestRing = new THREE.Mesh(new THREE.RingGeometry(0.34, 0.5, 40), bestMat),
    bestDot = new THREE.Mesh(new THREE.CircleGeometry(0.2, 20), bestMat);
  for (const m of [bestRing, bestDot]) {
    m.rotation.x = -Math.PI / 2;
    m.renderOrder = 7;
    m.visible = false;
    hs.scene.add(m);
  }
  function hideBest() {
    bestRing.visible = false;
    bestDot.visible = false;
  }
  function showBest(b: E.BestShot) {
    const o = planShot({ club: b.sel.club, spin: b.sel.spin, shape: b.sel.shape, hand: hs.HAND }, b.aim).out;
    bestRing.position.set(b.aim.x, hs.yTop(b.aim.x, b.aim.z) + 0.14, b.aim.z);
    bestRing.visible = true;
    bestDot.position.set(o.x, hs.yTop(o.x, o.z) + 0.14, o.z);
    bestDot.visible = true;
    const ft = o.s === 'holed' ? 0 : Math.hypot(o.x - hs.H.pin.x, o.z - hs.H.pin.z) * E.FT;
    return { out: o, ft };
  }
  function shoot() {
    if (hs.state.phase !== 'aim') return;
    hideBest();
    const sel = { club: hs.state.club, spin: hs.state.spin, shape: hs.state.shape, hand: hs.HAND },
      aim = hs.state.aim;
    /* the real shot is one random sample from the spread; it is reported at once so leaving mid-shot can't re-roll it */
    const z = { g1: E.gauss(Math.random), g2: E.gauss(Math.random) },
      P = planShot(sel, aim, z);
    hs.state.outcome = P.out;
    hs.state.sel = sel;
    hs.state.aimShot = aim;
    hs.opts.onShot({ sel, aim: { x: aim.x, z: aim.z }, g1: z.g1, g2: z.g2 });
    hs.state.anim = Object.assign({ t0: performance.now() }, P.anim);
    setFlight(hs.state.anim);
    flLine.visible = false;
    landMark.visible = false;
    hs.state.phase = 'flight';
    hs.aimLine.visible = false;
    hs.ell.visible = hs.ellFill.visible = false;
    SFX.unlock();
    SFX.strike();
    buzz(12);
    $<HTMLButtonElement>('shoot').disabled = true;
    hs.trGeo.setDrawRange(0, 0);
    hs.ball.visible = true;
    hs.bshadow.visible = true;
    hs.state.job = hs.analyze(sel, aim);
    hs.state.result = null;
    hs.state.heat = null;
    hs.state.showHeat = false;
    $('pick').hidden = true;
    $('result').hidden = true;
    $('bReopen').hidden = true;
    $('wait').hidden = false;
    beginResultUI();
    requestAnimationFrame(hs.resize);
  }
  /* rebuilds a finished shot without animating it (used when a round is resumed after the shot was taken) */
  function replayShot(sel: Shot['sel'], aim: E.Point, zs: { g1: number; g2: number }) {
    const P = planShot(sel, aim, zs),
      a = P.anim;
    a.t0 = -1e9; /* long past, so the animation loop just draws the finished shot */
    a.landed = true;
    a.cupped = true;
    hs.state.outcome = P.out;
    hs.state.sel = sel;
    hs.state.aimShot = aim;
    hs.state.anim = a;
    hs.state.phase = 'done';
    const n = Math.min(TR - 1, a.rec.length / 2),
      arr = buf(hs.trGeo);
    for (let q = 0; q < n; q++) {
      const rx = a.rec[q * 2],
        rz = a.rec[q * 2 + 1];
      arr[q * 3] = rx;
      arr[q * 3 + 1] = hs.yTop(rx, rz) + 0.1;
      arr[q * 3 + 2] = rz;
    }
    touch(hs.trGeo);
    hs.trGeo.setDrawRange(0, n);
    const x = a.rec[(n - 1) * 2],
      z = a.rec[(n - 1) * 2 + 1],
      gone = P.out.s === 'water' || P.out.s === 'holed';
    hs.ball.position.set(x, hs.yTop(x, z) + 0.22, z);
    hs.ball.visible = !gone;
    hs.bshadow.position.set(x, hs.yTop(x, z) + 0.04, z);
    hs.bshadow.visible = !gone;
    setFlight(a);
    flLine.visible = true;
    landMark.visible = true;
  }
  $('shoot').addEventListener('click', shoot);

  function beginResultUI() {
    $('rWind').hidden = true;
    $('rUsed').textContent = '';
    $('rOut').textContent = '...';
    $('wOut').textContent = '...';
    $('rSub').textContent = '';
    $('rScore').textContent = '-';
    $('rCost').textContent = '';
    $('rBrk').hidden = true;
    $('rTotal').textContent = '-';
    $('rBest').textContent = '';
    $('rHaz').hidden = true;
    $('wBarI').style.width = '0';
  }
  function hazHTML(hz: E.Analysis['hz']) {
    const where = (h: E.HazardShare) =>
      h.holed > 0.5 ? 'Holed' : h.water > 0.5 ? 'Off the island' : h.sand > 0.5 ? 'Sand' : 'Green';
    const row = (l: string, h: E.HazardShare) =>
      '<span class="r">' +
      l +
      '</span><span>' +
      (h.holed > 0.5 ? '0 ft' : h.water > 0.5 ? '-' : Math.round(h.ft) + ' ft') +
      '</span><span class="' +
      (h.water > 0.5 || h.sand > 0.5 ? 'w' : '') +
      '">' +
      where(h) +
      '</span>';
    return (
      '<span></span><span class="h">Leave</span><span class="h">Where</span>' +
      row('You', hz.you) +
      row('Best shot', hz.best)
    );
  }
  /* tiers on the V2 linear score (engine TIERS_V2; design choice, docs/SOURCES.md) */
  const TIERS = E.TIERS_V2.map((t) => [t.min, t.n, t.c] as const);
  function tierOf(sc: number) {
    for (const t of TIERS) if (sc >= t[0]) return { min: t[0], n: t[1], c: t[2] };
    return { min: 0, n: 'Wrong read', c: 1 };
  }
  function nextTier(sc: number) {
    let nx: (typeof TIERS)[number] | null = null;
    for (const t of TIERS) {
      if (t[0] > sc) nx = t;
    }
    return nx;
  }
  function showResult() {
    $('wait').hidden = true;
    $('result').hidden = false;
    $('bReopen').hidden = true;
  }
  function finishAnalysis(res: E.Analysis) {
    const o = hs.state.outcome!,
      sc = E.scoreHoleV2(hs.H, res, o, RULES),
      cost = sc.cost,
      total = sc.total;
    hs.state.result = { res, cost, total };
    hs.state.heat = res.heat;
    $('rTotal').textContent = String(total);
    $('rUsed').textContent = usedText(hs.state.sel!);
    $('rScore').innerHTML = cost.toFixed(2);
    $('rCost').textContent = '';
    /* why the hole scored what it did: half the decision (expected strokes to hole out, averaged over the
       spread), half where this ball finished, both on the same scale (best shot 1000, water 0) */
    {
      const wet = (v: number) => v >= E.WATER_EV;
      const best = res.pro.ev2,
        ball = o.s === 'holed' ? 0 : hs.evOf(o);
      $('rBrk').innerHTML =
        '<span>Decision</span><b>' +
        sc.decisionScore +
        '</b><small>' +
        (wet(res.mine) ? 'ends in the water' : res.mine.toFixed(2) + ' strokes to hole out on average') +
        '</small>' +
        '<span>Ball</span><b>' +
        sc.ballScore +
        '</b><small>' +
        (o.s === 'holed' ? 'holed' : wet(ball) ? 'in the water' : ball.toFixed(2) + ' strokes from where it stopped') +
        '</small>' +
        '<span>Best shot</span><b>1000</b><small>' +
        best.toFixed(2) +
        ' strokes on average</small>';
      $('rBrk').hidden = false;
    }
    $('rHaz').innerHTML = hazHTML(res.hz);
    $('rHaz').hidden = false;
    /* the best shot is shown in practice only (Keven, 2026-11-30) */
    if (hs.custom) {
      const b = res.best;
      showBest(b);
      $('rBest').innerHTML = '<b>Best shot</b> ' + usedText(b.sel) + ' \u00b7 gold ring';
    }
    showResult();
    hs.opts.onResult({
      total,
      tier: tierOf(total).n,
      cost,
      ball: sc.ball,
      decisionScore: sc.decisionScore,
      ballScore: sc.ballScore,
      s: o.s,
      ft: o.s === 'holed' || o.s === 'water' ? null : Math.hypot(o.x - hs.H.pin.x, o.z - hs.H.pin.z) * E.FT,
      out: outcomeText(o).main,
      sel: hs.state.sel!,
      aim: { x: hs.state.aimShot!.x, z: hs.state.aimShot!.z },
    });
    revealScore(total, o.s === 'holed');
  }
  function usedText(s: E.Selection) {
    return E.CLUBS[s.club].n + ' · ' + E.SPIN[s.spin].n + ' spin · ' + E.SHAPE[s.shape].n;
  }
  function outcomeText(o: E.Outcome) {
    if (o.s === 'holed') return { main: 'Holed out', sub: 'Nothing left to play', cls: 'good' };
    if (o.s === 'water')
      return {
        main: hs.H.inWater(o.x, o.z) ? 'In the water' : 'Off the island',
        sub: 'Penalty and a drop',
        cls: 'bad',
      };
    const ft = Math.hypot(o.x - hs.H.pin.x, o.z - hs.H.pin.z) * E.FT;
    if (o.s === 'bunker')
      return {
        main: hs.H.inSand(o.x, o.z) ? 'In the sand' : 'In the rough',
        sub: fmtFt(ft) + ' from the pin',
        cls: 'bad',
      };
    let sub = hs.H.edgeR(o.x, o.z) < E.CW ? 'from the pin \u00b7 in the collar rough' : 'from the pin';
    if (o.near) {
      const mph = (o.near.v * 2.237).toFixed(1);
      if (o.near.d < E.CUPR) {
        const vmax = ((1.75 * Math.sqrt(1 - (o.near.d / E.CUPR) ** 2) + 0.15) * 2.237).toFixed(1);
        sub += ' \u00b7 rolled over the hole at ' + mph + ' mph, needed under ' + vmax + ' to drop';
      } else sub += ' \u00b7 grazed the hole at ' + mph + ' mph';
    }
    return { main: fmtFt(ft), sub, cls: '' };
  }
  function showOutcome() {
    const t = outcomeText(hs.state.outcome!);
    const el = $('rOut');
    el.textContent = t.main;
    el.className = 'v ' + t.cls;
    $('rSub').textContent = t.sub;
    $('wOut').textContent = t.main;
  }

  return {
    hopOffset,
    flightParams,
    flLine,
    landMark,
    flightAt,
    cometAt,
    cometOff,
    sparkAt,
    fxUpdate,
    impactFx,
    buzz,
    SFX,
    hideBest,
    replayShot,
    beginResultUI,
    finishAnalysis,
    showOutcome,
  };
}
