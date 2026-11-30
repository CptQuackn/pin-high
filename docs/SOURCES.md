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
- Score curve shape and tier thresholds.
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
