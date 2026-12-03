import * as E from '@pin-high/engine';
import type { Hand, Theme } from '../settings';
import { type HoleCtx, $ } from './ctx';

export function initControls(hs: HoleCtx): void {
  /* ---------- controls ---------- */
  /* shape buttons run left to right by how the ball bends on screen, so a lefty's row is mirrored */
  function mkShape() {
    const el = $('segShape');
    el.innerHTML = '';
    const order = E.SHAPE.map((_, i) => i);
    if (hs.HAND === 'L') order.reverse();
    order.forEach((i) => {
      const b = document.createElement('button');
      b.textContent = E.SHAPE[i].n;
      b.setAttribute('aria-pressed', String(hs.state.shape === i));
      b.addEventListener('click', () => {
        if (hs.state.phase !== 'aim') return;
        hs.state.shape = i;
        [...el.children].forEach((c) => c.setAttribute('aria-pressed', String(c === b)));
        hs.refresh();
      });
      el.appendChild(b);
    });
  }
  /* menu: handedness, vibration, theme, grid and back to the main menu. Changes are saved to Settings. */
  (function () {
    const m = $('menu'),
      b = $('menuB');
    const close = () => {
      m.hidden = true;
      b.setAttribute('aria-expanded', 'false');
    };
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      m.hidden = !m.hidden;
      b.setAttribute('aria-expanded', String(!m.hidden));
    });
    hs.on(document, 'pointerdown', (e) => {
      const t = e.target as Node | null;
      if (!m.hidden && !m.contains(t) && t !== b && !b.contains(t)) close();
    });
    hs.on(document, 'keydown', (e) => {
      if ((e as KeyboardEvent).key === 'Escape') close();
    });
  })();
  {
    const press = (id: string, v: string) =>
      [...$(id).children].forEach((x) => x.setAttribute('aria-pressed', String((x as HTMLElement).dataset.v === v)));
    press('segHand', hs.HAND);
    press('segTheme', hs.opts.theme || 'auto');
    $('tgVib').setAttribute('aria-pressed', String(hs.opts.vibrate !== false)); /* SFX is declared further down */
    /* handedness mirrors draws and fades, so it can only change before the shot */
    const pick = (e: Event) => (e.target as HTMLElement).dataset?.v;
    $('segHand').addEventListener('click', (e) => {
      const v = pick(e) as Hand | undefined;
      if (!v || v === hs.HAND) return;
      if (hs.state.phase !== 'aim') {
        hs.toast('Change hands before the shot');
        return;
      }
      hs.HAND = v;
      press('segHand', v);
      mkShape();
      hs.refresh();
      hs.opts.onSettings({ hand: v });
    });
    $('tgVib').addEventListener('click', () => {
      hs.SFX.set(!hs.SFX.on);
      $('tgVib').setAttribute('aria-pressed', String(hs.SFX.on));
      if (hs.SFX.on) hs.buzz(20);
      hs.opts.onSettings({ vibrate: hs.SFX.on });
    });
    $('segTheme').addEventListener('click', (e) => {
      const v = pick(e) as Theme | undefined;
      if (!v) return;
      press('segTheme', v);
      hs.opts.onSettings({ theme: v });
    });
  }
  function mkSeg(id: string, items: readonly { n: string }[], key: 'spin' | 'shape') {
    const el = $(id);
    el.innerHTML = '';
    items.forEach((it, i) => {
      const b = document.createElement('button');
      b.textContent = it.n;
      b.setAttribute('aria-pressed', String(hs.state[key] === i));
      b.addEventListener('click', () => {
        if (hs.state.phase !== 'aim') return;
        hs.state[key] = i;
        [...el.children].forEach((c, j) => c.setAttribute('aria-pressed', String(j === i)));
        hs.refresh();
      });
      el.appendChild(b);
    });
  }
  (function () {
    const rail = $('clubs');
    E.CLUBS.forEach((c, i) => {
      const b = document.createElement('button');
      b.className = 'club';
      b.innerHTML = '<b>' + c.n + '</b><span>' + c.y + ' yd</span>';
      b.addEventListener('click', () => {
        if (hs.state.phase !== 'aim') return;
        hs.state.club = i;
        hs.refresh();
      });
      rail.appendChild(b);
    });
    mkSeg('segSpin', E.SPIN, 'spin');
    mkShape();
  })();
  function setTog(id: string, key: 'slope' | 'acc' | 'showHeat', fn?: () => void) {
    $(id).addEventListener('click', () => {
      hs.state[key] = !hs.state[key];
      $(id).setAttribute('aria-pressed', String(hs.state[key]));
      hs.paint();
      if (fn) fn();
    });
  }
  setTog('tgSlope', 'slope');
  $('vApproach').addEventListener('click', () => {
    hs.cs.azT = 0;
    hs.cs.polT = 0.95;
    hs.cs.zoomT = 1;
  });
  $('vTop').addEventListener('click', () => {
    hs.cs.azT = 0;
    hs.cs.polT = 0.17;
    hs.cs.zoomT = 0.92;
  });
}
