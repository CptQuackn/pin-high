/* eslint-disable */
// @ts-nocheck
/*
 * The 3D hole screen. Ported from the v118 prototype (legacy/src/js/10..70 and body.html) with the playtest
 * changes of 2026-11-30 (experiments/playtest/build.cjs: layout B, spread ring, no sound, V2 scoring) and wired
 * to @pin-high/engine with rules V3 (V2 plus simulated putting). The legacy code relied on engine globals; the shim at the top of
 * mountHole() gives it the same names, bound to this hole and V3.
 *
 * Debt: untyped (ts-nocheck), kept close to the prototype so the port could be checked line by line. Splitting it into typed modules (scene, camera/aim, controls, flight, result) is the next step.
 */
import * as THREE from 'three';
import * as E from '@pin-high/engine';
import BODY from './body.html?raw';
import './hole.css';
import { initScene } from './scene';
import { initSurface } from './surface';
import { initCamera } from './camera';
import { initAim } from './aim';
import { initControls } from './controls';
import { initShot } from './shot';
import { initLoop } from './loop';
import { initFlow } from './flow';
import { initAfter } from './after';

export function mountHole(opts) {
  const hs = { opts };
  const root = opts.root;
  root.id = 'hole';
  root.innerHTML = BODY;
  hs.alive = true;
  const offs = [];
  const on = (t, ev, fn, o) => {
    t.addEventListener(ev, fn, o);
    offs.push(() => t.removeEventListener(ev, fn, o));
  };

  /* ---------- engine shim: legacy global names, bound to this hole and rules V3 ---------- */
  const R = E.V3;
  const { YD, FT, G, K, SG, FRM, CW, COLLAR, CUPR, BEV, CLUBS, SPIN, SHAPE, NEU, WATER_EV, clamp, lerp, gauss } = E;
  const VE = 5,
    TH = 0.48,
    PB = 2.6; /* legacy view constants: vertical exaggeration of the green, island slab thickness (m), roll playback speed */
  hs.H = null;
  hs.HAND = opts.hand === 'L' ? 'L' : 'R';
  const withHand = (sel) => (sel.hand ? sel : Object.assign({}, sel, { hand: hs.HAND }));
  const handSign = (sel) => (((sel && sel.hand) || hs.HAND) === 'L' ? -1 : 1);
  const geom = (sel, aim) => E.geom(hs.H, withHand(sel), aim, R);
  const landFrom = E.landFrom;
  const outcomeAt = (sel, L, rec) => E.outcomeAt(hs.H, withHand(sel), L, rec, false, R);
  const evOf = (o) => E.evOf(hs.H, o, R);
  const analyze = (sel, aim) => E.analyze(hs.H, withHand(sel), aim, { rules: R });
  const SPREAD = 'swing',
    MAXSW = R.maxSwing,
    MINSW = R.minSwing;

  const $ = (id) => document.getElementById(id);
  const pad = (n) => String(n).padStart(2, '0');
  const custom = opts.mode === 'practice'; /* practice: replay the hole and see the best shot */
  const dateStr = opts.key,
    dateLabel = opts.label;
  hs.H = E.makeHole(dateStr);

  const state = {
    club: 2,
    spin: 1,
    shape: NEU,
    aim: { x: hs.H.pin.x, z: hs.H.pin.z },
    phase: 'aim',
    slope: true,
    acc: false,
    heat: null,
    showHeat: false,
    practice: custom,
    anim: null,
    outcome: null,
    result: null,
    job: null,
  };

  Object.assign(hs, {
    root,
    offs,
    on,
    R,
    YD,
    FT,
    CW,
    CUPR,
    CLUBS,
    SPIN,
    SHAPE,
    NEU,
    WATER_EV,
    clamp,
    lerp,
    gauss,
    VE,
    TH,
    PB,
    geom,
    landFrom,
    outcomeAt,
    evOf,
    analyze,
    SPREAD,
    MAXSW,
    MINSW,
    $,
    custom,
    dateLabel,
    state,
  });
  initScene(hs);
  initSurface(hs);
  initCamera(hs);
  initAim(hs);
  initControls(hs);
  initShot(hs);
  initLoop(hs);
  initFlow(hs);
  initAfter(hs);

  /* ---------- boot ---------- */
  $('holeSub').textContent = 'Par 3 · ' + hs.H.type + ' · ' + dateLabel;
  $('dPin').textContent = hs.H.pinYd;
  $('sStimp').textContent = hs.H.stimp.toFixed(1);
  {
    const W = hs.H.wind,
      kmh = Math.round(W.mph * 1.609);
    $('windT').innerHTML = '<b>' + W.mph + '</b> mph<br><b>' + kmh + '</b> km/h';
  }
  $('modeChip').textContent = opts.chip;
  (function init() {
    /* default club: the one that needs a comfortable swing to the pin, so the first shot is playable */
    const need = geom({ club: 0, spin: 1, shape: NEU }, state.aim).dist * YD;
    let bi = 0,
      bd = 1e9;
    CLUBS.forEach((c, i) => {
      const d = Math.abs(need / c.y - 0.95);
      if (d < bd) {
        bd = d;
        bi = i;
      }
    });
    state.club = bi;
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
      state.job = analyze(p.sel, p.aim);
      $('pick').hidden = true;
      $('shoot').disabled = true;
      hs.beginResultUI();
      hs.showOutcome();
      requestAnimationFrame(hs.resize);
    }
    requestAnimationFrame(hs.frame);

    /* layout B: tapping the club, spin or shape card opens its choices in a sheet */
    {
      {
        const sh = $('bSheet'),
          btn = { club: $('bClub'), spin: $('bSpin'), shape: $('bShape') },
          T = { club: 'Club', spin: 'Spin', shape: 'Shape' };
        const badges = () => {
          if (innerWidth >= 700) return;
          const top = (sh.hidden ? $('dock') : sh).getBoundingClientRect().top;
          for (const dm of [$('dirM'), $('windM')]) dm.style.bottom = Math.round(innerHeight - top + 6) + 'px';
        };
        const close = () => {
          sh.hidden = true;
          badges();
          for (const k in btn) btn[k].setAttribute('aria-expanded', 'false');
        };
        const open = (k) => {
          if (state.phase !== 'aim') return;
          if (!sh.hidden && sh.dataset.k === k) {
            close();
            return;
          }
          sh.dataset.k = k;
          $('bSheetT').textContent = T[k];
          sh.hidden = false;
          badges();
          for (const j in btn) btn[j].setAttribute('aria-expanded', String(j === k));
          if (k === 'club') {
            const rl = $('clubs'),
              on = rl.querySelector('.club[aria-pressed="true"]');
            if (on) rl.scrollLeft = on.offsetLeft - (rl.clientWidth - on.offsetWidth) / 2;
          }
        };
        for (const k in btn) btn[k].addEventListener('click', () => open(k));
        $('bDone').addEventListener('click', () => {
          close();
        });
        sh.addEventListener('click', (e) => {
          if (e.target.closest('[data-k] button')) {
            setTimeout(() => {
              close();
              hs.refresh();
            }, 120);
          }
        });
        $('shoot').addEventListener('click', close, true);
      }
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
      } catch (e) {}
      root.innerHTML = '';
    },
  };
}
