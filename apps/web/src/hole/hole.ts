/*
 * The 3D hole screen. Ported from the v118 prototype (legacy/src/js/10..70 and body.html) with the playtest
 * changes of 2026-11-30 (experiments/playtest/build.cjs: layout B, spread ring, no sound, V2 scoring) and wired
 * to @pin-high/engine with rules V3 (V2 plus simulated putting).
 *
 * mountHole() builds the shared context (ctx.ts) and hands it to each module in turn:
 *   scene    renderer, island, hazards, grass, wind ribbons, pin, aim marker, ball and trail
 *   surface  the green's texture: slope tint, grid, heat map
 *   camera   orbit/zoom, taps on the green
 *   aim      aim point, spread ellipse, aim line, readouts
 *   controls club/spin/shape pickers, in-hole menu
 *   shot     shot planning, flight, effects, scoring and the result card
 *   loop     analysis stepping and ball animation
 *   flow     slope flow blobs, direction/wind badges, the frame loop
 *   after    result buttons, toasts
 */
import * as E from '@pin-high/engine';
import BODY from './body.html?raw';
import './hole.css';
import { $, RULES, type Core, type HoleCtx, type HoleState } from './ctx';
import type { HoleOptions, HoleScreen } from './index';
import { initScene } from './scene';
import { initSurface } from './surface';
import { initCamera } from './camera';
import { initAim } from './aim';
import { initControls } from './controls';
import { initShot } from './shot';
import { initLoop } from './loop';
import { initFlow } from './flow';
import { initAfter } from './after';

