import { legacy, read, write } from './storage';

export type Hand = 'R' | 'L';
export type Theme = 'auto' | 'light' | 'dark';

export interface Settings {
  hand: Hand;
  vibrate: boolean;
  theme: Theme;
}

const DEFAULTS: Settings = {
  hand: legacy('hand') === 'L' ? 'L' : 'R',
  vibrate: legacy('snd') !== '0',
  theme: ((t) => (t === 'light' || t === 'dark' ? t : 'auto'))(legacy('theme')),
};

export function loadSettings(): Settings {
  return { ...DEFAULTS, ...read<Partial<Settings>>('settings', {}) };
}

export function saveSettings(s: Settings): void {
  write('settings', s);
  applyTheme(s.theme);
}

export function applyTheme(t: Theme): void {
  if (t === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', t);
}
