# Data sources and what is invented

Honest ledger, as of v118. "Sourced" means a number was taken from a public source; the sources are secondary or
averaged, not lab data for this game.

## Sourced (roughly)
- Club launch angle, landing angle, peak height (4i to PW): TrackMan PGA Tour averages (TrackMan support attachment, undated).
- Carries: Golf Monthly 2024 (TrackMan carries), ProYardages (wedge carries 110/92/74, secondary), MyGolfSpy and Shot Scope (carry by handicap).
- Tour roll after landing (standard spin): ProYardages carry vs total gives about 27 ft for 7i, 18 ft for PW, 15 ft for SW (surface unknown). LW ~3-4 yd per the same page.
- Wind: NOAA city averages 6.0 to 12.3 mph, median 9.0 (currentresults.com from NOAA NCDC Comparative Climatic Data).
  Masters 1980-2019 study (PMC10589173): round-mean wind 5.3 to 14.8 mph, +0.089 strokes per mph (rounds 1-2), +0.071 (rounds 3-4).
- Headwind +1% / tailwind -0.5% per mph: a Golf Monthly rule of thumb.
- Draw vs fade direction (draw flatter, more roll): TrackMan driver sample (fade 42.9 deg / 3,768 rpm, draw 28.8 deg / 2,643 rpm, draw ~20 yd more roll) and MyGolfSpy at 100 mph club speed (draw carry 224 / total 258, fade 222 / 249). Driver only.

