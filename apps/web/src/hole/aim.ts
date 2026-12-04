import * as THREE from 'three';
import * as E from '@pin-high/engine';
import { type HoleCtx, type AimApi, $, buf, touch, TAU, ELL, MAXSW, MINSW } from './ctx';

export function initAim(hs: HoleCtx): AimApi {
  /* ---------- aim / readouts ---------- */
  function setAim(x: number, z: number) {
    hs.state.aim = { x, z };
    refresh();
  }
  /* incoming shot line: where the ball is coming from */
  const srcG = new THREE.Group();
  hs.scene.add(srcG);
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
  const chevs: THREE.Mesh<THREE.ShapeGeometry, THREE.MeshBasicMaterial>[] = [];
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
    const x = c.getContext('2d')!;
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
  function updSrc(g: E.ShotGeom, a: E.Point) {
    srcG.visible = false;
    let dR = 1;
    while (dR < 80 && hs.H.inIsland(a.x - g.ux * dR, a.z - g.uz * dR)) dR += 0.5;
    const arr = buf(srcGeo),
      D0 = 0.9,
      D1 = dR + 6;
    let ly = hs.yTop(a.x, a.z);
    const at = (d: number) => {
      const x = a.x - g.ux * d,
        z = a.z - g.uz * d;
      if (hs.H.inIsland(x, z)) ly = hs.yTop(x, z);
      return [x, ly + 0.1, z];
    };
    for (let i = 0; i < SRCN; i++) {
      const p = at(D0 + ((D1 - D0) * i) / (SRCN - 1));
      arr[3 * i] = p[0];
      arr[3 * i + 1] = p[1];
      arr[3 * i + 2] = p[2];
    }
    touch(srcGeo);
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
  hs.scene.add(aimLine);
  function updAimLine(a: E.Point) {
    const sel = hs.state,
      g = hs.viewGeom(sel, a),
      L = { x: a.x, z: a.z, rx: g.rx, rz: g.rz, ux: g.ux, uz: g.uz },
      S0 = { x: hs.H.P.x, z: hs.H.P.z },
      fa = Object.assign({ S0, L }, hs.flightParams(sel, g, L, S0));
    const m = Math.max(6, Math.ceil(fa.R / 0.25) + 1);
    let n = 0,
      prev = false;
    for (let i = 0; i < m && n < ARN; i++) {
      const on = i % 10 < 6 || i === m - 1;
      if (!on) {
        prev = false;
        continue;
      }
      const f = hs.flightAt(fa, i / (m - 1));
      arPos[3 * n] = f.x;
      arPos[3 * n + 1] = f.y;
      arPos[3 * n + 2] = f.z;
      arFirst[n] = prev ? 0 : 1;
      arT[n] = i / (m - 1);
      prev = true;
      n++;
    }
    arCount = n;
    aimLine.visible = hs.state.phase === 'aim';
    updAimRib();
  }
  const _av = new THREE.Vector3(),
    _at = new THREE.Vector3(),
    _as = new THREE.Vector3();
  function updAimRib() {
    if (!aimLine.visible || !arCount) return;
    const pos = buf(aimLGeo),
      col = buf(aimLGeo, 'color'),
      idx = aimLGeo.index!.array as Uint16Array,
      px = (3 * Math.tan((hs.cam.fov * Math.PI) / 360) * 2) / Math.max(1, hs.cv.clientHeight);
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
      _av.set(x - hs.cam.position.x, y - hs.cam.position.y, z - hs.cam.position.z);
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
    touch(aimLGeo);
    touch(aimLGeo, 'color');
    aimLGeo.index!.needsUpdate = true;
  }
  function refresh() {
    const a = hs.state.aim,
      sel = hs.state,
      g = hs.viewGeom(sel, a);
    const y = hs.yTop(a.x, a.z) + 0.05;
    hs.aimG.position.set(a.x, y, a.z);
    const sgm = hs.H.grad(a.x, a.z),
      pc = Math.hypot(sgm[0], sgm[1]) * 100;
    $('sCarry').textContent = Math.round(g.dist * E.YD) + ' yd';
    $('sSlope').textContent = pc.toFixed(1) + '%';
    $('sArrow').style.transform = 'rotate(' + ((Math.atan2(-sgm[0], sgm[1]) * 180) / Math.PI).toFixed(0) + 'deg)';
    const need = Math.round(g.dist * E.YD),
      stock = E.CLUBS[hs.state.club].y;
    const ft = $('fit');
    ft.innerHTML =
      g.sw0 > MAXSW
        ? 'Out of reach: the <em>' +
          E.CLUBS[hs.state.club].n +
          '</em> carries ' +
          stock +
          ' yd and lands ' +
          Math.round(g.dist * E.YD - stock) +
          ' yd short'
        : '';
    ft.hidden = !ft.innerHTML;
    document.querySelectorAll('.club').forEach((el, i) => {
      const sw = need / E.CLUBS[i].y;
      el.classList.toggle('fits', hs.assist && sw >= MINSW && sw <= MAXSW);
      el.setAttribute('aria-pressed', String(i === hs.state.club));
    });
    {
      const rl = $('clubs'),
        on = document.querySelector<HTMLElement>('.club[aria-pressed="true"]');
      if (rl && on) rl.scrollLeft = on.offsetLeft - (rl.clientWidth - on.offsetWidth) / 2;
    }
    /* landing ring: where the ball lands on average with this club, 75% of shots inside */
    const cx = a.x + g.ux * g.still,
      cz = a.z + g.uz * g.still,
      k = 1.67,
      arr = buf(hs.ellGeo);
    for (let i = 0; i < ELL; i++) {
      const t = (i / ELL) * TAU,
        al = Math.cos(t) * g.sa * k,
        la = Math.sin(t) * g.sl * k,
        x = cx + g.ux * al + g.rx * la,
        zz = cz + g.uz * al + g.rz * la;
      arr[i * 3] = x;
      arr[i * 3 + 1] = hs.yTop(x, zz) + 0.08;
      arr[i * 3 + 2] = zz;
    }
    touch(hs.ellGeo);
    {
      const fa = buf(hs.ellFillGeo);
      fa.set(arr.subarray(0, ELL * 3));
      fa[ELL * 3] = cx;
      fa[ELL * 3 + 1] = hs.yTop(cx, cz) + 0.07;
      fa[ELL * 3 + 2] = cz;
      touch(hs.ellFillGeo);
    }
    hs.ell.visible = hs.ellFill.visible = hs.state.phase === 'aim';
    bSync(g);
    updSrc(g, a);
    updAimLine(a);
  }
  function accentSync() {
    const c = new THREE.Color(0xffffff);
    hs.aimMat.color.copy(c);
    srcMat.color.copy(c);
    chevs.forEach((m) => m.material.color.copy(c));
    hs.ellMat.color.copy(c);
    hs.trailMat.color.copy(c);
  }

  function bSync(g: E.ShotGeom) {
    const n = $('bClubN');
    if (!n) return;
    const c = E.CLUBS[hs.state.club],
      s = Math.round(g.swing * 100);
    n.textContent = c.n;
    const y = $('bClubY');
    /* the swing % includes the wind, so it is a practice aid only */
    y.textContent = hs.assist ? c.y + ' yd \u00b7 ' + s + '%' : c.y + ' yd';
    y.classList.toggle('warn', hs.assist && (s > 104 || s < 88));
    $('bSpinV').textContent = E.SPIN[hs.state.spin].n;
    $('bShapeV').textContent = E.SHAPE[hs.state.shape].n;
  }

  return { setAim, aimLine, updAimRib, refresh, accentSync };
}
