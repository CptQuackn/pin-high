import { CLUBS, SHAPE, SPIN } from '@pin-high/engine';
import { HOLES, holeFacts, type Round } from '../rounds';
import { esc, icons, onClick, screen } from '../ui';

export interface SummaryActions {
  menu(): void;
  /** Casual only: start a fresh round. */
  again?: () => void;
}

const holeOutText = (n: number) => (n === 1 ? '1 hole-out' : `${n} hole-outs`);

const square = (total: number, s: string) => (s === 'holed' ? '⛳' : total >= 770 ? '🟩' : total >= 385 ? '🟨' : '🟥');

/**
 * End of a 9-hole round. Round score = the sum of the nine hole scores (out of 9,000) with the average beside
 * it. The round score format is one of Keven's open decisions (docs/BRIEF.md); this is a placeholder.
 */
export function renderSummary(root: HTMLElement, r: Round, go: SummaryActions): void {
  const res = r.holes.map((h) => h.result);
  const played = res.filter((x) => x).length;
  const total = res.reduce((a, x) => a + (x?.total ?? 0), 0);
  const avg = played ? Math.round(total / played) : 0;
  const title = r.mode === 'today' ? 'Today’s 9' : 'Casual 9';
  const day = new Date(r.date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const rows = r.holes
    .map((h, i) => {
      const x = h.result;
      const f = holeFacts(h.key);
      return `<li class="r-row"><span class="r-n">${i + 1}</span><span class="r-h"><b>${esc(f.type)}</b><small>${f.yd} yd · ${f.mph} mph${
        x
          ? ` · ${esc(CLUBS[x.sel.club]!.n)}, ${esc(SPIN[x.sel.spin]!.n.toLowerCase())}, ${esc(SHAPE[x.sel.shape]!.n.toLowerCase())}`
          : ''
      }</small></span><span class="r-o">${x ? esc(x.out) : '-'}</span><span class="r-s">${x ? x.total : '-'}</span></li>`;
    })
    .join('');
  const share =
    `Pin High · ${title} · ${day}\n` +
    res.map((x) => (x ? square(x.total, x.s) : '⬜')).join('') +
    `\n${total.toLocaleString('en-US')} / ${(HOLES * 1000).toLocaleString('en-US')} · avg ${avg}`;

  screen(
    root,
    `<div class="page">
  <header class="p-top"><button class="m-icon" id="rBack" aria-label="Back to menu">${icons.back}</button><h1>${esc(title)}</h1><span class="p-date">${esc(day)}</span></header>
  <section class="r-total">
    <span class="m-kicker">ROUND</span>
    <span class="r-big">${total.toLocaleString('en-US')}<small> / ${(HOLES * 1000).toLocaleString('en-US')}</small></span>
    <span class="r-avg">Average ${avg} a hole · ${holeOutText(res.filter((x) => x?.s === 'holed').length)}</span>
    <span class="r-squares" aria-hidden="true">${res.map((x) => (x ? square(x.total, x.s) : '⬜')).join('')}</span>
  </section>
  <ol class="r-list">${rows}</ol>
  <div class="r-acts">
    <button class="m-cta" id="rShare">Copy result</button>
    ${go.again ? '<button class="r-btn" id="rAgain">New Casual 9</button>' : ''}
    <button class="r-btn" id="rMenu">Menu</button>
  </div>
  <p class="s-note">Round score is the sum of the nine holes for now; the final format is still open.</p>
  <textarea class="r-share" id="rShareBox" rows="3" readonly hidden aria-label="Result text"></textarea>
</div>`,
  );
  onClick(root, '#rBack', go.menu);
  onClick(root, '#rMenu', go.menu);
  if (go.again) onClick(root, '#rAgain', go.again);
  onClick(root, '#rShare', async (b) => {
    try {
      await navigator.clipboard.writeText(share);
      b.textContent = 'Copied';
    } catch {
      const t = root.querySelector<HTMLTextAreaElement>('#rShareBox')!;
      t.value = share;
      t.hidden = false;
      t.select();
    }
  });
}
