import * as E from '@pin-high/engine';
import { type HoleCtx, type SurfaceApi } from './ctx';

export function initSurface(hs: HoleCtx): SurfaceApi {
  /* ---------- surface texture ---------- */
  const N = 1024;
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
      const z = ((j + 0.5) / N - 0.5) * 2 * hs.H.S;
      for (let i = 0; i < N; i++) {
        const x = ((i + 0.5) / N - 0.5) * 2 * hs.H.S,
          p = j * N + i,
          r = Math.hypot(x, z),
          th0 = Math.atan2(z, x),
          ro = hs.H.outline(th0);
        if (r > ro) {
          if (r <= hs.H.vOutline(th0)) {
            fIn[p] = 1;
            fAp[p] = 1;
            for (const h of hs.H.hazards) {
              const q = hs.H.hq(h, x, z);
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
        fHgt[p] = hs.H.h(x, z);
        const g = hs.H.grad(x, z);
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
  type RGB = [number, number, number];
  const ramp: [number, RGB, number][] = [
    [0, [44, 108, 76], 0],
    [0.35, [176, 206, 128], 0.42],
    [0.7, [232, 182, 92], 0.6],
    [1, [218, 110, 76], 0.7],
  ];
  function slopeTint(t: number): [number, number, number, number] {
    for (let i = 1; i < ramp.length; i++) {
      if (t <= ramp[i][0]) {
        const a = ramp[i - 1],
          b = ramp[i],
          u = (t - a[0]) / (b[0] - a[0]);
        return [
          E.lerp(a[1][0], b[1][0], u),
          E.lerp(a[1][1], b[1][1], u),
          E.lerp(a[1][2], b[1][2], u),
          E.lerp(a[2], b[2], u),
        ];
      }
    }
    return [218, 110, 76, 0.7];
  }
  const heatStops: [number, RGB][] = [
    [0, [238, 248, 160]],
    [0.35, [64, 170, 160]],
    [1, [40, 30, 96]],
  ];
  function heatCol(t: number): RGB {
    for (let i = 1; i < heatStops.length; i++) {
      if (t <= heatStops[i][0]) {
        const a = heatStops[i - 1],
          b = heatStops[i],
          u = (t - a[0]) / (b[0] - a[0]);
        return [E.lerp(a[1][0], b[1][0], u), E.lerp(a[1][1], b[1][1], u), E.lerp(a[1][2], b[1][2], u)];
      }
    }
    return heatStops[2][1];
  }
  const GSP = 1.47,
    GW = 0.0195,
    GS = 0.026;
  /* cheap integer hash for the grass texture: a stable pseudo-random 0..1 per texel */
  const hsh = (x: number, y: number) => {
    let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  /* the rim of rough: the texture is only a dark base under the 3D blades; slightly lighter next to the green */
  function grassRGB(i: number, j: number, fe: number): RGB {
    const n = 0.9 + 0.2 * hsh(i >> 2, j >> 2),
      br = (0.8 + 0.3 * E.clamp(fe / E.CW, 0, 1)) * n;
    return [24 * br, 58 * br, 44 * br];
  }
  function paint() {
    const ctx = hs.canvas2.getContext('2d')!,
      img = ctx.createImageData(N, N),
      d = img.data,
      heat = hs.state.showHeat && hs.state.heat ? hs.state.heat : null;
    for (let j = 0; j < N; j++) {
      const z = ((j + 0.5) / N - 0.5) * 2 * hs.H.S;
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
              e = E.clamp((s0 - 0.8) / 0.2, 0, 1),
              m = E.clamp((1.0 - s0) / 0.025 + 0.5, 0, 1);
            r = E.lerp(226, 196, e);
            g = E.lerp(207, 174, e);
            b = E.lerp(152, 122, e);
            const gr = grassRGB(i, j, E.CW * 0.5);
            r = E.lerp(gr[0], r, m);
            g = E.lerp(gr[1], g, m);
            b = E.lerp(gr[2], b, m);
          } else if (k === 4) {
            const s0 = fHzS[p],
              e = E.clamp((s0 - 0.7) / 0.3, 0, 1),
              m = E.clamp((1.0 - s0) / 0.025 + 0.5, 0, 1);
            r = E.lerp(30, 52, e);
            g = E.lerp(112, 150, e);
            b = E.lerp(150, 178, e);
            const gr = grassRGB(i, j, E.CW * 0.5);
            r = E.lerp(gr[0], r, m);
            g = E.lerp(gr[1], g, m);
            b = E.lerp(gr[2], b, m);
          } else {
            const gr = grassRGB(i, j, E.CW * 0.5);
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
        const x = ((i + 0.5) / N - 0.5) * 2 * hs.H.S;
        let r = C.green[0],
          g = C.green[1],
          b = C.green[2];
        const st = Math.floor((z + hs.H.S) / 1.7) & 1 ? 1.035 : 0.97;
        r *= st;
        g *= st;
        b *= st;
        const gm = Math.hypot(fGx[p], fGz[p]);
        const sand = fSand[p] < 1;
        if (sand) {
          const e = E.clamp((1 - fSand[p]) * 4, 0, 1);
          r = E.lerp(C.sandEdge[0], C.sand[0], e);
          g = E.lerp(C.sandEdge[1], C.sand[1], e);
          b = E.lerp(C.sandEdge[2], C.sand[2], e);
        } else {
          const fe = fEdge[p];
          const cm = (() => {
            const u = E.clamp((E.CW - fe) / 0.06 + 0.5, 0, 1);
            return u * u * (3 - 2 * u);
          })();
          if (cm > 0) {
            const gr = grassRGB(i, j, fe);
            r = E.lerp(r, gr[0], cm);
            g = E.lerp(g, gr[1], cm);
            b = E.lerp(b, gr[2], cm);
          }
          if (hs.state.slope && cm < 1) {
            const t = slopeTint(E.clamp((gm * 100) / 6, 0, 1));
            /* the green itself stays plain; only the grid lines and streaks carry the slope colour */
            if (fe > E.CW + 0.05) {
              const ax = Math.abs(((((x / GSP) % 1) + 1) % 1) - 0.5),
                az = Math.abs(((((z / GSP) % 1) + 1) % 1) - 0.5),
                dd = Math.min(0.5 - ax, 0.5 - az) * GSP;
              const la = E.clamp(1 - (dd - GW) / GS, 0, 1);
              if (la > 0) {
                const k = 0.95 * la * Math.min(1, (fe - E.CW - 0.05) / 0.5);
                r = E.lerp(r, E.lerp(t[0], 255, 0.12), k);
                g = E.lerp(g, E.lerp(t[1], 255, 0.12), k);
                b = E.lerp(b, E.lerp(t[2], 255, 0.12), k);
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
            const t = E.clamp((sv / sw - heat.min) / 0.9, 0, 1),
              hc = heatCol(t);
            r = E.lerp(r, hc[0], 0.82);
            g = E.lerp(g, hc[1], 0.82);
            b = E.lerp(b, hc[2], 0.82);
          }
        }
        d[o] = r;
        d[o + 1] = g;
        d[o + 2] = b;
        d[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    hs.tex.needsUpdate = true;
  }

  return { slopeTint, GSP, paint };
}
