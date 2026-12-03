# Pin High

Daily golf decision game. One shot per hole on a fictional par-3 island green; the player is scored on the
decision (club, spin, shape, aim) against the best possible shot and a simulated typical player.

Read first: `docs/BRIEF.md` (target product, architecture, build order), `docs/DESIGN.md` (shot model and
scoring), `docs/SOURCES.md` (which numbers are sourced vs invented).

## Layout

- `packages/engine/` TypeScript engine (`@pin-high/engine`): seeded hole generator, shot physics, best-shot
  search, scoring. Shared by the client and, later, the server.
- `legacy/` the v118 prototype, frozen. It is the reference the engine is tested against. Don't edit it,
  except to keep it building.
- `apps/web/` Vite + TS client (`@pin-high/web`): menu (layout A), Today's 9, Casual 9, Practice, Settings,
  round summary. Plays engine rules `V3`. `src/hole/` is the 3D hole screen ported from the prototype: `hole.ts`
  builds a shared context (`ctx.ts`) and each module (scene, surface, camera, aim, controls, shot, loop, flow, after)
  adds its part. Any change there that should not alter gameplay must keep `apps/web/test/parity.cjs` identical to
  `parity-baseline.json`. Settings can also change from the in-hole menu. Saves to localStorage under
  `pinhigh:v2:`.
- Planned: `apps/api` (phase 4).

## Commands

```bash
pnpm install
pnpm test            # engine: golden v118 (~5 s), v2 (~50 s), v3 (~25 s) + physics calibration (~40 s)
pnpm --filter @pin-high/engine test:fast   # golden parity only
pnpm typecheck && pnpm lint && pnpm format:check
pnpm legacy:build    # rebuild the prototype into legacy/dist
pnpm --filter @pin-high/web dev     # client at http://localhost:5173
pnpm --filter @pin-high/web build   # static build in apps/web/dist
```

## Engine rules (enforced by ESLint in packages/engine/src)

- Pure functions. No DOM, no `Date`, no `Math.random`, no I/O, no module-level mutable state.
  Every function takes the `Hole` explicitly.
- Seeded randomness only (`mulberry32(hashStr(...))`). RNG call order is part of the output: adding,
  removing or reordering an `r()` call changes every hole.
- Rule sets (`src/rules.ts`): `V118` must stay bit-identical to the prototype (`test/golden.test.ts`), `V2` to the
  playtest (`test/golden-v2.test.ts`, captured with `node experiments/playtest/build.cjs` then
  `node scripts/capture-golden.cjs v2`). `V3` = V2 + putts simulated on the green (`src/putt.ts`, snapshot
  `test/golden-v3.test.ts`, fit in `experiments/putt-sim.ts`). Every function takes `rules` last and defaults to `V118`.
- Results must be bit-identical to their golden file. Do not reformat arithmetic in ways that
  change evaluation order (e.g. `a*b/c` vs `a*(b/c)`); that changes float results.
- Intentional physics or generator changes: bump `ENGINE_VERSION`, update the thresholds in
  `test/physics.test.ts` if needed, and add a new golden file. Never regenerate `v118.json` to make a test pass.

## Decisions owned by Keven

Open questions in `docs/BRIEF.md` (daily reset time, invite codes vs accounts, backend
stack, rewarded ads, final name) are Keven's to decide, not the agent's.
