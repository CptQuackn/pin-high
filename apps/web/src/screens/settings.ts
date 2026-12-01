import { ENGINE_VERSION } from '@pin-high/engine';
import { loadSettings, saveSettings, type Settings } from '../settings';
import { esc, icons, onClick, screen } from '../ui';

function seg<K extends keyof Settings>(key: K, label: string, opts: [Settings[K], string][], cur: Settings[K]): string {
  return `<div class="s-row"><span>${esc(label)}</span><div class="s-seg" role="group" aria-label="${esc(label)}">${opts
    .map(
      ([v, t]) =>
        `<button data-k="${String(key)}" data-v="${esc(String(v))}" aria-pressed="${v === cur}">${esc(t)}</button>`,
    )
    .join('')}</div></div>`;
}

export function renderSettings(root: HTMLElement, back: () => void): void {
  const s = loadSettings();
  screen(
    root,
    `<div class="page">
  <header class="p-top"><button class="m-icon" id="sBack" aria-label="Back">${icons.back}</button><h1>Settings</h1></header>
  <section class="s-card">
    ${seg(
      'hand',
      'You play',
      [
        ['R', 'Right'],
        ['L', 'Left'],
      ],
      s.hand,
    )}
    ${seg(
      'vibrate',
      'Vibration',
      [
        [true, 'On'],
        [false, 'Off'],
      ],
      s.vibrate,
    )}
    ${seg(
      'theme',
      'Hole theme',
      [
        ['auto', 'Auto'],
        ['light', 'Light'],
        ['dark', 'Dark'],
      ],
      s.theme,
    )}
  </section>
  <p class="s-note">Handedness mirrors draws and fades. Vibration needs a phone that supports it. Distances are in yards for now.</p>
  <p class="s-foot">Engine ${esc(ENGINE_VERSION)} · rules V2</p>
</div>`,
  );
  onClick(root, '#sBack', back);
  onClick(root, '.s-seg button', (b) => {
    const k = b.dataset.k as keyof Settings;
    const raw = b.dataset.v!;
    const v = k === 'vibrate' ? raw === 'true' : raw;
    const next = { ...loadSettings(), [k]: v } as Settings;
    saveSettings(next);
    b.parentElement!.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  });
}
