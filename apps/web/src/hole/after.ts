/* eslint-disable */
// @ts-nocheck
import * as THREE from 'three';
import * as E from '@pin-high/engine';

export function initAfter(hs) {
  /* ---------- after the shot ---------- */
  function toResetAim() {
    hs.state.phase = 'aim';
    hs.state.anim = null;
    hs.state.result = null;
    hs.state.job = null;
    hs.pendingRes = null;
    hs.state.showHeat = false;
    hs.state.heat = null;
    hs.ball.visible = false;
    hs.bshadow.visible = false;
    hs.trGeo.setDrawRange(0, 0);
    hs.flLine.visible = false;
    hs.landMark.visible = false;
    hs.hideBest();
    hs.cometOff();
    hs.revealTok++;
    hs.paint();
    hs.$('result').hidden = true;
    hs.$('wait').hidden = true;
    hs.$('bReopen').hidden = true;
    hs.$('pick').hidden = false;
    hs.$('shoot').disabled = false;
    requestAnimationFrame(hs.resize);
    hs.refresh();
  }
  hs.$('bView').addEventListener('click', () => {
    hs.$('result').hidden = true;
    hs.$('bReopen').hidden = false;
  });
  hs.$('bReopen').addEventListener('click', () => {
    hs.$('result').hidden = false;
    hs.$('bReopen').hidden = true;
  });
  hs.$('bAgain').addEventListener('click', () => toResetAim());
  hs.$('bNew').addEventListener('click', () => {
    if (hs.opts.onNewHole) hs.opts.onNewHole();
  });
  hs.$('bNext').addEventListener('click', () => hs.opts.onNext());
  hs.$('bExit').addEventListener('click', () => hs.opts.onExit());
  if (hs.custom) {
    hs.$('bNext').hidden = true;
    hs.$('bAgain').hidden = false;
    hs.$('bAgain').className = 'btn pri';
    hs.$('bNew').hidden = !hs.opts.onNewHole;
  } else hs.$('bNext').textContent = hs.opts.last ? 'See the round' : 'Next hole';
  hs.toastT = 0;
  function toast(m) {
    const t = hs.$('toast');
    t.textContent = m;
    t.classList.add('on');
    clearTimeout(hs.toastT);
    hs.toastT = setTimeout(() => t.classList.remove('on'), 1800);
  }

  Object.assign(hs, { toast });
}
