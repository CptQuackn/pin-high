import { ENGINE_VERSION, makeHole } from '@pin-high/engine';
import type { Hand } from './settings';
import { keys, read, remove, write } from './storage';

export type RoundMode = 'today' | 'casual';
export const HOLES = 9;

/** The shot as taken: the decision plus the spread sample, so a resumed hole replays the same ball. */
export interface Shot {
  sel: { club: number; spin: number; shape: number; hand: Hand };
  aim: { x: number; z: number };
  g1: number;
  g2: number;
}

/** What the hole screen reports once the shot is scored (engine V2: scoreHoleV2). */
export interface HoleResult {
  total: number;
  tier: string;
  cost: number;
  ball: number;
  decisionScore: number;
  ballScore: number;
  /** Finish: green, bunker, water or holed. */
  s: string;
  /** Feet from the pin, null when holed or in the water. */
  ft: number | null;
  out: string;
  sel: Shot['sel'];
  aim: Shot['aim'];
}

export interface RoundHole {
  key: string;
  shot?: Shot;
  result?: HoleResult;
}

export interface Round {
  mode: RoundMode;
  /** Local date (YYYY-MM-DD) the round belongs to; for casual rounds, the day it was started. */
  date: string;
  holes: RoundHole[];
  engine: string;
  startedAt: number;
  finishedAt?: number;
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Today's date, local time. The daily reset is local midnight for now: the reset time is one of Keven's open
 * decisions (docs/BRIEF.md), so this is a placeholder.
 */
export function today(now = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function msToReset(now = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return next.getTime() - now.getTime();
}

/** Today's 9: the same keys on every device, so everyone plays the same holes. */
export function dailyKeys(date: string): string[] {
  return Array.from({ length: HOLES }, (_, i) => `${date}/${i + 1}`);
}

export function randomKey(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

function newRound(mode: RoundMode, date: string): Round {
  const base = randomKey('casual');
  const ks = mode === 'today' ? dailyKeys(date) : Array.from({ length: HOLES }, (_, i) => `${base}/${i + 1}`);
  return { mode, date, holes: ks.map((key) => ({ key })), engine: ENGINE_VERSION, startedAt: Date.now() };
}

const storeKey = (mode: RoundMode, date: string) => (mode === 'today' ? `round:today:${date}` : 'round:casual');

/** The round in progress (or today's finished round); creates one when there is none. */
export function currentRound(mode: RoundMode, date = today()): Round {
  const saved = read<Round | null>(storeKey(mode, date), null);
  if (saved && (mode === 'today' || !saved.finishedAt)) return saved;
  const r = newRound(mode, date);
  saveRound(r);
  return r;
}

export function peekToday(date = today()): Round | null {
  return read<Round | null>(storeKey('today', date), null);
}

export function peekCasual(): Round | null {
  return read<Round | null>('round:casual', null);
}

export function saveRound(r: Round): void {
  write(storeKey(r.mode, r.date), r);
}

export function discardCasual(): void {
  remove('round:casual');
}

/** Index of the next hole to play, or -1 when all nine are scored. */
export function nextHole(r: Round): number {
  return r.holes.findIndex((h) => !h.result);
}

export function recordShot(r: Round, i: number, shot: Shot): void {
  r.holes[i]!.shot = shot;
  saveRound(r);
}

export function recordResult(r: Round, i: number, res: HoleResult): void {
  r.holes[i]!.result = res;
  if (nextHole(r) < 0 && !r.finishedAt) {
    r.finishedAt = Date.now();
    addHistory(r);
  }
  saveRound(r);
}

/* ---------- finished rounds and stats ---------- */

export interface HistoryEntry {
  mode: RoundMode;
  date: string;
  scores: number[];
  holeOuts: number;
  finishedAt: number;
}

function addHistory(r: Round): void {
  const h = read<HistoryEntry[]>('history', []);
  h.push({
    mode: r.mode,
    date: r.date,
    scores: r.holes.map((x) => x.result!.total),
    holeOuts: r.holes.filter((x) => x.result!.s === 'holed').length,
    finishedAt: r.finishedAt!,
  });
  write('history', h.slice(-500));
}

export interface Stats {
  /** Consecutive days with a finished Today's 9, counting back from today (or yesterday if today isn't done). */
  streak: number;
  avgPerHole: number | null;
  holeOuts: number;
  rounds: number;
}

export function stats(now = new Date()): Stats {
  const h = read<HistoryEntry[]>('history', []);
  const days = new Set(h.filter((e) => e.mode === 'today').map((e) => e.date));
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (!days.has(today(d))) d.setDate(d.getDate() - 1);
  let streak = 0;
  while (days.has(today(d))) {
    streak++;
    d.setDate(d.getDate() - 1);
  }
  const all = h.flatMap((e) => e.scores);
  return {
    streak,
    avgPerHole: all.length ? Math.round(all.reduce((a, b) => a + b, 0) / all.length) : null,
    holeOuts: h.reduce((a, e) => a + e.holeOuts, 0),
    rounds: h.length,
  };
}

/** Old daily-round records, so the list doesn't grow forever. Keeps the last 60 days. */
export function pruneOldRounds(date = today()): void {
  const cut = new Date(date + 'T12:00:00');
  cut.setDate(cut.getDate() - 60);
  const limit = today(cut);
  for (const k of keys('round:today:')) if (k.slice('round:today:'.length) < limit) remove(k);
}

/** Short facts about a hole for lists: archetype, distance, wind. */
export function holeFacts(key: string): { type: string; yd: number; mph: number } {
  const H = makeHole(key);
  return { type: H.type, yd: H.pinYd, mph: H.wind.mph };
}
