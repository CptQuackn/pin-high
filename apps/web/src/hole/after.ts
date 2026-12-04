import { type HoleCtx, type AfterApi, $ } from './ctx';

export function initAfter(hs: HoleCtx): Omit<AfterApi, 'toastT'> {
  /* ---------- after the shot ---------- */
  function toResetAim() {
    hs.state.phase = 'aim';
    hs.state.anim = null;
    hs.state.result = null;
    hs.state.job?.cancel();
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
    $('result').hidden = true;
    $('wait').hidden = true;
    $('bReopen').hidden = true;
    $('pick').hidden = false;
    $<HTMLButtonElement>('shoot').disabled = false;
    requestAnimationFrame(hs.resize);
    hs.refresh();
  }
  $('bView').addEventListener('click', () => {
    $('result').hidden = true;
    $('bReopen').hidden = false;
  });
  $('bReopen').addEventListener('click', () => {
    $('result').hidden = false;
    $('bReopen').hidden = true;
  });
  $('bAgain').addEventListener('click', () => toResetAim());
  $('bNew').addEventListener('click', () => {
    if (hs.opts.onNewHole) hs.opts.onNewHole();
  });
  $('bNext').addEventListener('click', () => hs.opts.onNext());
  $('bExit').addEventListener('click', () => hs.opts.onExit());
  if (hs.custom) {
    $('bNext').hidden = true;
    $('bAgain').hidden = false;
    $('bAgain').className = 'btn pri';
    $('bNew').hidden = !hs.opts.onNewHole;
  } else $('bNext').textContent = hs.opts.last ? 'See the round' : 'Next hole';
  hs.toastT = 0;
  function toast(m: string) {
    const t = $('toast');
    t.textContent = m;
    t.classList.add('on');
    clearTimeout(hs.toastT);
    hs.toastT = setTimeout(() => t.classList.remove('on'), 1800);
  }

  return { toast };
}
