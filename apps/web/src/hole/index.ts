import type { HoleResult, Shot } from '../rounds';
import type { Hand, Settings, Theme } from '../settings';
import { mountHole } from './hole';

export interface HoleOptions {
  /** Element the hole screen fills (it takes over the element's id and contents). */
  root: HTMLElement;
  /** Seed key for makeHole. */
  key: string;
  /** Header text after "Par 3 · <type> · ", e.g. "Hole 3 of 9". */
  label: string;
  /** Small chip under the title, e.g. "Today's 9". */
  chip: string;
  /** practice: replayable, shows the best shot. round: one shot, reports it. */
  mode: 'practice' | 'round';
  hand: Hand;
  vibrate: boolean;
  theme: Theme;
  /** Last hole of a round: the result button reads "See the round". */
  last?: boolean;
  /** A shot already taken on this hole (resumed round): replay it and score it instead of aiming. */
  pending?: Shot | null;
  onShot(shot: Shot): void;
  onResult(result: HoleResult): void;
  onNext(): void;
  onExit(): void;
  /** A setting changed from the in-hole menu; save it. */
  onSettings(patch: Partial<Settings>): void;
  /** Practice only: play a different hole. */
  onNewHole?: () => void;
}

export interface HoleScreen {
  destroy(): void;
}

export const openHole: (o: HoleOptions) => HoleScreen = mountHole;
