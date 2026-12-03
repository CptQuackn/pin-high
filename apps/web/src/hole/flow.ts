import * as THREE from 'three';
import * as E from '@pin-high/engine';
import { type HoleCtx, type FlowApi, $ } from './ctx';

export function initFlow(hs: HoleCtx): FlowApi {
  /* ---------- slope flow blobs (travel downhill along grid lines) ---------- */
  /** One flow blob: it slides along a grid line (ax 0: along x, 1: along z) toward lower ground. */
  interface Blob {
    ax: number;
    line: number;
    a: number;
    age: number;
    life: number;
    dir: number;
    dead?: boolean;
  }
  const FLOW = (function () {
    const NP = 230,
      LEN = 0.95,
      WID = 0.26;
    const pos = new Float32Array(NP * 12),
      uvs = new Float32Array(NP * 8),
      al = new Float32Array(NP * 4),
      col = new Float32Array(NP * 12),
      ix: number[] = [];
    for (let i = 0; i < NP; i++) {
      const o = i * 4;
      uvs.set([-1, -1, 1, -1, 1, 1, -1, 1], i * 8);
      ix.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    const P: Blob[] = [];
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
    hs.scene.add(mesh);
    function spawn(q: Blob) {
      for (let t = 0; t < 12; t++) {
        const ax = rnd() < 0.5 ? 0 : 1,
          line = Math.round(((rnd() * 2 - 1) * hs.H.Rmax) / hs.GSP) * hs.GSP,
          along = (rnd() * 2 - 1) * hs.H.Rmax;
        const x = ax ? line : along,
          z = ax ? along : line;
        if (!hs.H.inIsland(x, z) || hs.H.edgeR(x, z) < E.CW || hs.H.inBunker(x, z)) continue;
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
      const q = {} as Blob;
      spawn(q);
      q.age = rnd() * q.life;
      P.push(q);
    }
    let last = 0;
    const pt = (q: Blob, al_: number, off: number) => {
      const x = q.ax ? q.line + off : al_,
        z = q.ax ? al_ : q.line + off;
      return [x, hs.yTop(x, z) + 0.04, z];
    };
    function update(now: number) {
      const dt = Math.min(0.05, (now - last) / 1000 || 0);
      last = now;
      mesh.visible = hs.state.slope && !hs.state.showHeat;
      if (!mesh.visible) return;
      for (let i = 0; i < NP; i++) {
        const q = P[i];
        q.age += dt;
        if (q.age >= q.life) spawn(q);
        const x = q.ax ? q.line : q.a,
          z = q.ax ? q.a : q.line;
        const gr = hs.H.grad(x, z),
          gc = q.ax ? gr[1] : gr[0],
          gm = Math.hypot(gr[0], gr[1]);
        if (Math.abs(gc) > 1e-4) q.dir = -Math.sign(gc);
        q.a +=
          q.dir *
          (0.2 + 2.0 * Math.pow(E.clamp((gm * 100) / 6, 0, 1), 1.1)) *
          (hs.state.acc ? 0.25 + 1.5 * (q.age / q.life) : 1) *
          dt;
        const nx = q.ax ? q.line : q.a,
          nz = q.ax ? q.a : q.line,
          u = q.age / q.life;
        const tl0 = q.ax ? [q.line, q.a - (q.dir * LEN) / 2] : [q.a - (q.dir * LEN) / 2, q.line],
          hd0 = q.ax ? [q.line, q.a + (q.dir * LEN) / 2] : [q.a + (q.dir * LEN) / 2, q.line],
          M2 = E.CW + 0.35;
        const ok =
          hs.H.inIsland(nx, nz) &&
          hs.H.edgeR(nx, nz) > M2 &&
          !hs.H.inBunker(nx, nz) &&
          hs.H.inIsland(tl0[0], tl0[1]) &&
          hs.H.edgeR(tl0[0], tl0[1]) > M2 &&
          hs.H.inIsland(hd0[0], hd0[1]) &&
          hs.H.edgeR(hd0[0], hd0[1]) > M2;
        const tc = hs.slopeTint(E.clamp((gm * 100) / 6, 0, 1)),
          fade = Math.sin(Math.PI * u),
          vis = E.clamp((Math.abs(gc) * 100 - 0.25) / 0.9, 0, 1);
        const tl = q.a - (q.dir * LEN) / 2,
          hd = q.a + (q.dir * LEN) / 2,
          w = WID / 2;
        const v = [pt(q, tl, -w), pt(q, hd, -w), pt(q, hd, w), pt(q, tl, w)];
        for (let k = 0; k < 4; k++) {
          const o = (i * 4 + k) * 3;
          pos[o] = v[k][0];
          pos[o + 1] = v[k][1];
          pos[o + 2] = v[k][2];
          col[o] = E.lerp(tc[0], 255, 0.45) / 255;
          col[o + 1] = E.lerp(tc[1], 255, 0.45) / 255;
          col[o + 2] = E.lerp(tc[2], 255, 0.45) / 255;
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
    const show = hs.state.phase === 'aim';
    dirM.hidden = !show;
    windM.hidden = !show;
    if (!show) return;
    const g = hs.geom(hs.state, hs.state.aim),
      a = hs.state.aim,
      y = hs.yTop(a.x, a.z);
    _v.set(a.x - g.ux * 4, y, a.z - g.uz * 4).project(hs.cam);
    const x0 = _v.x,
      y0 = _v.y;
    _v.set(a.x, y, a.z).project(hs.cam);
    const ang = (Math.atan2(_v.x - x0, _v.y - y0) * 180) / Math.PI;
    dirA.setAttribute('transform', 'rotate(' + ang.toFixed(1) + ')');
    const W = hs.H.wind;
    _v.set(a.x, y, a.z).project(hs.cam);
    const wx0 = _v.x,
      wy0 = _v.y;
    _v.set(a.x + W.x * 4, y, a.z + W.z * 4).project(hs.cam);
    windA.setAttribute(
      'transform',
      'rotate(' + ((Math.atan2(_v.x - wx0, _v.y - wy0) * 180) / Math.PI).toFixed(1) + ')',
    );
  }
  function frame(now: number) {
    if (!hs.alive) return;
    requestAnimationFrame(frame);
    hs.updCam();
    hs.updAimRib();
    hs.stepJob();
    hs.animBall(now);
    FLOW.update(now);
    updDir();
    if (hs.flagUpd) hs.flagUpd(now);
    hs.GRASS.update(now);
    hs.HZ.update(now);
    {
      const dt = Math.min(0.1, Math.max(0, (now - hs.wfxT) / 1000));
      hs.wfxT = now;
      hs.WFX.update(dt, now / 1000);
    }
    {
      const dtf = Math.min(0.1, Math.max(0, (now - fxT) / 1000));
      fxT = now;
      hs.fxUpdate(dtf, now);
    }
    hs.renderer.render(hs.scene, hs.cam);
  }
  let fxT = 0;

  return { frame };
}
