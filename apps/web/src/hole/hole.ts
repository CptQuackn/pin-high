/* eslint-disable */
// @ts-nocheck
/*
 * The 3D hole screen. Ported from the v118 prototype (legacy/src/js/10..70 and body.html) with the playtest
 * changes of 2026-11-30 (experiments/playtest/build.cjs: layout B, spread ring, no sound, V2 scoring) and wired
 * to @pin-high/engine with rules V3 (V2 plus simulated putting). The legacy code relied on engine globals; the shim at the top of
 * mountHole() gives it the same names, bound to this hole and V3.
 *
 * Debt: untyped (ts-nocheck), kept close to the prototype so the port could be checked line by line. Splitting it into typed modules (scene, camera/aim, controls, flight, result) is the next step.
 */
import * as THREE from 'three';
import * as E from '@pin-high/engine';
import BODY from './body.html?raw';
import './hole.css';

export function mountHole(opts) {
  'use strict';
  const root = opts.root;
  root.id = 'hole';
  root.innerHTML = BODY;
  let alive = true;
  const offs = [];
  const on = (t, ev, fn, o) => {
    t.addEventListener(ev, fn, o);
    offs.push(() => t.removeEventListener(ev, fn, o));
  };

  /* ---------- engine shim: legacy global names, bound to this hole and rules V3 ---------- */
  const R = E.V3;
  const { YD, FT, G, K, SG, FRM, CW, COLLAR, CUPR, BEV, CLUBS, SPIN, SHAPE, NEU, WATER_EV, clamp, lerp, gauss } = E;
  const VE = 5,
    TH = 0.48,
    PB = 2.6; /* legacy view constants: vertical exaggeration of the green, island slab thickness (m), roll playback speed */
  let H = null,
    HAND = opts.hand === 'L' ? 'L' : 'R';
  const withHand = (sel) => (sel.hand ? sel : Object.assign({}, sel, { hand: HAND }));
  const handSign = (sel) => (((sel && sel.hand) || HAND) === 'L' ? -1 : 1);
  const geom = (sel, aim) => E.geom(H, withHand(sel), aim, R);
  const landFrom = E.landFrom;
  const outcomeAt = (sel, L, rec) => E.outcomeAt(H, withHand(sel), L, rec, false, R);
  const evOf = (o) => E.evOf(H, o, R);
  const analyze = (sel, aim) => E.analyze(H, withHand(sel), aim, { rules: R });
  const SPREAD = 'swing',
    MAXSW = R.maxSwing,
    MINSW = R.minSwing;

  const $ = (id) => document.getElementById(id);
  const pad = (n) => String(n).padStart(2, '0');
  const custom = opts.mode === 'practice'; /* practice: replay the hole and see the best shot */
  const dateStr = opts.key,
    dateLabel = opts.label;
  H = E.makeHole(dateStr);

  const state = {
    club: 2,
    spin: 1,
    shape: NEU,
    aim: { x: H.pin.x, z: H.pin.z },
    phase: 'aim',
    slope: true,
    acc: false,
    heat: null,
    showHeat: false,
    practice: custom,
    anim: null,
    outcome: null,
    result: null,
    job: null,
  };

  /* ---------- renderer / scene ---------- */
  const cv = $('gl');
  const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(34, 1, 0.5, 700);
  scene.add(new THREE.HemisphereLight(0xeaf2f7, 0x2b3a33, 0.6));
  const sun = new THREE.DirectionalLight(0xfff1dc, 0.6);
  sun.position.set(-22, 26, 14);
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xb8c4e0, 0.85);
  fill.position.set(14, -20, 18);
  scene.add(fill);
  const yTop = (x, z) => VE * H.hv(x, z);

  /* island mesh */
  const S = H.S,
    NR = 120,
    NS = 360,
    TAU = Math.PI * 2;
  function buildIsland() {
    const pos = [],
      uv = [],
      idx = [];
    pos.push(0, yTop(0, 0), 0);
    for (let i = 1; i <= NR; i++) {
      const f = i / NR;
      for (let k = 0; k < NS; k++) {
        const th = (k / NS) * TAU,
          ro = H.vOutline(th) * f,
          x = Math.cos(th) * ro,
          z = Math.sin(th) * ro;
        pos.push(x, yTop(x, z), z);
      }
    }
    for (let n = 0; n < pos.length / 3; n++) uv.push((pos[3 * n] + S) / (2 * S), (pos[3 * n + 2] + S) / (2 * S));
    const rv = (i, k) => 1 + (i - 1) * NS + (k % NS);
    for (let k = 0; k < NS; k++) idx.push(0, rv(1, k + 1), rv(1, k));
    for (let i = 1; i < NR; i++)
      for (let k = 0; k < NS; k++) {
        const a = rv(i, k),
          b = rv(i, k + 1),
          c = rv(i + 1, k),
          d = rv(i + 1, k + 1);
        idx.push(a, b, c, b, d, c);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }
  const topGeo = buildIsland();
  const canvas2 = document.createElement('canvas');
  canvas2.width = canvas2.height = 1024;
  const tex = new THREE.CanvasTexture(canvas2);
  tex.flipY = false;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const topMesh = new THREE.Mesh(topGeo, new THREE.MeshLambertMaterial({ map: tex }));
  scene.add(topMesh);

  function buildSkirt() {
    const M = 26,
      NK = NS,
      pos = [],
      col = [],
      idx = [];
    const cTop = new THREE.Color(0x322a20),
      cMid = new THREE.Color(0x251f1b),
      cLow = new THREE.Color(0x151419),
      cA = new THREE.Color(0x3a3126),
      cc = new THREE.Color();
    const nz = (th, f, sd) =>
      Math.sin(5 * th + 3 * f + sd) * 0.5 +
      Math.sin(9 * th - 2.3 * f + sd * 2) * 0.3 +
      Math.sin(17 * th + 5.1 * f - sd) * 0.2;
    const ring = (j, k) => j * NK + (k % NK);
    for (let j = 0; j <= M; j++) {
      const f = j / M,
        band = Math.floor(f * 9) % 2;
      cc.copy(cTop)
        .lerp(cMid, Math.min(1, f * 1.6))
        .lerp(cLow, Math.max(0, (f - 0.45) / 0.55));
      if (band) cc.lerp(cA, 0.0).multiplyScalar(0.9);
      for (let k = 0; k < NK; k++) {
        const th = (k / NK) * TAU,
          ro = H.vOutline(th),
          r = nz(th, f, 1.7);
        const aa = (f * Math.PI) / 2,
          sc = (0.4 + 0.6 * Math.cos(aa)) * (1 - 0.09 * (0.5 + 0.5 * r) * Math.min(1, f * 4));
        const ex = Math.cos(th) * ro,
          ez = Math.sin(th) * ro,
          y0 = yTop(ex, ez);
        const drop = TH + 4.6 * Math.sin(aa) * (1 + 0.1 * nz(th, 0, 4)) + 0.3 * r * f;
        pos.push(ex * sc, y0 - drop, ez * sc);
        const sh = 1 + 0.12 * nz(th, f, 9);
        col.push(cc.r * sh, cc.g * sh, cc.b * sh);
      }
    }
    for (let j = 0; j < M; j++)
      for (let k = 0; k < NK; k++) {
        const a = ring(j, k),
          b = ring(j, k + 1),
          c = ring(j + 1, k),
          d = ring(j + 1, k + 1);
        idx.push(a, b, c, b, d, c);
      }
    const cb = pos.length / 3;
    pos.push(0, yTop(0, 0) - TH - 4.9, 0);
    col.push(cLow.r * 0.8, cLow.g * 0.8, cLow.b * 0.8);
    for (let k = 0; k < NK; k++) idx.push(cb, ring(M, k), ring(M, k + 1));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  }
  scene.add(buildSkirt());
  /* vertical slab edge: turf lip over soil */
  (function () {
    const pos = [],
      col = [],
      idx = [],
      lip = new THREE.Color().setRGB(0.1, 0.24, 0.17),
      mid = new THREE.Color(0x2c2a1f),
      bot = new THREE.Color(0x322a20),
      cc = new THREE.Color(),
      R = 3;
    for (let j = 0; j <= R; j++) {
      const f = j / R;
      if (j === 0) cc.copy(lip);
      else if (j === 1) cc.copy(lip);
      else if (j === 2) cc.copy(mid);
      else cc.copy(bot);
      for (let k = 0; k < NS; k++) {
        const th = (k / NS) * TAU,
          ro = H.vOutline(th) - (j < 2 ? 0.04 : 0),
          ex = Math.cos(th) * ro,
          ez = Math.sin(th) * ro,
          y0 = yTop(ex, ez);
        const y = j === 0 ? y0 : y0 - TH * (j === 1 ? 0.3 : j === 2 ? 0.62 : 1);
        pos.push(ex, y, ez);
        col.push(cc.r, cc.g, cc.b);
      }
    }
    for (let j = 0; j < R; j++)
      for (let k = 0; k < NS; k++) {
        const a = j * NS + k,
          b = j * NS + ((k + 1) % NS),
          c = (j + 1) * NS + k,
          d = (j + 1) * NS + ((k + 1) % NS);
        idx.push(a, c, b, b, c, d);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    scene.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  })();

  /* hazards beside the green: sand bunkers and ponds, each a small sunken patch attached to the island edge */
  const HZ = (function () {
    const NA = 72,
      lip = [0.21, 0.42, 0.29],
      turf = [0.15, 0.33, 0.23];
    const kinds = {
      sand: { f: [0.86, 0.76, 0.52], e: [0.72, 0.62, 0.42] },
      water: { f: [0.16, 0.48, 0.62], e: [0.12, 0.38, 0.52] },
    };
    const rock = [
      [0.4, 0.33, 0.25],
      [0.3, 0.26, 0.23],
      [0.2, 0.19, 0.23],
    ];
    /* the hazards themselves are painted into the island texture and sunk into its surface */
    /* an island green stands in water */
    let ring = null;
    if (H.waterAround) {
      const wy = -1.7,
        R = H.Rmax * 2.3;
      const cv = document.createElement('canvas');
      cv.width = cv.height = 256;
      const cx = cv.getContext('2d'),
        gr = cx.createRadialGradient(128, 128, 40, 128, 128, 128);
      gr.addColorStop(0, 'rgba(44,102,112,.95)');
      gr.addColorStop(0.55, 'rgba(44,102,112,.8)');
      gr.addColorStop(1, 'rgba(44,102,112,0)');
      cx.fillStyle = gr;
      cx.fillRect(0, 0, 256, 256);
      const w = new THREE.Mesh(
        new THREE.PlaneGeometry(2 * R, 2 * R),
        new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false }),
      );
      w.rotation.x = -Math.PI / 2;
      w.position.y = wy;
      w.renderOrder = -1;
      scene.add(w);
      ring = [0, 1, 2].map((i) => {
        const m = new THREE.Mesh(
          new THREE.RingGeometry(0.97, 1, 96),
          new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }),
        );
        m.rotation.x = -Math.PI / 2;
        m.position.y = wy + 0.02;
        scene.add(m);
        return m;
      });
    }
    return {
      update(now) {
        if (!ring) return;
        const t = now / 1000;
        ring.forEach((m, i) => {
          const u = (t * 0.12 + i / 3) % 1,
            r = H.Rmax * (1.15 + 1.0 * u);
          m.scale.setScalar(r);
          m.material.opacity = 0.32 * Math.sin(Math.PI * u);
        });
      },
    };
  })();

  /* 3D grass: thousands of short instanced blades on the rim of rough. They sway a little downwind. */
  const GRASS = (function () {
    const rn = (function () {
      let sd = 5;
      return () => {
        sd = (sd + 0x6d2b79f5) | 0;
        let t = Math.imul(sd ^ (sd >>> 15), 1 | sd);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    })();
    /* one blade: 3 quads and a tip, 1 unit tall, bent forward, dark at the root and lighter at the tip */
    const lv = [
        [0, 0.34],
        [0.34, 0.31],
        [0.68, 0.27],
        [1, 0.23],
      ],
      pos = [],
      col = [],
      idx = [],
      dk = [1, 1, 1],
      lt = [1, 1, 1];
    lv.forEach(([y, w], k) => {
      const z = 0.35 * y * y,
        c = dk.map((d, q) => d + (lt[q] - d) * y);
      if (w > 0) {
        pos.push(-w, y, z, w, y, z);
        col.push(...c, ...c);
      } else {
        pos.push(0, y, z);
        col.push(...c);
      }
    });
    idx.push(0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4, 4, 5, 6, 5, 7, 6);
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    bg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    bg.setIndex(idx);
    bg.computeVertexNormals();
    let per = 0;
    for (let k = 0; k < 720; k++) per += (H.outline((k / 720) * TAU) * TAU) / 720;
    const nMain = Math.min(42000, Math.round(per * CW * 36)),
      nCol = H.hazards.reduce((a, h) => a + Math.round(TAU * Math.sqrt((h.aT * h.aT + h.aN * h.aN) / 2) * CW * 60), 0),
      n = nMain + nCol,
      mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, flatShading: true });
    const U = {
      uT: { value: 0 },
      uWind: { value: new THREE.Vector2(H.wind.x, H.wind.z) },
      uK: { value: 0.025 + 0.005 * H.wind.mph },
    };
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uT = U.uT;
      sh.uniforms.uWind = U.uWind;
      sh.uniforms.uK = U.uK;
      sh.vertexShader = sh.vertexShader
        .replace('void main() {', 'uniform float uT;uniform vec2 uWind;uniform float uK;\nvoid main() {')
        .replace(
          '#include <project_vertex>',
          `vec4 mvPosition=vec4(transformed,1.);
      #ifdef USE_INSTANCING
      mvPosition=instanceMatrix*mvPosition;
      #endif
      float sw=position.y*position.y*uK*(.7+.5*sin(uT*2.3+mvPosition.x*.9+mvPosition.z*.7));
      mvPosition.xz+=uWind*sw;
      mvPosition=modelViewMatrix*mvPosition;gl_Position=projectionMatrix*mvPosition;`,
        );
    };
    const mesh = new THREE.InstancedMesh(bg, mat, n),
      m4 = new THREE.Matrix4(),
      q = new THREE.Quaternion(),
      sc = new THREE.Vector3(),
      ps = new THREE.Vector3(),
      ey = new THREE.Vector3(0, 1, 0),
      c = new THREE.Color();
    const PAL = [
      [0.19, 0.385, 0.265],
      [0.21, 0.42, 0.29],
      [0.23, 0.455, 0.315],
    ];
    let put = 0;
    for (let t = 0; t < nMain * 3 && put < nMain; t++) {
      const th = rn() * TAU,
        ro = H.outline(th),
        fe = 0.04 + rn() * (CW - 0.04),
        r = ro - fe,
        x = Math.cos(th) * r,
        z = Math.sin(th) * r;
      if (H.hazards.some((h) => H.hq(h, x, z) < (h.ap + 0.15) * (h.ap + 0.15)))
        continue; /* no rim grass between the green and a hazard */
      const hgt = 0.16 + rn() * 0.14; /* short: about 0.16 to 0.3 */
      q.setFromAxisAngle(ey, rn() * TAU);
      sc.set(hgt * 0.9, hgt * (0.85 + (0.3 * fe) / CW), hgt * 0.9);
      ps.set(x, yTop(x, z) - 0.01, z);
      m4.compose(ps, q, sc);
      mesh.setMatrixAt(put, m4);
      c.setRGB(...PAL[(rn() * 3) | 0]);
      mesh.setColorAt(put, c);
      put++; /* cartoon: one flat colour per blade, three tones */
    }
    /* grass wraps around each hazard instead: a collar following the edge of the sand or pond */
    for (const h of H.hazards) {
      const cnt = Math.round(TAU * Math.sqrt((h.aT * h.aT + h.aN * h.aN) / 2) * CW * 60),
        rm = Math.sqrt(h.aT * h.aN);
      for (let t = 0; t < cnt; t++) {
        const f = rn() * TAU,
          w = 1.07 + (rn() * CW) / rm,
          wb = 1 + 0.07 * Math.sin(3 * f + h.ph) + 0.04 * Math.sin(5 * f + 2 * h.ph),
          u = Math.cos(f) * h.aT * wb * w,
          v = Math.sin(f) * h.aN * wb * w,
          x = h.cx + h.Tx * u + h.nx * v,
          z = h.cz + h.Tz * u + h.nz * v;
        if (
          H.inIsland(x, z) ||
          Math.hypot(x, z) > H.vOutline(Math.atan2(z, x)) - 0.12 ||
          H.hazards.some((o) => o !== h && H.hq(o, x, z) < 1.2)
        )
          continue;
        const fe = (w - 1.07) * rm,
          hgt = 0.16 + rn() * 0.14;
        q.setFromAxisAngle(ey, rn() * TAU);
        sc.set(hgt * 0.9, hgt * (0.85 + (0.3 * fe) / CW), hgt * 0.9);
        ps.set(x, yTop(x, z) - 0.01, z);
        m4.compose(ps, q, sc);
        mesh.setMatrixAt(put, m4);
        c.setRGB(...PAL[(rn() * 3) | 0]);
        mesh.setColorAt(put, c);
        put++;
      }
    }
    mesh.count = put;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return {
      update(now) {
        U.uT.value = now / 1000;
      },
    };
  })();

  /* soft ground shadow under the island */
  (function () {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const x = c.getContext('2d');
    const g = x.createRadialGradient(64, 64, 6, 64, 64, 62);
    g.addColorStop(0, 'rgba(0,0,0,.34)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 128, 128);
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(H.Rmax * 3.1, H.Rmax * 3.1),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }),
    );
    m.rotation.x = -Math.PI / 2;
    m.position.y = -7.4;
    scene.add(m);
  })();

  /* pin and cup */
  /* wind ribbons in three sizes (5 medium, 7 small): thin, tapered, soft-edged bands with a bright head and a long fading tail.
   Each sweeps downwind on one gentle curve, always turned to face the camera, over the island only, fading in and out.
   They show direction and strength only; the wind itself stays constant. */
  const WFX = (function () {
    const M = 28,
      W = H.wind,
      rx = -W.z,
      rz = W.x,
      sp0 = 0.8 + 0.32 * W.mph,
      L0 = 2.2 + 0.35 * W.mph,
      out = [];
    const SIZES = [{ c: 11, ln: 0.91, wd: 0.385, h: [0.9, 2.8], life: [3.2, 5], sp: 1, op: 0.85, am: 0.7 }];
    const rnd = (a, b) => a + Math.random() * (b - a);
    const onG = (x, z) => H.inIsland(x, z) && !H.inBunker(x, z);
    const vs =
      'attribute float a;attribute float v;varying float vA;varying float vV;void main(){vA=a;vV=v;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}';
    const fs =
      'uniform float uOp;varying float vA;varying float vV;void main(){float s=pow(max(0.,1.-abs(vV)),1.6);gl_FragColor=vec4(vec3(1.),vA*s*uOp);}';
    const idx = [];
    for (let i = 0; i < M - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const cx = new Float32Array(M),
      cy = new Float32Array(M),
      cz = new Float32Array(M);
    let slot = 0;
    const total = SIZES.reduce((a, S) => a + S.c, 0);
    for (const S of SIZES)
      for (let n = 0; n < S.c; n++) {
        const si = slot++;
        const g = new THREE.BufferGeometry(),
          al = new Float32Array(M * 2),
          vv = new Float32Array(M * 2);
        for (let k = 0; k < M; k++) {
          const u = k / (M - 1),
            a = Math.pow(Math.sin(Math.PI * Math.pow(1 - u, 0.65)), 1.2);
          al[k * 2] = al[k * 2 + 1] = a;
          vv[k * 2] = -1;
          vv[k * 2 + 1] = 1;
        } /* u=1 is the leading tip, u=0 the far end of the tail: sharp head, long fade */
        g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(M * 2 * 3), 3));
        g.setAttribute('a', new THREE.BufferAttribute(al, 1));
        g.setAttribute('v', new THREE.BufferAttribute(vv, 1));
        g.setIndex(idx);
        const m = new THREE.ShaderMaterial({
          uniforms: { uOp: { value: 0 } },
          vertexShader: vs,
          fragmentShader: fs,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        const l = new THREE.Mesh(g, m);
        l.frustumCulled = false;
        l.renderOrder = 2;
        scene.add(l);
        const o = { S, g, m, x: 0, z: 0, tr: 0, h: 1, age: 0, life: 1, k: 1, ln: 1, amp: 1, ph: 0, wd: 0.3, cu: 1 };
        out.push(o);
        o.spawn = function (first) {
          /* each ribbon always starts from its own home spot, on the upwind side and spread across the wind, with +-20% of the island radius of scatter */
          const R = H.Rmax,
            lat = (total > 1 ? si / (total - 1) : 0.5) * 1.6 - 0.8,
            hx = -W.x * 0.5 * R + rx * lat * R,
            hz = -W.z * 0.5 * R + rz * lat * R;
          let ok = false;
          for (let t = 0; t < 25 && !ok; t++) {
            o.x = hx + rnd(-0.2, 0.2) * R;
            o.z = hz + rnd(-0.2, 0.2) * R;
            ok = H.edgeR(o.x, o.z) > 1 && onG(o.x, o.z);
          }
          for (let t = 0; t < 12 && !ok; t++) {
            o.x *= 0.85;
            o.z *= 0.85;
            ok = H.edgeR(o.x, o.z) > 1 && onG(o.x, o.z);
          } /* a home spot that falls off the island slides inward */
          o.h = rnd(S.h[0], S.h[1]);
          o.life = rnd(S.life[0], S.life[1]);
          o.age = first ? rnd(0, o.life) : 0;
          o.k = S.sp * rnd(0.9, 1.15);
          o.ln = L0 * S.ln * rnd(0.85, 1.15);
          o.amp = 0.5 * S.am * rnd(0.7, 1.1) * (Math.random() < 0.5 ? -1 : 1);
          o.ph = rnd(0, 6.28);
          o.wd = S.wd * rnd(0.8, 1.2);
          o.cu = rnd(0.6, 1.0);
          o.tr = 0;
        };
        o.spawn(true);
      }
    return {
      update(dt, t) {
        const C = cam.position;
        for (const o of out) {
          o.age += dt;
          if (o.age >= o.life) o.spawn(false);
          o.tr += sp0 * o.k * dt; /* how far the head has travelled along this ribbon's fixed path */
          const p = o.g.attributes.position.array;
          let edge = 1;
          for (let k = 0; k < M; k++) {
            /* the S-curve is a fixed path in space and the ribbon slides along it, so every part of the body follows the head */
            const u = k / (M - 1),
              s = o.tr - o.ln * (1 - u),
              f = ((Math.PI * o.cu) / o.ln) * 1.6,
              sw = Math.sin(s * f + o.ph) * o.amp;
            const x = o.x + W.x * s - W.z * sw,
              z = o.z + W.z * s + W.x * sw;
            cx[k] = x;
            cz[k] = z;
            cy[k] = yTop(x, z) + o.h + 0.35 * o.amp * Math.sin(s * f + o.ph + 1.1);
            if (k % 5 === 0 || k === M - 1) edge = Math.min(edge, onG(x, z) ? clamp(H.edgeR(x, z) / 2.5, 0, 1) : 0);
          }
          for (let k = 0; k < M; k++) {
            /* width runs across the view so the ribbon never turns edge-on */
            const a = Math.max(0, k - 1),
              b = Math.min(M - 1, k + 1);
            let tx = cx[b] - cx[a],
              ty = cy[b] - cy[a],
              tz = cz[b] - cz[a];
            const ex = C.x - cx[k],
              ey = C.y - cy[k],
              ez = C.z - cz[k];
            let nx = ty * ez - tz * ey,
              ny = tz * ex - tx * ez,
              nz = tx * ey - ty * ex;
            const nl = Math.hypot(nx, ny, nz) || 1;
            const u = k / (M - 1),
              hw = (o.wd * 0.5 * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.8)), 0.7)) / nl;
            p[k * 6] = cx[k] - nx * hw;
            p[k * 6 + 1] = cy[k] - ny * hw;
            p[k * 6 + 2] = cz[k] - nz * hw;
            p[k * 6 + 3] = cx[k] + nx * hw;
            p[k * 6 + 4] = cy[k] + ny * hw;
            p[k * 6 + 5] = cz[k] + nz * hw;
          }
          o.g.attributes.position.needsUpdate = true;
          o.m.uniforms.uOp.value =
            0.376 * o.S.op * Math.sin((Math.PI * o.age) / o.life) * edge; /* in, then out; gone at the rim */
        }
      },
    };
  })();
  let wfxT = 0;
  const pinG = new THREE.Group();
  let flagUpd = null;
  (function () {
    const y = yTop(H.pin.x, H.pin.z);
    /* the cup: dark hole, a bright rim, and a soft bevel that dips toward it. All of it tilts with the green under the hole. */
    const R = CUPR,
      cupG = new THREE.Group(),
      gg = H.grad(H.pin.x, H.pin.z),
      nrm = new THREE.Vector3(-VE * gg[0], 1, -VE * gg[1]).normalize();
    cupG.position.set(H.pin.x, y, H.pin.z);
    cupG.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), nrm);
    const po = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
    const bev = new THREE.Mesh(
      new THREE.RingGeometry(R * 0.96, R * 1.2, 40),
      new THREE.MeshBasicMaterial(Object.assign({ color: 0x1c5236 }, po)),
    );
    bev.rotation.x = -Math.PI / 2;
    bev.position.y = 0.026;
    cupG.add(bev);
    const cup = new THREE.Mesh(
      new THREE.CircleGeometry(R, 32),
      new THREE.MeshBasicMaterial(Object.assign({ color: 0x070a0b }, po)),
    );
    cup.rotation.x = -Math.PI / 2;
    cup.position.y = 0.04;
    cupG.add(cup);
    pinG.add(cupG);
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.035, 2.8, 8),
      new THREE.MeshLambertMaterial({ color: 0xf2f4f5 }),
    );
    pole.position.set(H.pin.x, y + 1.4, H.pin.z);
    pinG.add(pole);
    /* a pennant of 16 slices along its length that ripples in the wind and streams downwind; the wind speed sets the flutter */
    const N = 16,
      pos = new Float32Array((N + 1) * 2 * 3),
      col = new Float32Array((N + 1) * 2 * 3),
      idx = [];
    for (let i = 0; i <= N; i++) {
      const u = i / N,
        x = 1.05 * u;
      pos.set([x, 0.3 * u, 0, x, 0.6 - 0.3 * u, 0], i * 6);
    }
    for (let i = 0; i < N; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    fg.setAttribute('color', new THREE.BufferAttribute(col, 3));
    fg.setIndex(idx);
    const flag = new THREE.Mesh(
      fg,
      new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, side: THREE.DoubleSide }),
    );
    flag.position.set(H.pin.x, y + 2.2, H.pin.z);
    flag.rotation.y = -Math.atan2(H.wind.z, H.wind.x);
    flag.frustumCulled = false;
    pinG.add(flag);
    const amp = 0.05 + 0.014 * H.wind.mph,
      spd = 2.5 + 0.55 * H.wind.mph,
      base = [0.91, 0.333, 0.231];
    flagUpd = function (now) {
      const t = now / 1000;
      for (let i = 0; i <= N; i++) {
        const u = i / N,
          x = 1.05 * u;
        for (let k = 0; k < 2; k++) {
          const yy = k ? 0.6 - 0.3 * u : 0.3 * u,
            ph = u * 6.5 - t * spd + yy * 1.8;
          pos[i * 6 + k * 3 + 2] = amp * u * Math.sin(ph);
          pos[i * 6 + k * 3 + 1] =
            yy - 0.04 * u * u * (1 + 0.2 * Math.sin(t * spd * 0.7)); /* the free end droops a little between gusts */
          const sh = 0.78 + 0.3 * Math.cos(ph) * Math.min(1, 0.5 + u); /* light and dark ripples */
          col.set([base[0] * sh, base[1] * sh, base[2] * sh], i * 6 + k * 3);
        }
      }
      fg.attributes.position.needsUpdate = true;
      fg.attributes.color.needsUpdate = true;
    };
    flagUpd(0);
    scene.add(pinG);
  })();

  /* aim marker + landing ring */
  const mAcc = () =>
    new THREE.Color(getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#5fd0e8');
  const aimG = new THREE.Group();
  scene.add(aimG);
  const aimMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthTest: false });
  const aimRing = new THREE.Mesh(new THREE.RingGeometry(0.34, 0.5, 40), aimMat);
  aimRing.rotation.x = -Math.PI / 2;
  aimRing.renderOrder = 6;
  aimG.add(aimRing);
  const aimDot = new THREE.Mesh(new THREE.CircleGeometry(0.1, 16), aimMat);
  aimDot.rotation.x = -Math.PI / 2;
  aimDot.renderOrder = 6;
  aimG.add(aimDot);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 2.4, 6), aimMat);
  beam.position.y = 1.2;
  beam.renderOrder = 6;
  aimG.add(beam);
  const ELL = 72;
  const ellGeo = new THREE.BufferGeometry();
  ellGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(ELL * 3), 3));
  const ellMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthTest: false });
  const ell = new THREE.LineLoop(ellGeo, ellMat);
  ell.renderOrder = 5;
  ell.frustumCulled = false;
  ell.visible = false;
  scene.add(ell);
  const ellFillGeo = new THREE.BufferGeometry();
  ellFillGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((ELL + 1) * 3), 3));
  {
    const ix = [];
    for (let i = 0; i < ELL; i++) ix.push(ELL, i, (i + 1) % ELL);
    ellFillGeo.setIndex(ix);
  }
  const ellFill = new THREE.Mesh(
    ellFillGeo,
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.16,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  ellFill.renderOrder = 4;
  ellFill.frustumCulled = false;
  ellFill.visible = false;
  scene.add(ellFill);

  /* ball + trail */
  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(0.22, 20, 14),
    new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x333333 }),
  );
  ball.visible = false;
  scene.add(ball);
  const bshadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.3, 20),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }),
  );
  bshadow.rotation.x = -Math.PI / 2;
  bshadow.visible = false;
  scene.add(bshadow);
  const TR = 1600,
    trGeo = new THREE.BufferGeometry();
  trGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(TR * 3), 3));
  trGeo.setDrawRange(0, 0);
  const trail = new THREE.Line(
    trGeo,
    new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthTest: false }),
  );
  trail.renderOrder = 4;
  trail.frustumCulled = false;
  scene.add(trail);

  /* ---------- surface texture ---------- */
  const N = 1024,
    PXM = N / (2 * S);
  const fHzK = new Uint8Array(N * N),
    fHzS = new Float32Array(N * N),
    fAp = new Uint8Array(N * N),
    fHgt = new Float32Array(N * N),
    fGx = new Float32Array(N * N),
    fGz = new Float32Array(N * N),
    fEdge = new Float32Array(N * N),
    fIn = new Uint8Array(N * N),
    fSand = new Float32Array(N * N);
  (function () {
    for (let j = 0; j < N; j++) {
      const z = ((j + 0.5) / N - 0.5) * 2 * S;
      for (let i = 0; i < N; i++) {
        const x = ((i + 0.5) / N - 0.5) * 2 * S,
          p = j * N + i,
          r = Math.hypot(x, z),
          th0 = Math.atan2(z, x),
          ro = H.outline(th0);
        if (r > ro) {
          if (r <= H.vOutline(th0)) {
            fIn[p] = 1;
            fAp[p] = 1;
            for (const h of H.hazards) {
              const q = H.hq(h, x, z);
              if (q < 1.2) {
                fHzK[p] = h.kind === 'sand' ? 3 : 4;
                fHzS[p] = Math.sqrt(q);
                break;
              }
            }
          } else fIn[p] = 0;
          continue;
        }
        fIn[p] = 1;
        fEdge[p] = ro - r;
        fHgt[p] = H.h(x, z);
        const g = H.grad(x, z);
        fGx[p] = g[0];
        fGz[p] = g[1];
        fSand[p] = 2;
      }
    }
  })();
  const C = {
    green: [44, 108, 76],
    fringe: [88, 146, 100],
    rough: [30, 84, 58],
    sand: [216, 198, 152],
    sandEdge: [186, 164, 118],
  };
  const ramp = [
    [0, [44, 108, 76], 0],
    [0.35, [176, 206, 128], 0.42],
    [0.7, [232, 182, 92], 0.6],
    [1, [218, 110, 76], 0.7],
  ];
  function slopeTint(t) {
    for (let i = 1; i < ramp.length; i++) {
      if (t <= ramp[i][0]) {
        const a = ramp[i - 1],
          b = ramp[i],
          u = (t - a[0]) / (b[0] - a[0]);
        return [lerp(a[1][0], b[1][0], u), lerp(a[1][1], b[1][1], u), lerp(a[1][2], b[1][2], u), lerp(a[2], b[2], u)];
      }
    }
    return [218, 110, 76, 0.7];
  }
  const heatStops = [
    [0, [238, 248, 160]],
    [0.35, [64, 170, 160]],
    [1, [40, 30, 96]],
  ];
  function heatCol(t) {
    for (let i = 1; i < heatStops.length; i++) {
      if (t <= heatStops[i][0]) {
        const a = heatStops[i - 1],
          b = heatStops[i],
          u = (t - a[0]) / (b[0] - a[0]);
        return [lerp(a[1][0], b[1][0], u), lerp(a[1][1], b[1][1], u), lerp(a[1][2], b[1][2], u)];
      }
    }
    return heatStops[2][1];
  }
  const GSP = 1.47,
    GW = 0.0195,
    GS = 0.026;
  /* cheap integer hash for the grass texture: a stable pseudo-random 0..1 per texel */
  const hsh = (x, y) => {
    let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  /* the rim of rough: the texture is only a dark base under the 3D blades; slightly lighter next to the green */
  function grassRGB(i, j, fe) {
    const n = 0.9 + 0.2 * hsh(i >> 2, j >> 2),
      br = (0.8 + 0.3 * clamp(fe / CW, 0, 1)) * n;
    return [24 * br, 58 * br, 44 * br];
  }
  function paint() {
    const ctx = canvas2.getContext('2d'),
      img = ctx.createImageData(N, N),
      d = img.data,
      heat = state.showHeat && state.heat ? state.heat : null;
    for (let j = 0; j < N; j++) {
      const z = ((j + 0.5) / N - 0.5) * 2 * S;
      for (let i = 0; i < N; i++) {
        const p = j * N + i,
          o = p * 4;
        if (!fIn[p]) {
          d[o + 3] = 0;
          continue;
        }
        if (fAp[p]) {
          let r = 0,
            g = 0,
            b = 0;
          const k = fHzK[p];
          if (k === 3) {
            const s0 = fHzS[p],
              e = clamp((s0 - 0.8) / 0.2, 0, 1),
              m = clamp((1.0 - s0) / 0.025 + 0.5, 0, 1);
            r = lerp(226, 196, e);
            g = lerp(207, 174, e);
            b = lerp(152, 122, e);
            const gr = grassRGB(i, j, CW * 0.5);
            r = lerp(gr[0], r, m);
            g = lerp(gr[1], g, m);
            b = lerp(gr[2], b, m);
          } else if (k === 4) {
            const s0 = fHzS[p],
              e = clamp((s0 - 0.7) / 0.3, 0, 1),
              m = clamp((1.0 - s0) / 0.025 + 0.5, 0, 1);
            r = lerp(30, 52, e);
            g = lerp(112, 150, e);
            b = lerp(150, 178, e);
            const gr = grassRGB(i, j, CW * 0.5);
            r = lerp(gr[0], r, m);
            g = lerp(gr[1], g, m);
            b = lerp(gr[2], b, m);
          } else {
            const gr = grassRGB(i, j, CW * 0.5);
            r = gr[0];
            g = gr[1];
            b = gr[2];
          }
          d[o] = r;
          d[o + 1] = g;
          d[o + 2] = b;
          d[o + 3] = 255;
          continue;
        }
        const x = ((i + 0.5) / N - 0.5) * 2 * S;
        let r = C.green[0],
          g = C.green[1],
          b = C.green[2];
        const st = Math.floor((z + S) / 1.7) & 1 ? 1.035 : 0.97;
        r *= st;
        g *= st;
        b *= st;
        const gm = Math.hypot(fGx[p], fGz[p]);
        const sand = fSand[p] < 1;
        if (sand) {
          const e = clamp((1 - fSand[p]) * 4, 0, 1);
          r = lerp(C.sandEdge[0], C.sand[0], e);
          g = lerp(C.sandEdge[1], C.sand[1], e);
          b = lerp(C.sandEdge[2], C.sand[2], e);
        } else {
          const fe = fEdge[p];
          const cm = (() => {
            const u = clamp((CW - fe) / 0.06 + 0.5, 0, 1);
            return u * u * (3 - 2 * u);
          })();
          if (cm > 0) {
            const gr = grassRGB(i, j, fe);
            r = lerp(r, gr[0], cm);
            g = lerp(g, gr[1], cm);
            b = lerp(b, gr[2], cm);
          }
          if (state.slope && cm < 1) {
            const t = slopeTint(clamp((gm * 100) / 6, 0, 1)),
              ik = 1 - cm;
            /* the green itself stays plain; only the grid lines and streaks carry the slope colour */
            if (fe > CW + 0.05) {
              const ax = Math.abs(((((x / GSP) % 1) + 1) % 1) - 0.5),
                az = Math.abs(((((z / GSP) % 1) + 1) % 1) - 0.5),
                dd = Math.min(0.5 - ax, 0.5 - az) * GSP;
              const la = clamp(1 - (dd - GW) / GS, 0, 1);
              if (la > 0) {
                const k = 0.95 * la * Math.min(1, (fe - CW - 0.05) / 0.5);
                r = lerp(r, lerp(t[0], 255, 0.12), k);
                g = lerp(g, lerp(t[1], 255, 0.12), k);
                b = lerp(b, lerp(t[2], 255, 0.12), k);
              }
            }
          }
        }
        if (heat) {
          const fx = (x + heat.S) / heat.step,
            fz = (z + heat.S) / heat.step,
            ix = Math.floor(fx),
            iz = Math.floor(fz),
            ux = fx - ix,
            uz = fz - iz;
          let sw = 0,
            sv = 0;
          for (let q = 0; q < 4; q++) {
            const qi = ix + (q & 1),
              qj = iz + (q >> 1);
            if (qi < 0 || qj < 0 || qi >= heat.nx || qj >= heat.nx) continue;
            const v = heat.vals[qj * heat.nx + qi];
            if (v !== v) continue;
            const w = (q & 1 ? ux : 1 - ux) * (q >> 1 ? uz : 1 - uz);
            sw += w;
            sv += w * v;
          }
          if (sw > 0.02) {
            const t = clamp((sv / sw - heat.min) / 0.9, 0, 1),
              hc = heatCol(t);
            r = lerp(r, hc[0], 0.82);
            g = lerp(g, hc[1], 0.82);
            b = lerp(b, hc[2], 0.82);
          }
        }
        d[o] = r;
        d[o + 1] = g;
        d[o + 2] = b;
        d[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.needsUpdate = true;
  }

  /* ---------- camera ---------- */
  const cs = { az: 0, pol: 0.95, zoom: 1, azT: 0, polT: 0.95, zoomT: 1 },
    tgt = new THREE.Vector3(H.vcx, 0.5 * VE, H.vcz);
  let fitD = 60,
    viewOff = 0;
  function resize() {
    const w = window.innerWidth,
      h = window.innerHeight;
    renderer.setSize(w, h, false);
    cam.aspect = w / h;
    const t = Math.tan((cam.fov * Math.PI) / 360);
    {
      const vr = Math.max(H.Rview, H.Rmax),
        k = 2.3;
      fitD = Math.max((vr * k) / (2 * t), (vr * k) / (2 * t * cam.aspect));
    }
    const top = $('top').getBoundingClientRect().bottom,
      dock = $('dock').getBoundingClientRect().top;
    for (const dm of [$('dirM'), $('windM')]) {
      if (w < 700) {
        dm.style.top = 'auto';
        dm.style.bottom = Math.round(h - dock + 6) + 'px';
      } else {
        dm.style.top = '';
        dm.style.bottom = '';
      }
    }
    const ro = $('readout').getBoundingClientRect();
    const freeTop = w < 700 ? ro.bottom : top,
      freeBot = dock > 0 ? dock : h;
    viewOff = h / 2 - (freeTop + freeBot) / 2;
    cam.setViewOffset(w, h, 0, viewOff, w, h);
    cam.updateProjectionMatrix();
  }
  function updCam() {
    cs.az += (cs.azT - cs.az) * 0.14;
    cs.pol += (cs.polT - cs.pol) * 0.14;
    cs.zoom += (cs.zoomT - cs.zoom) * 0.14;
    const d = fitD * cs.zoom;
    cam.position.set(
      tgt.x + d * Math.sin(cs.pol) * Math.sin(cs.az),
      tgt.y + d * Math.cos(cs.pol),
      tgt.z + d * Math.sin(cs.pol) * Math.cos(cs.az),
    );
    cam.lookAt(tgt);
  }
  const ptrs = new Map();
  let drag = null,
    pinchD = 0;
  const ray = new THREE.Raycaster();
  cv.addEventListener('pointerdown', (e) => {
    cv.setPointerCapture(e.pointerId);
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 1) drag = { t: performance.now(), moved: 0 };
    else if (drag) drag.moved = 99;
    pinchD = 0;
  });
  cv.addEventListener('pointermove', (e) => {
    const p = ptrs.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x,
      dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()],
        dd = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchD) {
        cs.zoomT = clamp((cs.zoomT * pinchD) / dd, 0.5, 1.5);
        cs.zoom = cs.zoomT;
      }
      pinchD = dd;
      return;
    }
    if (drag) {
      drag.moved += Math.abs(dx) + Math.abs(dy);
      if (drag.moved > 6) {
        cs.azT -= dx * 0.006;
        cs.polT = clamp(cs.polT - dy * 0.005, 0.15, 1.38);
        cs.az = cs.azT;
        cs.pol = cs.polT;
      }
    }
  });
  function endPtr(e) {
    const was = ptrs.has(e.pointerId);
    ptrs.delete(e.pointerId);
    if (was && drag && ptrs.size === 0 && drag.moved <= 6 && performance.now() - drag.t < 600 && e.type === 'pointerup')
      pickAt(e.clientX, e.clientY);
    if (ptrs.size === 0) drag = null;
    pinchD = 0;
  }
  cv.addEventListener('pointerup', endPtr);
  cv.addEventListener('pointercancel', endPtr);
  cv.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      cs.zoomT = clamp(cs.zoomT * (1 + Math.sign(e.deltaY) * 0.08), 0.5, 1.5);
    },
    { passive: false },
  );
  function pickAt(cx, cy) {
    if (state.phase !== 'aim') return;
    const r = cv.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), cam);
    const hit = ray.intersectObject(topMesh, false)[0];
    if (hit) {
      setAim(hit.point.x, hit.point.z);
      $('hint').classList.add('gone');
    }
  }

  /* ---------- aim / readouts ---------- */
  function setAim(x, z) {
    state.aim = { x, z };
    refresh();
  }
  /* incoming shot line: where the ball is coming from */
  const srcG = new THREE.Group();
  scene.add(srcG);
  const srcMat = new THREE.LineDashedMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.7,
    dashSize: 0.5,
    gapSize: 0.35,
    depthTest: false,
  });
  const SRCN = 48,
    srcGeo = new THREE.BufferGeometry();
  srcGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SRCN * 3), 3));
  const srcLine = new THREE.Line(srcGeo, srcMat);
  srcLine.renderOrder = 5;
  srcLine.frustumCulled = false;
  srcG.add(srcLine);
  const chevGeo = (function () {
    const sh = new THREE.Shape();
    sh.moveTo(0.55, 0);
    sh.lineTo(-0.35, 0.5);
    sh.lineTo(-0.1, 0);
    sh.lineTo(-0.35, -0.5);
    sh.closePath();
    const g = new THREE.ShapeGeometry(sh);
    g.rotateX(-Math.PI / 2);
    return g;
  })();
  const chevMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.85,
    depthTest: false,
    side: THREE.DoubleSide,
  });
  const chevs = [];
  for (let i = 0; i < 3; i++) {
    const m = new THREE.Mesh(chevGeo, chevMat.clone());
    m.renderOrder = 6;
    srcG.add(m);
    chevs.push(m);
  }
  const srcLbl = (function () {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const x = c.getContext('2d');
    x.font = '600 26px "DM Mono",ui-monospace,monospace';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillStyle = 'rgba(0,0,0,.45)';
    x.fillText('BALL FROM', 129, 34);
    x.fillStyle = '#fff';
    x.fillText('BALL FROM', 128, 32);
    const sp = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthTest: false, opacity: 0.9 }),
    );
    sp.scale.set(4.2, 1.05, 1);
    sp.renderOrder = 7;
    srcG.add(sp);
    return sp;
  })();
  function updSrc(g, a) {
    srcG.visible = false;
    let dR = 1;
    while (dR < 80 && H.inIsland(a.x - g.ux * dR, a.z - g.uz * dR)) dR += 0.5;
    const arr = srcGeo.attributes.position.array,
      D0 = 0.9,
      D1 = dR + 6;
    let ly = yTop(a.x, a.z);
    const at = (d) => {
      const x = a.x - g.ux * d,
        z = a.z - g.uz * d;
      if (H.inIsland(x, z)) ly = yTop(x, z);
      return [x, ly + 0.1, z];
    };
    for (let i = 0; i < SRCN; i++) {
      const p = at(D0 + ((D1 - D0) * i) / (SRCN - 1));
      arr[3 * i] = p[0];
      arr[3 * i + 1] = p[1];
      arr[3 * i + 2] = p[2];
    }
    srcGeo.attributes.position.needsUpdate = true;
    srcLine.computeLineDistances();
    chevs.forEach((m, i) => {
      const p = at(Math.max(2, dR - 2.6) - i * 3.6 + 3.6);
      m.position.set(p[0], p[1] + 0.03, p[2]);
      m.rotation.y = -Math.atan2(g.uz, g.ux);
      m.material.opacity = 0.9 - 0.22 * i;
    });
    srcLbl.visible = false;
  }
  /* white dashed line from the tee to the aim point, along the shot's flight arc. Each dash is a flat camera-facing ribbon
   (a fixed ~3 px wide on screen), rebuilt every frame, so it reads as a real dash at any zoom rather than a row of dots. */
  const ARN = 6000,
    arPos = new Float32Array(ARN * 3),
    arFirst = new Uint8Array(ARN),
    arT = new Float32Array(ARN);
  let arCount = 0;
  const aimLGeo = new THREE.BufferGeometry();
  aimLGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ARN * 2 * 3), 3));
  aimLGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(ARN * 2 * 4).fill(1), 4));
  aimLGeo.setIndex(new THREE.BufferAttribute(new Uint16Array(ARN * 6), 1));
  aimLGeo.setDrawRange(0, 0);
  const aimLine = new THREE.Mesh(
    aimLGeo,
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      vertexColors: true,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 1,
      depthTest: false,
      depthWrite: false,
    }),
  );
  aimLine.renderOrder = 6;
  aimLine.frustumCulled = false;
  aimLine.visible = false;
  scene.add(aimLine);
  function updAimLine(a) {
    const sel = state,
      g = geom(sel, a),
      L = { x: a.x, z: a.z, rx: g.rx, rz: g.rz, ux: g.ux, uz: g.uz },
      S0 = { x: H.P.x, z: H.P.z },
      fa = Object.assign({ S0, L }, flightParams(sel, g, L, S0));
    const m = Math.max(6, Math.ceil(fa.R / 0.25) + 1);
    let n = 0,
      prev = false;
    for (let i = 0; i < m && n < ARN; i++) {
      const on = i % 10 < 6 || i === m - 1;
      if (!on) {
        prev = false;
        continue;
      }
      const f = flightAt(fa, i / (m - 1));
      arPos[3 * n] = f.x;
      arPos[3 * n + 1] = f.y;
      arPos[3 * n + 2] = f.z;
      arFirst[n] = prev ? 0 : 1;
      arT[n] = i / (m - 1);
      prev = true;
      n++;
    }
    arCount = n;
    aimLine.visible = state.phase === 'aim';
    updAimRib();
  }
  const _av = new THREE.Vector3(),
    _at = new THREE.Vector3(),
    _as = new THREE.Vector3();
  function updAimRib() {
    if (!aimLine.visible || !arCount) return;
    const pos = aimLGeo.attributes.position.array,
      col = aimLGeo.attributes.color.array,
      idx = aimLGeo.index.array,
      px = (3 * Math.tan((cam.fov * Math.PI) / 360) * 2) / Math.max(1, cv.clientHeight);
    let ic = 0;
    for (let j = 0; j < arCount; j++) {
      const x = arPos[3 * j],
        y = arPos[3 * j + 1],
        z = arPos[3 * j + 2];
      const hasN = j + 1 < arCount && !arFirst[j + 1],
        hasP = !arFirst[j];
      const j0 = hasP ? j - 1 : j,
        j1 = hasN ? j + 1 : j;
      _at.set(
        arPos[3 * j1] - arPos[3 * j0],
        arPos[3 * j1 + 1] - arPos[3 * j0 + 1],
        arPos[3 * j1 + 2] - arPos[3 * j0 + 2],
      );
      _av.set(x - cam.position.x, y - cam.position.y, z - cam.position.z);
      const d = _av.length();
      _as
        .crossVectors(_at, _av)
        .normalize()
        .multiplyScalar(d * px * 0.5);
      pos[6 * j] = x + _as.x;
      pos[6 * j + 1] = y + _as.y;
      pos[6 * j + 2] = z + _as.z;
      pos[6 * j + 3] = x - _as.x;
      pos[6 * j + 4] = y - _as.y;
      pos[6 * j + 5] = z - _as.z;
      {
        const q = Math.min(1, arT[j] * 2),
          al = q * q * (3 - 2 * q);
        col[8 * j + 3] = al;
        col[8 * j + 7] = al;
      } /* fades in from the tee, fully visible by the halfway point */
      if (hasN) {
        const v = 2 * j;
        idx[ic++] = v;
        idx[ic++] = v + 1;
        idx[ic++] = v + 2;
        idx[ic++] = v + 1;
        idx[ic++] = v + 3;
        idx[ic++] = v + 2;
      }
    }
    aimLGeo.setDrawRange(0, ic);
    aimLGeo.attributes.position.needsUpdate = true;
    aimLGeo.attributes.color.needsUpdate = true;
    aimLGeo.index.needsUpdate = true;
  }
  function refresh() {
    const a = state.aim,
      sel = state,
      g = geom(sel, a);
    const y = yTop(a.x, a.z) + 0.05;
    aimG.position.set(a.x, y, a.z);
    const sgm = H.grad(a.x, a.z),
      pc = Math.hypot(sgm[0], sgm[1]) * 100;
    $('sCarry').textContent = Math.round(g.dist * YD) + ' yd';
    $('sSlope').textContent = pc.toFixed(1) + '%';
    $('sArrow').style.transform = 'rotate(' + ((Math.atan2(-sgm[0], sgm[1]) * 180) / Math.PI).toFixed(0) + 'deg)';
    const need = Math.round(g.dist * YD),
      stock = CLUBS[state.club].y;
    const note = g.sw0 > MAXSW ? ' &middot; out of reach, lands ' + Math.round(g.dist * YD - stock) + ' yd short' : '';
    const lg = H.grad(a.x + g.ux * g.still, a.z + g.uz * g.still),
      lsa = (lg[0] * g.ux + lg[1] * g.uz) * 100;
    const slNote =
      Math.abs(lsa) > 0.8
        ? ' &middot; lands ' +
          (lsa > 0
            ? 'into a ' + lsa.toFixed(1) + '% upslope (spin bites)'
            : 'on a ' + (-lsa).toFixed(1) + '% downslope (releases)')
        : '';
    const ft = $('fit');
    ft.innerHTML =
      g.sw0 > MAXSW
        ? 'Out of reach: the <em>' +
          CLUBS[state.club].n +
          '</em> carries ' +
          stock +
          ' yd and lands ' +
          Math.round(g.dist * YD - stock) +
          ' yd short'
        : '';
    ft.hidden = !ft.innerHTML;
    document.querySelectorAll('.club').forEach((el, i) => {
      const sw = need / CLUBS[i].y;
      el.classList.toggle('fits', sw >= MINSW && sw <= MAXSW);
      el.setAttribute('aria-pressed', String(i === state.club));
    });
    {
      const rl = $('clubs'),
        on = document.querySelector('.club[aria-pressed="true"]');
      if (rl && on) rl.scrollLeft = on.offsetLeft - (rl.clientWidth - on.offsetWidth) / 2;
    }
    /* landing ring: where the ball lands on average with this club, 75% of shots inside */
    const cx = a.x + g.ux * g.still,
      cz = a.z + g.uz * g.still,
      k = 1.67,
      arr = ellGeo.attributes.position.array;
    for (let i = 0; i < ELL; i++) {
      const t = (i / ELL) * TAU,
        al = Math.cos(t) * g.sa * k,
        la = Math.sin(t) * g.sl * k,
        x = cx + g.ux * al + g.rx * la,
        zz = cz + g.uz * al + g.rz * la;
      arr[i * 3] = x;
      arr[i * 3 + 1] = yTop(x, zz) + 0.08;
      arr[i * 3 + 2] = zz;
    }
    ellGeo.attributes.position.needsUpdate = true;
    {
      const fa = ellFillGeo.attributes.position.array;
      fa.set(arr.subarray(0, ELL * 3));
      fa[ELL * 3] = cx;
      fa[ELL * 3 + 1] = yTop(cx, cz) + 0.07;
      fa[ELL * 3 + 2] = cz;
      ellFillGeo.attributes.position.needsUpdate = true;
    }
    ell.visible = ellFill.visible = SPREAD !== 'off' && state.phase === 'aim';
    bSync(g);
    updSrc(g, a);
    updAimLine(a);
  }
  function accentSync() {
    const c = new THREE.Color(0xffffff);
    aimMat.color.copy(c);
    srcMat.color.copy(c);
    chevs.forEach((m) => m.material.color.copy(c));
    ellMat.color.copy(c);
    trail.material.color.copy(c);
  }

  function bSync(g) {
    const n = $('bClubN');
    if (!n) return;
    const c = CLUBS[state.club],
      s = Math.round(g.swing * 100);
    n.textContent = c.n;
    const y = $('bClubY');
    y.textContent = c.y + ' yd \u00b7 ' + s + '%';
    y.classList.toggle('warn', SPREAD === 'swing' && (s > 104 || s < 88));
    $('bSpinV').textContent = SPIN[state.spin].n;
    $('bShapeV').textContent = SHAPE[state.shape].n;
  }
  /* ---------- controls ---------- */
  /* shape buttons run left to right by how the ball bends on screen, so a lefty's row is mirrored */
  function mkShape() {
    const el = $('segShape');
    el.innerHTML = '';
    const order = SHAPE.map((_, i) => i);
    if (HAND === 'L') order.reverse();
    order.forEach((i) => {
      const b = document.createElement('button');
      b.textContent = SHAPE[i].n;
      b.setAttribute('aria-pressed', String(state.shape === i));
      b.addEventListener('click', () => {
        if (state.phase !== 'aim') return;
        state.shape = i;
        [...el.children].forEach((c) => c.setAttribute('aria-pressed', String(c === b)));
        refresh();
      });
      el.appendChild(b);
    });
  }
  /* menu: handedness, vibration, theme, grid and back to the main menu. Changes are saved to Settings. */
  (function () {
    const m = $('menu'),
      b = $('menuB');
    const close = () => {
      m.hidden = true;
      b.setAttribute('aria-expanded', 'false');
    };
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      m.hidden = !m.hidden;
      b.setAttribute('aria-expanded', String(!m.hidden));
    });
    on(document, 'pointerdown', (e) => {
      if (!m.hidden && !m.contains(e.target) && e.target !== b && !b.contains(e.target)) close();
    });
    on(document, 'keydown', (e) => {
      if (e.key === 'Escape') close();
    });
  })();
  {
    const press = (id, v) =>
      [...$(id).children].forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.v === v)));
    press('segHand', HAND);
    press('segTheme', opts.theme || 'auto');
    $('tgVib').setAttribute('aria-pressed', String(opts.vibrate !== false)); /* SFX is declared further down */
    /* handedness mirrors draws and fades, so it can only change before the shot */
    $('segHand').addEventListener('click', (e) => {
      const v = e.target.dataset && e.target.dataset.v;
      if (!v || v === HAND) return;
      if (state.phase !== 'aim') {
        toast('Change hands before the shot');
        return;
      }
      HAND = v;
      press('segHand', v);
      mkShape();
      refresh();
      opts.onSettings({ hand: v });
    });
    $('tgVib').addEventListener('click', () => {
      SFX.set(!SFX.on);
      $('tgVib').setAttribute('aria-pressed', String(SFX.on));
      if (SFX.on) buzz(20);
      opts.onSettings({ vibrate: SFX.on });
    });
    $('segTheme').addEventListener('click', (e) => {
      const v = e.target.dataset && e.target.dataset.v;
      if (!v) return;
      press('segTheme', v);
      opts.onSettings({ theme: v });
    });
  }
  function mkSeg(id, items, key) {
    const el = $(id);
    el.innerHTML = '';
    items.forEach((it, i) => {
      const b = document.createElement('button');
      b.textContent = it.n;
      b.setAttribute('aria-pressed', String(state[key] === i));
      b.addEventListener('click', () => {
        if (state.phase !== 'aim') return;
        state[key] = i;
        [...el.children].forEach((c, j) => c.setAttribute('aria-pressed', String(j === i)));
        refresh();
      });
      el.appendChild(b);
    });
  }
  (function () {
    const rail = $('clubs');
    CLUBS.forEach((c, i) => {
      const b = document.createElement('button');
      b.className = 'club';
      b.innerHTML = '<b>' + c.n + '</b><span>' + c.y + ' yd</span>';
      b.addEventListener('click', () => {
        if (state.phase !== 'aim') return;
        state.club = i;
        refresh();
      });
      rail.appendChild(b);
    });
    mkSeg('segSpin', SPIN, 'spin');
    mkShape();
  })();
  function setTog(id, key, fn) {
    $(id).addEventListener('click', () => {
      state[key] = !state[key];
      $(id).setAttribute('aria-pressed', String(state[key]));
      paint();
      if (fn) fn();
    });
  }
  setTog('tgSlope', 'slope');
  $('vApproach').addEventListener('click', () => {
    cs.azT = 0;
    cs.polT = 0.95;
    cs.zoomT = 1;
  });
  $('vTop').addEventListener('click', () => {
    cs.azT = 0;
    cs.polT = 0.17;
    cs.zoomT = 0.92;
  });

  /* ---------- shot ---------- */
  const fmtFt = (ft) =>
    ft < 30 ? Math.floor(ft) + ' ft ' + (Math.round((ft - Math.floor(ft)) * 12) % 12) + ' in' : Math.round(ft) + ' ft';
  /* landing bounces: each hop is lower and shorter than the last */
  function hopOffset(t, h0) {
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
  function flightParams(sel, g, L, S0) {
    const shs = SHAPE[sel.shape].s,
      spinK = [0.8, 1, 1.25][sel.spin],
      apexK = spinK; /* low spin and draw fly lower, high spin and fade fly higher */
    const bulge =
      -Math.sign(g.curve) *
      Math.min(
        14,
        0.75 * Math.abs(g.curve),
      ); /* a draw starts right of its finish line and bends back left, a fade the opposite; a hard shape bows ~10 yd off the line with a 7i (placeholder size, no iron data found) */
    const cl = CLUBS[sel.club],
      kc = clamp((g.carry * YD) / cl.y, 0.45, 1); /* a softer swing flies lower */
    return {
      bulge,
      H: (cl.h / YD) * Math.pow(kc, 0.7) * apexK,
      m0: Math.tan((cl.la * Math.PI) / 180) * apexK,
      m1: Math.tan((cl.ld * Math.PI) / 180) * Math.sqrt(spinK),
      R: Math.hypot(L.x - S0.x, L.z - S0.z),
    }; /* a draw comes down flatter (-6% landing angle per step), a fade steeper */
  }
  function planShot(sel, aim, z) {
    const g = geom(sel, aim),
      L = z ? landFrom(g, aim, z.g1, z.g2) : landFrom(g, aim, 0, 0),
      rec = [];
    const out = outcomeAt(sel, L, rec);
    if (!rec.length) rec.push(L.x, L.z);
    const vis = Math.min(g.carry, 72),
      S0 = {
        x: H.P.x,
        z: H.P.z,
      }; /* the real tee: the same world point every shot, whatever the camera, wind, shape or aim */
    const Tf = 1.9 + g.carry / 160;
    const hopK =
        (sel.spin === 2 ? 0.5 : sel.spin === 0 ? 1.25 : 1) *
        clamp(0.6 + (0.7 * (CLUBS[sel.club].rel - 1.92)) / 1.54, 0.6, 1.3),
      h0 = out.s === 'water' || out.s === 'bunker' ? 0 : 0.7 * hopK;
    const fp = flightParams(sel, g, L, S0);
    return { out, anim: Object.assign({ Tf, S0, L, rec, last: 0, h0 }, fp) };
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
  scene.add(flLine);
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
  scene.add(landMark);

  /* ball flight: a ball is launched fast and slows horizontally, so it peaks a little past halfway and comes down steeper than it went up */
  function flightAt(a, t) {
    t = clamp(t, 0, 1);
    const u = 1 - Math.pow(1 - t, 1.12),
      k = a.bulge * 4 * u * (1 - u),
      gy = yTop(a.L.x, a.L.z) + 0.22;
    return { x: lerp(a.S0.x, a.L.x, u) + a.L.rx * k, z: lerp(a.S0.z, a.L.z, u) + a.L.rz * k, y: gy + flightH(a, u) };
  }
  /* height along the flight: two smooth cubic pieces, rising at the club's launch angle to a peak 62% of the way along, then
   falling to the green at the club's landing angle (steeper for short clubs) */
  function flightH(a, u) {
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
    const g = c.getContext('2d'),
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
  scene.add(comet);
  function cometAt(a, t) {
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
    ctGeo.attributes.position.needsUpdate = true;
    ctGeo.attributes.color.needsUpdate = true;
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
  scene.add(sparks);
  let spN = 0;
  function sparkAt(x, y, z, hex, n, speed) {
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
  scene.add(ripple);
  let rippleT = -1,
    rippleMax = 3;
  function fxUpdate(dt, now) {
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
    spGeo.attributes.position.needsUpdate = true;
    spGeo.attributes.color.needsUpdate = true;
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
  function impactFx(a) {
    const o = state.outcome,
      x = a.L.x,
      z = a.L.z,
      y = yTop(x, z) + 0.15,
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
  function buzz(p) {
    try {
      if (navigator.vibrate && SFX.on) navigator.vibrate(p);
    } catch (e) {}
  }
  /* synthesised sound effects, no files */
  const SFX = (function () {
    let ac = null,
      on = opts.vibrate !== false; /* no sound since the playtest; this flag now only gates vibration */
    const api = {
      get on() {
        return on;
      },
      set(v) {
        on = v;
        try {
          localStorage.setItem('pinhigh:snd', v ? '1' : '0');
        } catch (e) {}
      },
    };
    function ctx() {
      return null;
      if (!ac) {
        try {
          ac = new (window.AudioContext || window.webkitAudioContext)();
        } catch (e) {
          return null;
        }
      }
      if (ac.state === 'suspended') ac.resume();
      return ac;
    }
    function noise(c, dur, type, f0, f1, vol) {
      const n = Math.max(1, Math.floor(c.sampleRate * dur)),
        b = c.createBuffer(1, n, c.sampleRate),
        d = b.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2);
      const s = c.createBufferSource();
      s.buffer = b;
      const f = c.createBiquadFilter();
      f.type = type;
      f.frequency.setValueAtTime(f0, c.currentTime);
      f.frequency.exponentialRampToValueAtTime(f1, c.currentTime + dur);
      const g = c.createGain();
      g.gain.value = vol;
      s.connect(f);
      f.connect(g);
      g.connect(c.destination);
      s.start();
    }
    function tone(c, fr, t0, dur, vol, type) {
      const o = c.createOscillator(),
        g = c.createGain();
      o.type = type || 'sine';
      o.frequency.value = fr;
      const t = c.currentTime + t0;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g);
      g.connect(c.destination);
      o.start(t);
      o.stop(t + dur + 0.02);
    }
    api.unlock = function () {
      ctx();
    };
    api.strike = function () {
      const c = ctx();
      if (!c) return;
      noise(c, 0.09, 'bandpass', 2600, 900, 0.5);
      tone(c, 150, 0, 0.12, 0.35, 'triangle');
    };
    api.land = function (sand) {
      const c = ctx();
      if (!c) return;
      noise(c, sand ? 0.22 : 0.14, 'lowpass', sand ? 1400 : 900, 200, sand ? 0.45 : 0.35);
      tone(c, sand ? 90 : 110, 0, 0.12, 0.25, 'sine');
    };
    api.splash = function () {
      const c = ctx();
      if (!c) return;
      noise(c, 0.55, 'bandpass', 2400, 500, 0.55);
      tone(c, 200, 0, 0.25, 0.12, 'sine');
    };
    api.cup = function () {
      const c = ctx();
      if (!c) return;
      tone(c, 1200, 0, 0.08, 0.25, 'triangle');
      tone(c, 880, 0.07, 0.1, 0.2, 'triangle');
      noise(c, 0.1, 'highpass', 3000, 5000, 0.2);
    };
    api.tick = function (u) {
      const c = ctx();
      if (!c) return;
      tone(c, 420 + u * 620, 0, 0.04, 0.06, 'square');
    };
    api.reveal = function (cls, top) {
      const c = ctx();
      if (!c) return;
      const sets = { 3: [523, 659, 784, 1047], 2: [440, 554, 659], 1: [330, 262] };
      const ns = sets[cls] || sets[2];
      ns.forEach((f, i) => tone(c, f, i * 0.09, 0.32, 0.16, 'triangle'));
      if (top) {
        tone(c, 1319, ns.length * 0.09, 0.5, 0.14, 'sine');
      }
    };
    return api;
  })();
  /* confetti */
  const FXC = (function () {
    const cv = $('fx'),
      g = cv.getContext('2d');
    let P = [],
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
      burst(n, palette) {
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
  let revealTok = 0;
  function revealScore(total, holed) {
    const tok = ++revealTok,
      el = $('rTotal'),
      tr = tierOf(total),
      nx = nextTier(total),
      tEl = $('rTier'),
      nEl = $('rNext'),
      card = document.querySelector('#result .card');
    tEl.className = 'tier';
    tEl.textContent = '';
    nEl.textContent = '';
    el.className = '';
    const land = () => {
      if (tok !== revealTok) return;
      el.textContent = total;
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
      if (tok !== revealTok) return;
      const u = clamp((now - t0) / d, 0, 1),
        e = 1 - Math.pow(1 - u, 3),
        v = Math.round(total * e),
        tk = Math.floor(v / 30);
      el.textContent = v;
      if (tk !== lastTk) {
        lastTk = tk;
        SFX.tick(e);
      }
      if (u < 1) requestAnimationFrame(step);
      else land();
    })(t0);
  }
  function setFlight(a) {
    const arr = flGeo.attributes.position.array,
      gy = yTop(a.L.x, a.L.z) + 0.22;
    for (let i = 0; i < FLN; i++) {
      const f = flightAt(a, i / (FLN - 1));
      arr[i * 3] = f.x;
      arr[i * 3 + 1] = f.y;
      arr[i * 3 + 2] = f.z;
    }
    flGeo.attributes.position.needsUpdate = true;
    landMark.position.set(a.L.x, yTop(a.L.x, a.L.z) + 0.1, a.L.z);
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
    scene.add(m);
  }
  function hideBest() {
    bestRing.visible = false;
    bestDot.visible = false;
  }
  function showBest(b) {
    const o = planShot({ club: b.sel.club, spin: b.sel.spin, shape: b.sel.shape, hand: HAND }, b.aim).out;
    bestRing.position.set(b.aim.x, yTop(b.aim.x, b.aim.z) + 0.14, b.aim.z);
    bestRing.visible = true;
    bestDot.position.set(o.x, yTop(o.x, o.z) + 0.14, o.z);
    bestDot.visible = true;
    const ft = o.s === 'holed' ? 0 : Math.hypot(o.x - H.pin.x, o.z - H.pin.z) * FT;
    return { out: o, ft };
  }
  function shoot() {
    if (state.phase !== 'aim') return;
    hideBest();
    const sel = { club: state.club, spin: state.spin, shape: state.shape, hand: HAND },
      aim = state.aim;
    /* the real shot is one random sample from the spread; it is reported at once so leaving mid-shot can't re-roll it */
    const z = { g1: gauss(Math.random), g2: gauss(Math.random) },
      P = planShot(sel, aim, z);
    state.outcome = P.out;
    state.sel = sel;
    state.aimShot = aim;
    opts.onShot({ sel, aim: { x: aim.x, z: aim.z }, g1: z.g1, g2: z.g2 });
    state.anim = Object.assign({ t0: performance.now() }, P.anim);
    setFlight(state.anim);
    flLine.visible = false;
    landMark.visible = false;
    state.phase = 'flight';
    aimLine.visible = false;
    ell.visible = ellFill.visible = false;
    SFX.unlock();
    SFX.strike();
    buzz(12);
    $('shoot').disabled = true;
    trGeo.setDrawRange(0, 0);
    ball.visible = true;
    bshadow.visible = true;
    state.job = analyze(sel, aim);
    state.result = null;
    state.heat = null;
    state.showHeat = false;
    $('pick').hidden = true;
    $('result').hidden = true;
    $('bReopen').hidden = true;
    $('wait').hidden = false;
    beginResultUI();
    requestAnimationFrame(resize);
  }
  /* rebuilds a finished shot without animating it (used when a round is resumed after the shot was taken) */
  function replayShot(sel, aim, zs) {
    const P = planShot(sel, aim, zs),
      a = P.anim;
    a.t0 = -1e9; /* long past, so the animation loop just draws the finished shot */
    a.landed = true;
    a.cupped = true;
    state.outcome = P.out;
    state.sel = sel;
    state.aimShot = aim;
    state.anim = a;
    state.phase = 'done';
    const n = Math.min(TR - 1, a.rec.length / 2),
      arr = trGeo.attributes.position.array;
    for (let q = 0; q < n; q++) {
      const rx = a.rec[q * 2],
        rz = a.rec[q * 2 + 1];
      arr[q * 3] = rx;
      arr[q * 3 + 1] = yTop(rx, rz) + 0.1;
      arr[q * 3 + 2] = rz;
    }
    trGeo.attributes.position.needsUpdate = true;
    trGeo.setDrawRange(0, n);
    const x = a.rec[(n - 1) * 2],
      z = a.rec[(n - 1) * 2 + 1],
      gone = P.out.s === 'water' || P.out.s === 'holed';
    ball.position.set(x, yTop(x, z) + 0.22, z);
    ball.visible = !gone;
    bshadow.position.set(x, yTop(x, z) + 0.04, z);
    bshadow.visible = !gone;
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
  function describeBest(b) {
    const dz = (b.aim.z - H.pin.z) * FT,
      dx = (b.aim.x - H.pin.x) * FT,
      s = b.sel;
    const along = Math.abs(dz) < 2 ? '' : Math.round(Math.abs(dz)) + ' ft ' + (dz > 0 ? 'short' : 'long'),
      side = Math.abs(dx) < 2 ? '' : Math.round(Math.abs(dx)) + ' ft ' + (dx > 0 ? 'right' : 'left');
    const where =
      along && side
        ? along + ' and ' + side + ' of the pin'
        : along || side
          ? (along || side) + ' of the pin'
          : 'at the pin';
    return (
      '<b>' +
      CLUBS[s.club].n +
      ', ' +
      SPIN[s.spin].n.toLowerCase() +
      ' spin, ' +
      SHAPE[s.shape].n.toLowerCase() +
      '</b>, landing ' +
      where +
      '.'
    );
  }
  function hazHTML(hz) {
    const where = (h) => (h.holed > 0.5 ? 'Holed' : h.water > 0.5 ? 'Off the island' : h.sand > 0.5 ? 'Sand' : 'Green');
    const row = (l, h) =>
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
  const TIERS = E.TIERS_V2.map((t) => [t.min, t.n, t.c]);
  function tierOf(sc) {
    for (const t of TIERS) if (sc >= t[0]) return { min: t[0], n: t[1], c: t[2] };
    return { min: 0, n: 'Wrong read', c: 1 };
  }
  function nextTier(sc) {
    let nx = null;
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
  function finishAnalysis(res) {
    const sc = E.scoreHoleV2(H, res, state.outcome, R),
      cost = sc.cost,
      total = sc.total,
      o = state.outcome;
    state.result = { res, cost, total };
    state.heat = res.heat;
    $('rTotal').textContent = total;
    $('rUsed').textContent = usedText(state.sel);
    $('rScore').innerHTML = cost.toFixed(2);
    $('rCost').textContent = '';
    /* why the hole scored what it did: half the decision (expected strokes to hole out, averaged over the
       spread), half where this ball finished, both on the same scale (best shot 1000, water 0) */
    {
      const wet = (v) => v >= WATER_EV;
      const best = res.pro.ev2,
        ball = o.s === 'holed' ? 0 : evOf(o);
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
    if (custom) {
      const b = res.best;
      showBest(b);
      $('rBest').innerHTML = '<b>Best shot</b> ' + usedText(b.sel) + ' \u00b7 gold ring';
    }
    showResult();
    opts.onResult({
      total,
      tier: tierOf(total).n,
      cost,
      ball: sc.ball,
      decisionScore: sc.decisionScore,
      ballScore: sc.ballScore,
      s: o.s,
      ft: o.s === 'holed' || o.s === 'water' ? null : Math.hypot(o.x - H.pin.x, o.z - H.pin.z) * FT,
      out: outcomeText(o).main,
      sel: state.sel,
      aim: { x: state.aimShot.x, z: state.aimShot.z },
    });
    revealScore(total, o.s === 'holed');
  }
  function windText(sel, aim, out) {
    /* what moved the ball, after the fact: wind, shape and roll */
    const g = geom(sel, aim),
      W = H.wind,
      d = g.dist * YD,
      play = d * (g.wf - 1),
      dr = g.wdrift * YD,
      cv = g.curve * YD,
      p = [];
    if (Math.abs(play) >= 1)
      p.push('played ' + Math.round(Math.abs(play)) + ' yd ' + (play > 0 ? 'longer' : 'shorter'));
    if (Math.abs(dr) >= 1) p.push('pushed it ' + Math.round(Math.abs(dr)) + ' yd ' + (dr > 0 ? 'right' : 'left'));
    let t =
      '<b>Wind ' +
      W.mph +
      ' mph / ' +
      Math.round(W.mph * 1.609) +
      ' km/h</b> ' +
      (p.length ? p.join(', ') : 'barely mattered') +
      '.';
    if (Math.abs(cv) >= 1) {
      t +=
        '<br><b>' +
        SHAPE[sel.shape].n +
        '</b> started ' +
        Math.round(Math.abs(cv)) +
        ' yd ' +
        (cv > 0 ? 'left' : 'right') +
        ' of the line and bent back to the aim';
      if (Math.abs(g.cross) >= 1 && g.ls)
        t +=
          g.ls * g.cross < 0
            ? ', curving into the wind so it landed straighter'
            : ', riding the wind so it kicked sideways on landing';
      t += '.';
    }
    if (out && out.s !== 'water') {
      const L = landFrom(g, aim, 0, 0),
        roll = Math.hypot(out.x - L.x, out.z - L.z) * YD;
      if (roll >= 1) t += '<br><b>Roll</b> ' + Math.round(roll) + ' yd after landing.';
    }
    return t;
  }
  function usedText(s) {
    return CLUBS[s.club].n + ' · ' + SPIN[s.spin].n + ' spin · ' + SHAPE[s.shape].n;
  }
  function outcomeText(o) {
    if (o.s === 'holed') return { main: 'Holed out', sub: 'Nothing left to play', cls: 'good' };
    if (o.s === 'water')
      return { main: H.inWater(o.x, o.z) ? 'In the water' : 'Off the island', sub: 'Penalty and a drop', cls: 'bad' };
    const ft = Math.hypot(o.x - H.pin.x, o.z - H.pin.z) * FT;
    if (o.s === 'bunker')
      return {
        main: H.inSand(o.x, o.z) ? 'In the sand' : 'In the rough',
        sub: fmtFt(ft) + ' from the pin',
        cls: 'bad',
      };
    let sub = H.edgeR(o.x, o.z) < CW ? 'from the pin \u00b7 in the collar rough' : 'from the pin';
    if (o.near) {
      const mph = (o.near.v * 2.237).toFixed(1);
      if (o.near.d < CUPR) {
        const vmax = ((1.75 * Math.sqrt(1 - (o.near.d / CUPR) ** 2) + 0.15) * 2.237).toFixed(1);
        sub += ' \u00b7 rolled over the hole at ' + mph + ' mph, needed under ' + vmax + ' to drop';
      } else sub += ' \u00b7 grazed the hole at ' + mph + ' mph';
    }
    return { main: fmtFt(ft), sub, cls: '' };
  }
  function showOutcome() {
    const t = outcomeText(state.outcome);
    const el = $('rOut');
    el.textContent = t.main;
    el.className = 'v ' + t.cls;
    $('rSub').textContent = t.sub;
    $('wOut').textContent = t.main;
  }

  /* one short line on luck: how this ball compares with what the decision gets on average (in strokes) */
  function luckText(dec, ball) {
    const d = ball - dec;
    return d < -0.15
      ? 'Lucky bounce: this decision usually finishes worse'
      : d > 0.15
        ? 'Unlucky bounce: this decision usually finishes better'
        : '';
  }
  /* ---------- animation loop ---------- */
  function stepJob() {
    if (!state.job) return;
    const t0 = performance.now(),
      total = (Math.PI * H.R * H.R) / 3.24,
      budget = state.phase === 'done' ? 24 : 7;
    while (performance.now() - t0 < budget) {
      const r = state.job.next();
      if (r.done) {
        state.job = null;
        finishAnalysisWhenReady(r.value);
        return;
      }
      $('wBarI').style.width = Math.min(96, (r.value / total) * 100) + '%';
    }
  }
  let pendingRes = null;
  function finishAnalysisWhenReady(v) {
    pendingRes = v;
    tryFinish();
  }
  function tryFinish() {
    if (pendingRes && state.phase === 'done') {
      const v = pendingRes;
      pendingRes = null;
      finishAnalysis(v);
    }
  }
  function animBall(now) {
    const a = state.anim;
    if (!a || state.phase === 'aim') return;
    const tt = (now - a.t0) / 1000,
      gy = (x, z) => yTop(x, z) + 0.22,
      water = state.outcome.s === 'water',
      holed = state.outcome.s === 'holed',
      cnt = a.rec.length / 2 - 1;
    let x, y, z;
    if (tt < a.Tf) {
      const t = tt / a.Tf,
        f = flightAt(a, t);
      x = f.x;
      z = f.z;
      y = f.y;
      cometAt(a, t);
    } else {
      if (!flLine.visible) {
        flLine.visible = true;
        landMark.visible = true;
      }
      if (!a.landed) {
        a.landed = true;
        cometOff();
        impactFx(a);
      }
      const t2 = tt - a.Tf,
        i = Math.min(cnt, Math.floor((t2 * PB) / 0.016)),
        rolling = i < cnt,
        endT = (cnt * 0.016) / PB;
      x = a.rec[i * 2];
      z = a.rec[i * 2 + 1];
      if (water && !rolling) {
        const tf = t2 - endT;
        y = gy(x, z) - 4.5 * tf * tf - 0.3 * tf;
        if (y < -9) {
          ball.visible = false;
          bshadow.visible = false;
        }
      } else if (holed && !rolling) {
        const tf = t2 - endT;
        y = gy(x, z) - 0.12 - 3.4 * tf * tf;
        if (y < gy(x, z) - 0.9) {
          ball.visible = false;
          bshadow.visible = false;
        }
        if (!a.cupped) {
          a.cupped = true;
          SFX.cup();
          buzz([25, 40, 25]);
          sparkAt(x, gy(x, z), z, 0xffd24d, 46, 5.5);
        }
      } else y = gy(x, z) + hopOffset(t2, a.h0);
      const n = Math.min(TR - 1, i + 1),
        arr = trGeo.attributes.position.array;
      for (let q = a.last; q < n; q++) {
        const rx = a.rec[q * 2],
          rz = a.rec[q * 2 + 1];
        arr[q * 3] = rx;
        arr[q * 3 + 1] = yTop(rx, rz) + 0.1;
        arr[q * 3 + 2] = rz;
      }
      a.last = n;
      trGeo.attributes.position.needsUpdate = true;
      trGeo.setDrawRange(0, n);
      if (!rolling && state.phase !== 'done' && t2 > endT + (water ? 1.6 : holed ? 0.8 : 0.4)) {
        state.phase = 'done';
        showOutcome();
        tryFinish();
      }
    }
    ball.position.set(x, y, z);
    const gnd = yTop(x, z) + 0.04,
      hgt = Math.max(0, y - gnd);
    bshadow.position.set(x, gnd, z);
    bshadow.scale.setScalar(Math.max(0.4, 1 - hgt * 0.04));
    bshadow.material.opacity = water && hgt > 2 && !H.inIsland(x, z) ? 0 : Math.max(0.08, 0.35 - hgt * 0.012);
  }

  /* ---------- slope flow blobs (travel downhill along grid lines) ---------- */
  const FLOW = (function () {
    const NP = 230,
      LEN = 0.95,
      WID = 0.26;
    const pos = new Float32Array(NP * 12),
      uvs = new Float32Array(NP * 8),
      al = new Float32Array(NP * 4),
      col = new Float32Array(NP * 12),
      ix = [];
    for (let i = 0; i < NP; i++) {
      const o = i * 4;
      uvs.set([-1, -1, 1, -1, 1, 1, -1, 1], i * 8);
      ix.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    const P = [];
    let seed = 7;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    g.setAttribute('alpha', new THREE.BufferAttribute(al, 1));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(ix);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      vertexShader:
        'attribute float alpha;attribute vec3 color;varying float va;varying vec3 vc;varying vec2 vu;void main(){va=alpha;vc=color;vu=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader:
        'varying float va;varying vec3 vc;varying vec2 vu;void main(){float across=smoothstep(1.,.2,abs(vu.y));float along=smoothstep(-1.,.55,vu.x)*smoothstep(1.,.8,vu.x);float a=across*along*va;if(a<.01)discard;gl_FragColor=vec4(mix(vc,vec3(1.),smoothstep(.2,1.,vu.x)*.5),a);}',
    });
    const mesh = new THREE.Mesh(g, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    scene.add(mesh);
    function spawn(q) {
      for (let t = 0; t < 12; t++) {
        const ax = rnd() < 0.5 ? 0 : 1,
          line = Math.round(((rnd() * 2 - 1) * H.Rmax) / GSP) * GSP,
          along = (rnd() * 2 - 1) * H.Rmax;
        const x = ax ? line : along,
          z = ax ? along : line;
        if (!H.inIsland(x, z) || H.edgeR(x, z) < CW || H.inBunker(x, z)) continue;
        q.ax = ax;
        q.line = line;
        q.a = along;
        q.age = 0;
        q.life = 1.3 + rnd() * 1.2;
        q.dir = 1;
        return;
      }
      q.ax = 0;
      q.line = 0;
      q.a = 0;
      q.age = 0;
      q.life = 1.5;
      q.dir = 1;
      q.dead = true;
    }
    for (let i = 0; i < NP; i++) {
      const q = {};
      spawn(q);
      q.age = rnd() * q.life;
      P.push(q);
    }
    let last = 0;
    const pt = (q, al_, off) => {
      const x = q.ax ? q.line + off : al_,
        z = q.ax ? al_ : q.line + off;
      return [x, yTop(x, z) + 0.04, z];
    };
    function update(now) {
      const dt = Math.min(0.05, (now - last) / 1000 || 0);
      last = now;
      mesh.visible = state.slope && !state.showHeat;
      if (!mesh.visible) return;
      for (let i = 0; i < NP; i++) {
        const q = P[i];
        q.age += dt;
        if (q.age >= q.life) spawn(q);
        const x = q.ax ? q.line : q.a,
          z = q.ax ? q.a : q.line;
        const gr = H.grad(x, z),
          gc = q.ax ? gr[1] : gr[0],
          gm = Math.hypot(gr[0], gr[1]);
        if (Math.abs(gc) > 1e-4) q.dir = -Math.sign(gc);
        q.a +=
          q.dir *
          (0.2 + 2.0 * Math.pow(clamp((gm * 100) / 6, 0, 1), 1.1)) *
          (state.acc ? 0.25 + 1.5 * (q.age / q.life) : 1) *
          dt;
        const nx = q.ax ? q.line : q.a,
          nz = q.ax ? q.a : q.line,
          u = q.age / q.life;
        const tl0 = q.ax ? [q.line, q.a - (q.dir * LEN) / 2] : [q.a - (q.dir * LEN) / 2, q.line],
          hd0 = q.ax ? [q.line, q.a + (q.dir * LEN) / 2] : [q.a + (q.dir * LEN) / 2, q.line],
          M2 = CW + 0.35;
        const ok =
          H.inIsland(nx, nz) &&
          H.edgeR(nx, nz) > M2 &&
          !H.inBunker(nx, nz) &&
          H.inIsland(tl0[0], tl0[1]) &&
          H.edgeR(tl0[0], tl0[1]) > M2 &&
          H.inIsland(hd0[0], hd0[1]) &&
          H.edgeR(hd0[0], hd0[1]) > M2;
        const tc = slopeTint(clamp((gm * 100) / 6, 0, 1)),
          fade = Math.sin(Math.PI * u),
          vis = clamp((Math.abs(gc) * 100 - 0.25) / 0.9, 0, 1);
        const tl = q.a - (q.dir * LEN) / 2,
          hd = q.a + (q.dir * LEN) / 2,
          w = WID / 2;
        const v = [pt(q, tl, -w), pt(q, hd, -w), pt(q, hd, w), pt(q, tl, w)];
        for (let k = 0; k < 4; k++) {
          const o = (i * 4 + k) * 3;
          pos[o] = v[k][0];
          pos[o + 1] = v[k][1];
          pos[o + 2] = v[k][2];
          col[o] = lerp(tc[0], 255, 0.45) / 255;
          col[o + 1] = lerp(tc[1], 255, 0.45) / 255;
          col[o + 2] = lerp(tc[2], 255, 0.45) / 255;
          al[i * 4 + k] = ok ? fade * vis * 0.95 : 0;
        }
      }
      g.attributes.position.needsUpdate = g.attributes.alpha.needsUpdate = g.attributes.color.needsUpdate = true;
    }
    return { update };
  })();

  const dirM = $('dirM'),
    dirA = $('dirA'),
    _v = new THREE.Vector3();
  const windM = $('windM'),
    windA = $('windA');
  function updDir() {
    const show = state.phase === 'aim';
    dirM.hidden = !show;
    windM.hidden = !show;
    if (!show) return;
    const g = geom(state, state.aim),
      a = state.aim,
      y = yTop(a.x, a.z);
    _v.set(a.x - g.ux * 4, y, a.z - g.uz * 4).project(cam);
    const x0 = _v.x,
      y0 = _v.y;
    _v.set(a.x, y, a.z).project(cam);
    const ang = (Math.atan2(_v.x - x0, _v.y - y0) * 180) / Math.PI;
    dirA.setAttribute('transform', 'rotate(' + ang.toFixed(1) + ')');
    const W = H.wind;
    _v.set(a.x, y, a.z).project(cam);
    const wx0 = _v.x,
      wy0 = _v.y;
    _v.set(a.x + W.x * 4, y, a.z + W.z * 4).project(cam);
    windA.setAttribute(
      'transform',
      'rotate(' + ((Math.atan2(_v.x - wx0, _v.y - wy0) * 180) / Math.PI).toFixed(1) + ')',
    );
  }
  function frame(now) {
    if (!alive) return;
    requestAnimationFrame(frame);
    updCam();
    updAimRib();
    stepJob();
    animBall(now);
    FLOW.update(now);
    updDir();
    if (flagUpd) flagUpd(now);
    GRASS.update(now);
    HZ.update(now);
    {
      const dt = Math.min(0.1, Math.max(0, (now - wfxT) / 1000));
      wfxT = now;
      WFX.update(dt, now / 1000);
    }
    {
      const dtf = Math.min(0.1, Math.max(0, (now - fxT) / 1000));
      fxT = now;
      fxUpdate(dtf, now);
    }
    renderer.render(scene, cam);
  }
  let fxT = 0;

  /* ---------- after the shot ---------- */
  function toResetAim() {
    state.phase = 'aim';
    state.anim = null;
    state.result = null;
    state.job = null;
    pendingRes = null;
    state.showHeat = false;
    state.heat = null;
    ball.visible = false;
    bshadow.visible = false;
    trGeo.setDrawRange(0, 0);
    flLine.visible = false;
    landMark.visible = false;
    hideBest();
    cometOff();
    revealTok++;
    paint();
    $('result').hidden = true;
    $('wait').hidden = true;
    $('bReopen').hidden = true;
    $('pick').hidden = false;
    $('shoot').disabled = false;
    requestAnimationFrame(resize);
    refresh();
  }
  $('bView').addEventListener('click', () => {
    $('result').hidden = true;
    $('bReopen').hidden = false;
  });
  $('bReopen').addEventListener('click', () => {
    $('result').hidden = false;
    $('bReopen').hidden = true;
  });
  $('bAgain').addEventListener('click', () => toResetAim());
  $('bNew').addEventListener('click', () => {
    if (opts.onNewHole) opts.onNewHole();
  });
  $('bNext').addEventListener('click', () => opts.onNext());
  $('bExit').addEventListener('click', () => opts.onExit());
  if (custom) {
    $('bNext').hidden = true;
    $('bAgain').hidden = false;
    $('bAgain').className = 'btn pri';
    $('bNew').hidden = !opts.onNewHole;
  } else $('bNext').textContent = opts.last ? 'See the round' : 'Next hole';
  let toastT = 0;
  function toast(m) {
    const t = $('toast');
    t.textContent = m;
    t.classList.add('on');
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.remove('on'), 1800);
  }

  /* ---------- boot ---------- */
  $('holeSub').textContent = 'Par 3 · ' + H.type + ' · ' + dateLabel;
  $('dPin').textContent = H.pinYd;
  $('sStimp').textContent = H.stimp.toFixed(1);
  {
    const W = H.wind,
      kmh = Math.round(W.mph * 1.609);
    $('windT').innerHTML = '<b>' + W.mph + '</b> mph<br><b>' + kmh + '</b> km/h';
  }
  $('modeChip').textContent = opts.chip;
  (function init() {
    /* default club: the one that needs a comfortable swing to the pin, so the first shot is playable */
    const need = geom({ club: 0, spin: 1, shape: NEU }, state.aim).dist * YD;
    let bi = 0,
      bd = 1e9;
    CLUBS.forEach((c, i) => {
      const d = Math.abs(need / c.y - 0.95);
      if (d < bd) {
        bd = d;
        bi = i;
      }
    });
    state.club = bi;
    on(window, 'resize', resize);
    {
      const ro = new ResizeObserver(resize);
      ro.observe($('dock'));
      offs.push(() => ro.disconnect());
    }
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    on(mq, 'change', () => setTimeout(accentSync, 50));
    {
      const mo = new MutationObserver(() => setTimeout(accentSync, 50));
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
      offs.push(() => mo.disconnect());
    }
    accentSync();
    paint();
    resize();
    refresh();
    if (opts.pending) {
      /* the shot was already taken: show where it finished and score it */
      const p = opts.pending;
      replayShot(p.sel, p.aim, { g1: p.g1, g2: p.g2 });
      state.job = analyze(p.sel, p.aim);
      $('pick').hidden = true;
      $('shoot').disabled = true;
      beginResultUI();
      showOutcome();
      requestAnimationFrame(resize);
    }
    requestAnimationFrame(frame);

    /* layout B: tapping the club, spin or shape card opens its choices in a sheet */
    {
      {
        const sh = $('bSheet'),
          btn = { club: $('bClub'), spin: $('bSpin'), shape: $('bShape') },
          T = { club: 'Club', spin: 'Spin', shape: 'Shape' };
        const badges = () => {
          if (innerWidth >= 700) return;
          const top = (sh.hidden ? $('dock') : sh).getBoundingClientRect().top;
          for (const dm of [$('dirM'), $('windM')]) dm.style.bottom = Math.round(innerHeight - top + 6) + 'px';
        };
        const close = () => {
          sh.hidden = true;
          badges();
          for (const k in btn) btn[k].setAttribute('aria-expanded', 'false');
        };
        const open = (k) => {
          if (state.phase !== 'aim') return;
          if (!sh.hidden && sh.dataset.k === k) {
            close();
            return;
          }
          sh.dataset.k = k;
          $('bSheetT').textContent = T[k];
          sh.hidden = false;
          badges();
          for (const j in btn) btn[j].setAttribute('aria-expanded', String(j === k));
          if (k === 'club') {
            const rl = $('clubs'),
              on = rl.querySelector('.club[aria-pressed="true"]');
            if (on) rl.scrollLeft = on.offsetLeft - (rl.clientWidth - on.offsetWidth) / 2;
          }
        };
        for (const k in btn) btn[k].addEventListener('click', () => open(k));
        $('bDone').addEventListener('click', () => {
          close();
        });
        sh.addEventListener('click', (e) => {
          if (e.target.closest('[data-k] button')) {
            setTimeout(() => {
              close();
              refresh();
            }, 120);
          }
        });
        $('shoot').addEventListener('click', close, true);
      }
    }
  })();

  return {
    destroy() {
      alive = false;
      revealTok++;
      clearTimeout(toastT);
      for (const f of offs) f();
      renderer.dispose();
      try {
        renderer.forceContextLoss();
      } catch (e) {}
      root.innerHTML = '';
    },
  };
}
