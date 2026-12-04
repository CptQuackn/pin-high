import * as E from '@pin-high/engine';
import { type HoleCtx, type LoopApi, $, buf, touch, PB, TR } from './ctx';
import type { AnalyzeReply, AnalyzeRequest } from './analyze.worker';

export function initLoop(hs: HoleCtx): Omit<LoopApi, 'pendingRes'> {
  /* ---------- animation loop ---------- */
  const total = (Math.PI * hs.H.R * hs.H.R) / 3.24;
  const progress = (n: number) => {
    $('wBarI').style.width = Math.min(96, (n / total) * 100) + '%';
  };
  /* One analysis step can take a second or more (V3 simulates putts), so on the main thread it would freeze the
     ball flight. It runs in a worker; the generator on the main thread is only a fallback. */
  let worker: Worker | null = null,
    noWorker = false;
  hs.offs.push(() => worker?.terminate());
  function startJob(sel: E.Selection, aim: E.Point) {
    hs.state.job?.cancel();
    /* only the selection's own fields: callers may pass the whole state */
    const plain: E.Selection = { club: sel.club, spin: sel.spin, shape: sel.shape, hand: sel.hand ?? hs.HAND };
    if (!noWorker) {
      try {
        worker ??= new Worker(new URL('./analyze.worker.ts', import.meta.url), { type: 'module' });
      } catch {
        noWorker = true;
      }
    }
    if (!worker || noWorker) {
      const gen = hs.analyze(sel, aim);
      hs.state.job = { gen, cancel() {} };
      return;
    }
    const w = worker;
    let live = true;
    const job = {
      cancel() {
        live = false;
      },
    };
    hs.state.job = job;
    w.onmessage = (e: MessageEvent<AnalyzeReply>) => {
      if (!live || hs.state.job !== job) return;
      const d = e.data;
      if ('p' in d) progress(d.p);
      else {
        hs.state.job = null;
        finishAnalysisWhenReady(d.done);
      }
    };
    w.onerror = (ev) => {
      /* the worker could not load (e.g. blocked by the host): fall back to the main thread */
      ev.preventDefault();
      w.terminate();
      worker = null;
      noWorker = true;
      if (live && hs.state.job === job) hs.state.job = { gen: hs.analyze(sel, aim), cancel() {} };
    };
    w.postMessage({ key: hs.opts.key, sel: plain, aim: { x: aim.x, z: aim.z } } satisfies AnalyzeRequest);
  }
  function stepJob() {
    const gen = hs.state.job?.gen;
    if (!gen) return;
    const t0 = performance.now(),
      budget = hs.state.phase === 'done' ? 24 : 7;
    while (performance.now() - t0 < budget) {
      const r = gen.next();
      if (r.done) {
        hs.state.job = null;
        finishAnalysisWhenReady(r.value);
        return;
      }
      progress(r.value);
    }
  }
  hs.pendingRes = null;
  function finishAnalysisWhenReady(v: E.Analysis) {
    hs.pendingRes = v;
    tryFinish();
  }
  function tryFinish() {
    if (hs.pendingRes && hs.state.phase === 'done') {
      const v = hs.pendingRes;
      hs.pendingRes = null;
      hs.finishAnalysis(v);
    }
  }
  function animBall(now: number) {
    const a = hs.state.anim;
    if (!a || hs.state.phase === 'aim') return;
    const tt = (now - a.t0) / 1000,
      gy = (x: number, z: number) => hs.yTop(x, z) + 0.22,
      oc = hs.state.outcome!,
      water = oc.s === 'water',
      holed = oc.s === 'holed',
      cnt = a.rec.length / 2 - 1;
    let x: number, y: number, z: number;
    if (tt < a.Tf) {
      const t = tt / a.Tf,
        f = hs.flightAt(a, t);
      x = f.x;
      z = f.z;
      y = f.y;
      hs.cometAt(a, t);
    } else {
      if (!hs.flLine.visible) {
        hs.flLine.visible = true;
        hs.landMark.visible = true;
      }
      if (!a.landed) {
        a.landed = true;
        hs.cometOff();
        hs.impactFx(a);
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
          hs.ball.visible = false;
          hs.bshadow.visible = false;
        }
      } else if (holed && !rolling) {
        const tf = t2 - endT;
        y = gy(x, z) - 0.12 - 3.4 * tf * tf;
        if (y < gy(x, z) - 0.9) {
          hs.ball.visible = false;
          hs.bshadow.visible = false;
        }
        if (!a.cupped) {
          a.cupped = true;
          hs.SFX.cup();
          hs.buzz([25, 40, 25]);
          hs.sparkAt(x, gy(x, z), z, 0xffd24d, 46, 5.5);
        }
      } else y = gy(x, z) + hs.hopOffset(t2, a.h0);
      const n = Math.min(TR - 1, i + 1),
        arr = buf(hs.trGeo);
      for (let q = a.last; q < n; q++) {
        const rx = a.rec[q * 2],
          rz = a.rec[q * 2 + 1];
        arr[q * 3] = rx;
        arr[q * 3 + 1] = hs.yTop(rx, rz) + 0.1;
        arr[q * 3 + 2] = rz;
      }
      a.last = n;
      touch(hs.trGeo);
      hs.trGeo.setDrawRange(0, n);
      if (!rolling && hs.state.phase !== 'done' && t2 > endT + (water ? 1.6 : holed ? 0.8 : 0.4)) {
        hs.state.phase = 'done';
        hs.showOutcome();
        tryFinish();
      }
    }
    hs.ball.position.set(x, y, z);
    const gnd = hs.yTop(x, z) + 0.04,
      hgt = Math.max(0, y - gnd);
    hs.bshadow.position.set(x, gnd, z);
    hs.bshadow.scale.setScalar(Math.max(0.4, 1 - hgt * 0.04));
    hs.bshadow.material.opacity = water && hgt > 2 && !hs.H.inIsland(x, z) ? 0 : Math.max(0.08, 0.35 - hgt * 0.012);
  }

  return { startJob, stepJob, animBall };
}