## Estimated or invented (no source found)
- GW, SW, LW launch/landing/height values (marked `est:true` in `CLUBS`).
- 4i to 6i, 8i, 9i and GW standard-spin roll (interpolated or extrapolated from the sourced points).
- All high-spin rollback amounts and the low-spin multiplier.
- Crosswind drift (0.35% of distance per mph).
- Draw/fade size: curve (4.5% of distance per step), bow (0.75 of the curve, max 14 m), roll +/-12% per step, apex +/-8%, landing angle +/-6% per step.
- Cup capture rule (about 4 mph at the centre) and the friction/slope integration constants.
- Wind distribution `5+15*r^1.5`.
- Score curve shape and tier thresholds. (Playtest 2026-11-30: linear, best shot = 1000, water = 0, Keven's choice; tiers retuned by strokes lost: 0.04/0.15/0.3/0.6/1.0/1.6 on a 2.6-stroke span, design choice, not sourced. Typical player removed from the playtest.)
- `rel`/`back` per club are hand-tuned fits to the roll targets above.

## Not found
- Published roll-out by landing angle and spin, spin-rate-to-rollback relationships, iron draw/fade curve amounts, any tour-wide per-shot average wind.

## Playtest constants (branch experiments/spin-shape, 2026-11-30)
Sourced:
- Expected putts (`PUTT`): the table matches Broadie, Every Shot Counts (PGA Tour ShotLink) putting baselines
  (3 ft 1.04, 10 ft 1.61, 20 ft 1.87, 30 ft 1.98, 40 ft 2.06), as reproduced by
  https://whygolf.com/pages/strokes-gained-calculator and https://github.com/shottogolf/strokes-gained.
- Collar rough penalty `COLLAR_EV = .36` strokes: Broadie rough baseline minus putting at the same distance
  (10 yd 2.34 vs 1.98, 20 yd 2.59 vs 2.21, 30 yd 2.70 vs 2.35), rough values from
  https://www.thediygolfer.com/blog/strokes-gained-around-the-green and the two pages above.
  Caveats: no data under 10 yd; tour "rough" is longer grass than a collar.
- Over-swing spreads wider than a smooth swing: Golf Digest MythBusters (Jan 2025, 2 players x 10 drives)
  full effort landed ~2x further offline than a smooth swing carrying ~16% less.
  https://www.golfdigest.com/story/how-hard-should-you-swing-test-explains-fairway-vs-rough-tradeoff-stats-golf-digest-mythbusters
- PGA Tour proximity: 50-75 yd 16'2" (stat 076), 50-125 yd 18'10" (stat 340).

Not sourced (no data found):
- Spread factors `.25 + 3*(1-swing)` under 100% and `.25 + 10*(swing-1)` over. Only the direction (over > under)
  is supported, by one driver test. No published partial-wedge dispersion data was found
  (golflaunchlab.com: "No large dataset publishes average partial-swing distances").
- Score blend 50% decision / 50% ball (was 70/30; Keven asked for ball position to count more): a design weight, not a measurable quantity.
- `puttEV` extras (+.03 + .0025*ft, slope and danger adjustments) and the bunker formula `2.45 + .006*ft`
  (Broadie sand: 10 yd 2.47, 20 yd 2.53, so the formula runs high at longer distances).

## Draw/fade size check (2026-11-30)
- Curve 4.5% of distance per step is consistent with TrackMan's face-to-path examples
  (https://www.trackman.com/blog/face-to-path): PGA Tour 6-iron, 183 yd carry, 2 deg face-to-path = 8 yd (4.4%),
  5 deg = 20 yd (10.9%). So "Draw" ~ 2 deg and "Hard draw" ~ 4 deg face-to-path. Which face-to-path a deliberate
  draw uses is a mapping choice, not sourced.
- TrackMan spin-axis page (https://www.trackman.com/blog/spin-axis): 150 yd shot, 10 deg axis = 11 yd; 200 yd, 10 deg = 15 yd.
  3Jack rule of thumb (2009): 0.7% of carry per degree of spin axis.
- Still no iron data for how shape changes roll, landing angle, apex or wind drift. The only draw-vs-fade flight data
  found is driver (TrackMan 2016). Those shape effects stay unsourced.

## Ball-flight simulation (2026-11-30, `packages/engine/experiments/flight-sim.mjs`, output in `results/flight-sim.txt`)
Derived, not measured. Ball mass/diameter from the Rules of Golf limits, air 1.225 kg/m^3 (ISA). Lift/drag
(CD = .252 + .216 S, CL = .294 + .096 S) fitted to TrackMan PGA Tour 5i-PW averages: carry within 5 yd, height
within 3 yd, landing angle 1-4 deg low. Curve check vs TrackMan spin-axis page: 9i 12 yd vs ~11, 5i 19 vs ~15.
Wind is uniform with height (real wind is weaker near the ground, so drift is overstated).
Findings, 10 mph pure crosswind:
- Shape barely changes wind drift: 7i neutral 14.0 yd, draw 13.9, fade 14.1 (~1% per step, not the game's 15%).
- Shape changes the ball's sideways speed at landing: 7i neutral +8.4 mph, draw +4.9, hard draw +1.3,
  fade +11.8, hard fade +15.2 (into a left-to-right wind). In calm air a draw lands at -3.5 mph, a fade +3.5.
- Carry in that wind: about -1.3 yd per step curving into the wind, +1.3 yd per step riding it.
- Drift itself: ~0.83% of distance per mph vs the game's 0.35% placeholder (uniform-wind upper bound).
- In calm air shape barely changes landing angle (< 0.5 deg) with spin held fixed, so the game's +/-12% roll and
  +/-6% landing angle per step are not supported by this model.
Applied to the playtest (Keven chose "shape changes only", 2026-11-30): drift hold 15% -> 0.7% per step, carry
+/-0.077% of distance per step per mph of crosswind, sideways landing speed ratio .096 per step + .023 per mph
carried into the roll, shape roll/bite/landing-angle/apex changes removed. Drift size kept at 0.35%/mph.
- Holed out = 1000, water = 0 (playtest, Keven 2026-11-30): the outcome overrides the blend at both ends.
- Lip rule (playtest): a ball that stops within the bevel ring (1.25 x cup radius) drops. Game-feel rule, not sourced.

## Putting simulation (rules V3, 2026-12-01)
Replaces the unsourced `puttEV` slope and danger terms (Keven chose to simulate putts on the real green).
Code: `packages/engine/src/putt.ts`; fit and checks: `packages/engine/experiments/putt-sim.ts`.

Sourced:
- Hole 108 mm diameter (Rules of Golf, 4.25 in).
- Capture: a ball crossing the front of the hole drops below 1.31 m/s (Holmes 1991, as cited by Hurrion et al.
  2016, https://www.paulhurrion.com/tuition/an-investigation-into-golf-ball-speed-at-hole-entry/). Off-centre the
  limit is scaled by sqrt(1 - (d/R)^2), the chord the ball crosses (derived, not measured).
- Rolling deceleration 5.5 / stimp m/s^2 (stimpmeter: 1.83 m/s release rolls `stimp` feet); slope acceleration
  5/7 g x grade for a rolling ball. No game exaggeration (SG, FRM are not used for putts).
- Pace: aim to finish 17 in past the hole (Pelz, https://golf.com/instruction/putting/what-constitutes-good-putt-dave-pelz-timeless-tips).
- Fit target: PGA Tour ShotLink one-putt % and expected putts by distance (GolfMagic table by Marcus Potter,
  https://www.golfmagic.com/pga-tour/putting-probabilities-how-does-your-putting-stack-against-pga-tour-players).
  Leftover putts after a miss use the `PUTT` table.

Fitted (to the sources above):
- Aim error 0.028 rad and distance error 9.5% (s.d.), flat green, stimp 11. Result vs Tour one-putt %:
  5 ft 72/76, 10 ft 37/38, 20 ft 14/15, 40 ft 4/4; expected putts about 0.03 high throughout.
- Downhill skill term: distance error + 10 x downhill grade along the line. Fitted to one number: Broadie,
  8 ft uphill putts holed about 5 points more often than downhill (https://golf.com/instruction/putting/mark-broade-uphill-putts-strategy/),
  at an ASSUMED 2% grade (Broadie gives no grade). Check against Broadie's second figure (sidehill-downhill holed
  "almost 20 percent less" than uphill-sidehill on steep slopes): the model gives about 20% less at 2%.
  Physics alone makes downhill easier (the ball reaches the hole slower; Hurrion measured a 25% smaller effective
  hole uphill vs 4% downhill on a 3 deg slope), so the Tour gap is treated as a human pace-control effect.

Not sourced:
- Stimp 11 for the fit; 64 error samples per position; the putting map grid (rings x1.2 from 0.12 m, 40 sectors,
  interpolated; mean 0.011 strokes from a direct simulation, max 0.07).
- Reading: the player reads the line perfectly (no read error).
