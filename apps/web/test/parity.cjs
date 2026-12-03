// Hole-screen parity check: plays the same 3 holes of Today's 9 (fixed date 2026-12-01) and one practice hole with
// fixed club/spin/shape/aim taps and a seeded Math.random (reseeded at each Shoot), then dumps every readout.
// Used to prove a refactor of src/hole changed nothing a player can see or score.
//
//   pnpm --filter @pin-high/web build && pnpm --filter @pin-high/web preview --port 4173 &
//   node apps/web/test/parity.cjs /tmp/now.json && diff apps/web/test/parity-baseline.json /tmp/now.json
//
// Needs Playwright with Chromium (not a dependency of the repo).
const { chromium } = require('playwright');
const out = process.argv[2];
const ids = ['holeSub','modeChip','dPin','sCarry','sSlope','sStimp','windT','bClubN','bClubY','bSpinV','bShapeV','hint','rSub','rNext','rWind','rTotal','rTier','rOut','rUsed','rBrk','rHaz','rBest','rScore'];
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const errs = [];
  p.on('pageerror', (e) => errs.push('pageerror ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error') errs.push('console ' + m.text()); });
  await p.clock.install({ time: new Date('2026-12-01T12:00:00') });
  await p.addInitScript(() => {
    let a = 777;
    window.__reseed = (v) => { a = v; };
    window.__next = 1;
    document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('#shoot')) a = window.__next; }, true);
    Math.random = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  });
  const res = [];
  const grab = async (tag) => {
    const o = { tag };
    for (const id of ids) o[id] = await p.evaluate((id) => { const e = document.getElementById(id); return e ? (e.hidden ? '[hidden]' : '') + e.textContent.replace(/\s+/g, ' ').trim() : null; }, id);
    res.push(o);
  };
  let shotN = 0;
  const shoot = async () => {
    await p.evaluate((v) => (window.__next = v), 1000 + shotN++);
    await p.click('#shoot');
    await p.waitForSelector('#result:not([hidden])', { timeout: 180000 });
    await p.clock.runFor(8000);
    await p.waitForTimeout(500);
  };
  await p.goto('http://localhost:4173/');
  await p.waitForSelector('#mToday');
  await p.click('#mToday');
  const pickClub = async () => {
    const n = await p.evaluate(() => document.querySelectorAll('#clubs button').length);
    let best = 0, bd = 1e9;
    for (let i = 0; i < n; i++) {
      await p.evaluate((i) => document.querySelectorAll('#clubs button')[i].click(), i);
      const c = parseFloat(await p.textContent('#bClubY')), d = parseFloat(await p.textContent('#dPin'));
      if (Math.abs(c - d) < bd) { bd = Math.abs(c - d); best = i; }
    }
    await p.evaluate((i) => document.querySelectorAll('#clubs button')[i].click(), best);
  };
  const holes = [
    { tag: 'h1', spin: null, shape: null, tap: null },
    { tag: 'h2', spin: 0, shape: 2, tap: null },
    { tag: 'h3', spin: null, shape: null, tap: [0.5, 0.42] },
  ];
  for (const h of holes) {
    await p.waitForSelector('#shoot:not([disabled])', { timeout: 30000 });
    await p.clock.runFor(3000);
    await grab(h.tag + '-start');
    if (h.tag === 'h1') await p.screenshot({ path: out.replace('.json', '-h1.png') });
    await pickClub();
    if (h.spin != null) await p.evaluate((i) => document.querySelectorAll('#segSpin button')[i].click(), h.spin);
    if (h.shape != null) await p.evaluate((i) => document.querySelectorAll('#segShape button')[i].click(), h.shape);
    if (h.tap) { const box = await p.locator('#gl').boundingBox(); await p.mouse.click(box.x + box.width * h.tap[0], box.y + box.height * h.tap[1]); await p.clock.runFor(1000); }
    await grab(h.tag + '-set');
    await shoot();
    await grab(h.tag + '-result');
    if (h.tag === 'h1') await p.screenshot({ path: out.replace('.json', '-h1-result.png') });
    await p.click('#bNext');
  }
  await p.evaluate(() => { window.__reseed(42); location.hash = 'practice'; });
  await p.waitForSelector('#shoot:not([disabled])', { timeout: 30000 });
  await p.clock.runFor(3000);
  await grab('practice-start');
  await pickClub();
  await shoot();
  await grab('practice-result');
  await p.screenshot({ path: out.replace('.json', '-practice.png') });
  require('fs').writeFileSync(out, JSON.stringify({ res, errs }, null, 1));
  console.log('wrote', out, 'errors', errs.length);
  await b.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
