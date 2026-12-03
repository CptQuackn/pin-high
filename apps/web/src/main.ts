import './app.css';
import type { HoleOptions, HoleScreen } from './hole/index';
import {
  currentRound,
  discardCasual,
  HOLES,
  nextHole,
  peekCasual,
  peekToday,
  pruneOldRounds,
  randomKey,
  recordResult,
  recordShot,
  type RoundMode,
} from './rounds';
import { renderMenu } from './screens/menu';
import { renderSettings } from './screens/settings';
import { renderSummary } from './screens/summary';
import { applyTheme, loadSettings, saveSettings, type Settings } from './settings';

const patchSettings = (p: Partial<Settings>) => saveSettings({ ...loadSettings(), ...p });

/*
 * Routes are plain hash names (works from any static folder and inside hosts that only pass #name):
 *   (none)     menu          #options
 *   #today     Today's 9     #today-summary
 *   #casual    Casual 9      #casual-summary
 *   #practice  one hole, replayable, best shot shown
 */
const app = document.getElementById('app')!;
let cleanup: (() => void) | null = null;

const go = (path: string) => {
  if (location.hash.replace(/^#/, '') === path) route();
  else location.hash = path;
};

/* the 3D hole screen (three.js) loads on first use, so the menu opens fast */
let holeMod: Promise<typeof import('./hole/index')> | null = null;
let nav = 0;
async function openHole(o: HoleOptions): Promise<HoleScreen | null> {
  const n = nav;
  holeMod ??= import('./hole/index');
  const { openHole } = await holeMod;
  return n === nav ? openHole(o) : null;
}

function fresh(): HTMLElement {
  nav++;
  cleanup?.();
  cleanup = null;
  app.innerHTML = '';
  const el = document.createElement('div');
  app.appendChild(el);
  window.scrollTo(0, 0);
  return el;
}

const NAME: Record<RoundMode, string> = { today: 'Today’s 9', casual: 'Casual 9' };

function playRound(mode: RoundMode): void {
  const r = currentRound(mode);
  const i = nextHole(r);
  if (i < 0) return go(`${mode}-summary`);
  const h = r.holes[i]!;
  const s = loadSettings();
  const el = fresh();
  void openHole({
    root: el,
    key: h.key,
    label: `Hole ${i + 1} of ${HOLES}`,
    chip: NAME[mode],
    mode: 'round',
    hand: h.shot?.sel.hand ?? s.hand,
    vibrate: s.vibrate,
    theme: s.theme,
    onSettings: patchSettings,
    last: i === HOLES - 1,
    pending: h.result ? null : (h.shot ?? null),
    onShot: (shot) => recordShot(r, i, shot),
    onResult: (res) => recordResult(r, i, res),
    onNext: () => (nextHole(r) < 0 ? go(`${mode}-summary`) : playRound(mode)),
    onExit: () => go(''),
  }).then((screen) => {
    if (screen) cleanup = () => screen.destroy();
  });
}

function practice(key = randomKey('practice')): void {
  const s = loadSettings();
  const el = fresh();
  void openHole({
    root: el,
    key,
    label: 'Practice',
    chip: 'Practice, does not count',
    mode: 'practice',
    hand: s.hand,
    vibrate: s.vibrate,
    theme: s.theme,
    onSettings: patchSettings,
    onShot: () => {},
    onResult: () => {},
    onNext: () => {},
    onExit: () => go(''),
    onNewHole: () => practice(),
  }).then((screen) => {
    if (screen) cleanup = () => screen.destroy();
  });
}

function route(): void {
  const path = location.hash.replace(/^#/, '') || '';
  switch (path) {
    case 'options':
      renderSettings(fresh(), () => go(''));
      return;
    case 'today':
      return playRound('today');
    case 'casual':
      return playRound('casual');
    case 'today-summary': {
      const r = peekToday();
      if (!r) return go('');
      renderSummary(fresh(), r, { menu: () => go('') });
      return;
    }
    case 'casual-summary': {
      const r = peekCasual();
      if (!r || nextHole(r) >= 0) return go('casual');
      renderSummary(fresh(), r, {
        menu: () => go(''),
        again: () => {
          discardCasual();
          go('casual');
        },
      });
      return;
    }
    case 'practice':
      return practice();
    default: {
      const el = fresh();
      cleanup = renderMenu(el, {
        today: () => go('today'),
        todaySummary: () => go('today-summary'),
        casual: () => go('casual'),
        practice: () => go('practice'),
        settings: () => go('options'),
        refresh: () => route(),
      });
    }
  }
}

applyTheme(loadSettings().theme);
pruneOldRounds();
window.addEventListener('hashchange', route);
route();