export function mountHole(opts: HoleOptions): HoleScreen {
  const root = opts.root;
  root.id = 'hole';
  root.innerHTML = BODY;
  const offs: (() => void)[] = [];
  const on = (t: EventTarget, ev: string, fn: (e: Event) => void, o?: AddEventListenerOptions | boolean) => {
    t.addEventListener(ev, fn, o);
    offs.push(() => t.removeEventListener(ev, fn, o));
  };

  const H = E.makeHole(opts.key);
  /* the same hole in still air, for the readouts of scored rounds */
  const calmH: E.Hole = { ...H, wind: { ...H.wind, mph: 0 } };
  const assist = opts.mode === 'practice';
  const state: HoleState = {
    club: 2,
    spin: 1,
    shape: E.NEU,
    aim: { x: H.pin.x, z: H.pin.z },
    phase: 'aim',
    slope: true,
    acc: false,
    heat: null,
    showHeat: false,
    practice: opts.mode === 'practice',
    anim: null,
    outcome: null,
    result: null,
    job: null,
  };
  const core: Core = {
    opts,
    root,
    offs,
    on,
    alive: true,
    H,
    HAND: opts.hand === 'L' ? 'L' : 'R',
    state,
    custom: opts.mode === 'practice' /* practice: replay the hole and see the best shot */,
    dateLabel: opts.label,
    geom: (sel, aim) => E.geom(hs.H, withHand(sel), aim, RULES),
    assist,
    viewGeom: (sel, aim) =>
      assist ? E.geom(hs.H, withHand(sel), aim, RULES) : E.geom(calmH, withHand(sel), aim, RULES),
    outcomeAt: (sel, L, rec) => E.outcomeAt(hs.H, withHand(sel), L, rec, false, RULES),
    evOf: (o) => E.evOf(hs.H, o, RULES),
    analyze: (sel, aim) => E.analyze(hs.H, withHand(sel), aim, { rules: RULES }),
  };
  const withHand = (sel: E.Selection): E.Selection => (sel.hand ? sel : Object.assign({}, sel, { hand: hs.HAND }));
  /* the modules fill in the rest of the context; nothing reads a module's part before that module is built */
  const hs = core as HoleCtx;
  Object.assign(hs, initScene(hs));
  Object.assign(hs, initSurface(hs));
  Object.assign(hs, initCamera(hs));
  Object.assign(hs, initAim(hs));
  initControls(hs);
  Object.assign(hs, initShot(hs));
  Object.assign(hs, initLoop(hs));
  Object.assign(hs, initFlow(hs));
  Object.assign(hs, initAfter(hs));

  /* ---------- boot ---------- */
  $('holeSub').textContent = 'Par 3 · ' + hs.H.type + ' · ' + hs.dateLabel;
  $('dPin').textContent = String(hs.H.pinYd);
  $('sStimp').textContent = hs.H.stimp.toFixed(1);
  {
    const W = hs.H.wind,
      kmh = Math.round(W.mph * 1.609);
    $('windT').innerHTML = '<b>' + W.mph + '</b> mph<br><b>' + kmh + '</b> km/h';
  }
  $('modeChip').textContent = opts.chip;
  (function init() {
    /* practice: start on the club that needs a comfortable swing to the pin, so the first shot is playable.
       Scored rounds start on the middle of the bag: choosing the club is part of the decision. */
    const need = hs.geom({ club: 0, spin: 1, shape: E.NEU }, state.aim).dist * E.YD;
    let bi = 0,
      bd = 1e9;
    E.CLUBS.forEach((c, i) => {
      const d = Math.abs(need / c.y - 0.95);
      if (d < bd) {
        bd = d;
        bi = i;
      }
    });
    state.club = assist ? bi : Math.floor(E.CLUBS.length / 2);
    on(window, 'resize', hs.resize);
    {
      const ro = new ResizeObserver(hs.resize);
      ro.observe($('dock'));
      offs.push(() => ro.disconnect());
    }
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    on(mq, 'change', () => setTimeout(hs.accentSync, 50));
    {
      const mo = new MutationObserver(() => setTimeout(hs.accentSync, 50));
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
      offs.push(() => mo.disconnect());
    }
    hs.accentSync();
    hs.paint();
    hs.resize();
    hs.refresh();
    if (opts.pending) {
      /* the shot was already taken: show where it finished and score it */
      const p = opts.pending;
      hs.replayShot(p.sel, p.aim, { g1: p.g1, g2: p.g2 });
      state.job = hs.analyze(p.sel, p.aim);
      $('pick').hidden = true;
      $<HTMLButtonElement>('shoot').disabled = true;
      hs.beginResultUI();
      hs.showOutcome();
      requestAnimationFrame(hs.resize);
    }
    requestAnimationFrame(hs.frame);

    /* layout B: tapping the club, spin or shape card opens its choices in a sheet */
    {
      type Sheet = 'club' | 'spin' | 'shape';
      const sh = $('bSheet'),
        btn: Record<Sheet, HTMLElement> = { club: $('bClub'), spin: $('bSpin'), shape: $('bShape') },
        T: Record<Sheet, string> = { club: 'Club', spin: 'Spin', shape: 'Shape' },
        keys = Object.keys(btn) as Sheet[];
      const badges = () => {
        if (innerWidth >= 700) return;
        const top = (sh.hidden ? $('dock') : sh).getBoundingClientRect().top;
        for (const dm of [$('dirM'), $('windM')]) dm.style.bottom = Math.round(innerHeight - top + 6) + 'px';
      };
      const close = () => {
        sh.hidden = true;
        badges();
        for (const k of keys) btn[k].setAttribute('aria-expanded', 'false');
      };
      const open = (k: Sheet) => {
        if (state.phase !== 'aim') return;
        if (!sh.hidden && sh.dataset.k === k) {
          close();
          return;
        }
        sh.dataset.k = k;
        $('bSheetT').textContent = T[k];
        sh.hidden = false;
        badges();
        for (const j of keys) btn[j].setAttribute('aria-expanded', String(j === k));
        if (k === 'club') {
          const rl = $('clubs'),
            on = rl.querySelector<HTMLElement>('.club[aria-pressed="true"]');
          if (on) rl.scrollLeft = on.offsetLeft - (rl.clientWidth - on.offsetWidth) / 2;
        }
      };
      for (const k of keys) btn[k].addEventListener('click', () => open(k));
      $('bDone').addEventListener('click', () => {
        close();
      });
      sh.addEventListener('click', (e) => {
        if ((e.target as Element).closest('[data-k] button')) {
          setTimeout(() => {
            close();
            hs.refresh();
          }, 120);
        }
      });
      $('shoot').addEventListener('click', close, true);
    }
  })();

  return {
    destroy() {
      hs.alive = false;
      hs.revealTok++;
      clearTimeout(hs.toastT);
      for (const f of offs) f();
      hs.renderer.dispose();
      try {
        hs.renderer.forceContextLoss();
      } catch {
        /* context already gone */
      }
      root.innerHTML = '';
    },
  };
}
