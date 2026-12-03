import * as THREE from 'three';
import * as E from '@pin-high/engine';
import { type HoleCtx, type CameraApi, $, VE } from './ctx';

export function initCamera(hs: HoleCtx): CameraApi {
  /* ---------- camera ---------- */
  const cs = { az: 0, pol: 0.95, zoom: 1, azT: 0, polT: 0.95, zoomT: 1 },
    tgt = new THREE.Vector3(hs.H.vcx, 0.5 * VE, hs.H.vcz);
  let fitD = 60,
    viewOff = 0;
  function resize() {
    const w = window.innerWidth,
      h = window.innerHeight;
    hs.renderer.setSize(w, h, false);
    hs.cam.aspect = w / h;
    const t = Math.tan((hs.cam.fov * Math.PI) / 360);
    {
      const vr = Math.max(hs.H.Rview, hs.H.Rmax),
        k = 2.3;
      fitD = Math.max((vr * k) / (2 * t), (vr * k) / (2 * t * hs.cam.aspect));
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
    hs.cam.setViewOffset(w, h, 0, viewOff, w, h);
    hs.cam.updateProjectionMatrix();
  }
  function updCam() {
    cs.az += (cs.azT - cs.az) * 0.14;
    cs.pol += (cs.polT - cs.pol) * 0.14;
    cs.zoom += (cs.zoomT - cs.zoom) * 0.14;
    const d = fitD * cs.zoom;
    hs.cam.position.set(
      tgt.x + d * Math.sin(cs.pol) * Math.sin(cs.az),
      tgt.y + d * Math.cos(cs.pol),
      tgt.z + d * Math.sin(cs.pol) * Math.cos(cs.az),
    );
    hs.cam.lookAt(tgt);
  }
  const ptrs = new Map<number, { x: number; y: number }>();
  let drag: { t: number; moved: number } | null = null,
    pinchD = 0;
  const ray = new THREE.Raycaster();
  hs.cv.addEventListener('pointerdown', (e) => {
    hs.cv.setPointerCapture(e.pointerId);
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 1) drag = { t: performance.now(), moved: 0 };
    else if (drag) drag.moved = 99;
    pinchD = 0;
  });
  hs.cv.addEventListener('pointermove', (e) => {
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
        cs.zoomT = E.clamp((cs.zoomT * pinchD) / dd, 0.5, 1.5);
        cs.zoom = cs.zoomT;
      }
      pinchD = dd;
      return;
    }
    if (drag) {
      drag.moved += Math.abs(dx) + Math.abs(dy);
      if (drag.moved > 6) {
        cs.azT -= dx * 0.006;
        cs.polT = E.clamp(cs.polT - dy * 0.005, 0.15, 1.38);
        cs.az = cs.azT;
        cs.pol = cs.polT;
      }
    }
  });
  function endPtr(e: PointerEvent) {
    const was = ptrs.has(e.pointerId);
    ptrs.delete(e.pointerId);
    if (was && drag && ptrs.size === 0 && drag.moved <= 6 && performance.now() - drag.t < 600 && e.type === 'pointerup')
      pickAt(e.clientX, e.clientY);
    if (ptrs.size === 0) drag = null;
    pinchD = 0;
  }
  hs.cv.addEventListener('pointerup', endPtr);
  hs.cv.addEventListener('pointercancel', endPtr);
  hs.cv.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      cs.zoomT = E.clamp(cs.zoomT * (1 + Math.sign(e.deltaY) * 0.08), 0.5, 1.5);
    },
    { passive: false },
  );
  function pickAt(cx: number, cy: number) {
    if (hs.state.phase !== 'aim') return;
    const r = hs.cv.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), hs.cam);
    const hit = ray.intersectObject(hs.topMesh, false)[0];
    if (hit) {
      hs.setAim(hit.point.x, hit.point.z);
      $('hint').classList.add('gone');
    }
  }

  return { cs, resize, updCam };
}
