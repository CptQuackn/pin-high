/*
 * Runs the best-shot analysis off the main thread, so the ball flight animates smoothly while it works.
 * The engine is pure, so the result is the same as running the generator on the main thread.
 */
import * as E from '@pin-high/engine';
import { RULES } from './ctx';

export interface AnalyzeRequest {
  key: string;
  sel: E.Selection;
  aim: E.Point;
}
export type AnalyzeReply = { p: number } | { done: E.Analysis };

self.onmessage = (e: MessageEvent<AnalyzeRequest>) => {
  const { key, sel, aim } = e.data;
  const it = E.analyze(E.makeHole(key), sel, aim, { rules: RULES });
  let r = it.next();
  while (!r.done) {
    (self as unknown as Worker).postMessage({ p: r.value } satisfies AnalyzeReply);
    r = it.next();
  }
  (self as unknown as Worker).postMessage({ done: r.value } satisfies AnalyzeReply);
};
