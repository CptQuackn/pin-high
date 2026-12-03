/** Dispersion samples (standard normals) used to average a decision over its possible misses. */
import { gauss, mulberry32 } from './math.js';

/** Dispersion samples: pairs of standard normals along / across the line. */
export interface Samples {
  g1: number[];
  g2: number[];
}

/** One sample with no spread: the deterministic shot. */
export const Z0: Samples = { g1: [0], g2: [0] };

export function makeZ(n: number, seed: number): Samples {
  const r = mulberry32(seed);
  const a: number[] = [];
  const b: number[] = [];
  for (let i = 0; i < n; i++) {
    a.push(gauss(r));
    b.push(gauss(r));
  }
  return { g1: a, g2: b };
}
