import { HOLES, msToReset, nextHole, peekCasual, peekToday, stats, today } from '../rounds';
import { esc, fmtCountdown, icons, onClick, screen } from '../ui';

export interface MenuActions {
  today(): void;
  todaySummary(): void;
  casual(): void;
  practice(): void;
  settings(): void;
  /** Re-render (the day rolled over while the menu was open). */
  refresh(): void;
}

/** Main menu, layout A "Today first" (picked by Keven, 2026-11-30). */
export function renderMenu(root: HTMLElement, go: MenuActions): () => void {
  const date = today();
  const r = peekToday(date);
  const done = r ? r.holes.filter((h) => h.result).length : 0;
  const finished = !!r && nextHole(r) < 0;
  const st = stats();
  const casual = peekCasual();
  const casualLeft = casual && !casual.finishedAt ? casual.holes.filter((h) => h.result).length : 0;
  const total = r ? r.holes.reduce((a, h) => a + (h.result?.total ?? 0), 0) : 0;
  const label = new Date().toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const bars = Array.from({ length: HOLES }, (_, i) => {
    const res = r?.holes[i]?.result;
    const c = !res ? '' : res.total >= 770 ? ' good' : res.total >= 385 ? ' mid' : ' bad';
    return `<span class="m-bar${c}"></span>`;
  }).join('');
  const cta = finished ? 'See today’s round' : done ? `Continue, hole ${done + 1} of ${HOLES}` : 'Play today’s round';
  const sub = finished
    ? `Done: ${total.toLocaleString('en-US')} points`
    : done
      ? `${done} of ${HOLES} played`
      : 'Same holes for everyone. One shot each.';

  screen(
    root,
    `<div class="menu-a">
  <header class="m-top">
    <div class="m-brand"><span class="m-mark">PIN HIGH</span><span class="m-date">${esc(label)}</span></div>
    <button class="m-icon" id="mSettings" aria-label="Settings">${icons.gear}</button>
  </header>
  <section class="m-hero">
    <div class="m-hero-top"><span class="m-kicker">TODAY'S ROUND</span>${
      st.streak ? `<span class="m-streak">${st.streak}-day streak</span>` : ''
    }</div>
    <div class="m-title"><span class="m-big">9 holes</span><span class="m-sub">${esc(sub)}</span></div>
    <div class="m-bars" aria-label="${done} of ${HOLES} holes played">${bars}</div>
    <button class="m-cta" id="mToday">${esc(cta)}</button>
    <span class="m-reset" id="mReset">New holes in ${fmtCountdown(msToReset())}</span>
  </section>
  <div class="m-modes">
    <button class="m-mode" id="mCasual">${icons.loop}<span class="m-mode-t">Casual 9</span><span class="m-mode-s">${
      casualLeft ? `Hole ${casualLeft + 1} of ${HOLES} waiting.` : 'Random holes. Replay as often as you like.'
    }</span></button>
    <button class="m-mode" id="mPractice">${icons.target}<span class="m-mode-t">Practice</span><span class="m-mode-s">One hole at a time. See the best shot.</span></button>
  </div>
  <div class="m-stats">
    <div><b>${st.streak}</b><span>STREAK</span></div>
    <div><b>${st.avgPerHole ?? '-'}</b><span>AVG / HOLE</span></div>
    <div><b>${st.holeOuts}</b><span>HOLE-OUTS</span></div>
  </div>
  <div class="m-later"><span>Leaderboard</span><span class="m-soon">COMING LATER</span></div>
</div>`,
  );
  onClick(root, '#mSettings', () => go.settings());
  onClick(root, '#mToday', () => (finished ? go.todaySummary() : go.today()));
  onClick(root, '#mCasual', () => go.casual());
  onClick(root, '#mPractice', () => go.practice());
  const t = setInterval(() => {
    const el = root.querySelector('#mReset');
    if (today() !== date) go.refresh();
    else if (el) el.textContent = `New holes in ${fmtCountdown(msToReset())}`;
  }, 30000);
  return () => clearInterval(t);
}
