# Stellar Launch · 星辰发射台

Fly a three-stage rocket from a coastal launch pad into Earth orbit. Steer through a gravity turn, separate the stages, and raise periapsis. Once in orbit, catch a transfer window and make a soft landing on the Moon.

A playable desktop browser game built with TypeScript, Three.js and Vite. The current interface is in Simplified Chinese. The controls and contribution guide below are in English.

![The three-stage vehicle at sunrise above the coastal launch complex](screenshots/2026-12-22/refined/1440-gate.jpg)

| Third-stage ignition | Earth orbit | Lunar touchdown |
| --- | --- | --- |
| ![Rocket view during injection](screenshots/2026-12-22/refined/1440-stage3.jpg) | ![Full orbit with apsis markers](screenshots/2026-12-22/refined/1440-orbit.jpg) | ![Vehicle resting on the lunar surface](screenshots/2026-12-22/refined/1440-realtime.jpg) |

## Where help is needed

**Flight accuracy and control come first.** Pick an [open issue](https://github.com/Yhx888/star-launch-web/issues), comment with the scenario you want to cover, and check for work already in progress. Each issue lists the relevant code and acceptance criteria. A useful first contribution is a [frame-time report from your machine](https://github.com/Yhx888/star-launch-web/issues/4).

| Priority | Task | Evidence to share |
| --- | --- | --- |
| P0 | [#1 · Grazing lunar encounters](https://github.com/Yhx888/star-launch-web/issues/1) | A reproducible hit/miss pair and errors against 120 Hz flight |
| P0 | [#2 · Trajectory continuity in both cameras](https://github.com/Yhx888/star-launch-web/issues/2) | Input sequence, frame-by-frame measurements and matching camera views |
| P1 | [#3 · Manual orbit guidance](https://github.com/Yhx888/star-launch-web/issues/3) | A first-time pilot can tell when to coast, burn and cut thrust |
| P1 | [#4 · Frame pacing on more devices](https://github.com/Yhx888/star-launch-web/issues/4) | A complete flight report with hardware details and raw timing peaks |
| P1 | [#5 · Repeatable browser flight audit](https://github.com/Yhx888/star-launch-web/issues/5) | A procedure another contributor can run from a clean checkout |
| P2 | [#6 · Visual continuity](https://github.com/Yhx888/star-launch-web/issues/6) | Matched before/after frames and a motion check for one transition |

## Run locally

Use a desktop browser with WebGL 2 and a keyboard. The published build was checked with Node.js 24 and npm 11.

```sh
git clone https://github.com/Yhx888/star-launch-web.git
cd star-launch-web
npm ci
npm run verify
npm run dev
```

Open the URL printed by Vite, normally [127.0.0.1:5173](http://127.0.0.1:5173/). Choose **进入发射台** (enter launch pad), then **返回驾驶** (return to flight) in the flight guide.

**First flight** — Press **A** on the pad to see the entire assisted mission in under five minutes. Switch to the map with **M** during the transfer window. Switch back for descent. After touchdown, press **R** to return to the stable orbit checkpoint.

**Manual flight** — Press **Space** for full thrust. Begin pitching right above 2 km. At roughly 35 km and 105 km, press Space once to separate and again to light the next stage. Aim for a periapsis of at least 100 km and eccentricity below 0.12. Reduce throttle to zero once stable.

| Input | Action |
| --- | --- |
| ↑ / ↓ | Increase / decrease throttle |
| ← / → | Rotate counterclockwise / clockwise |
| Space | Ignite the current stage or separate a lit stage |
| A | Toggle autopilot. Any arrow key immediately returns control to the pilot |
| M | Switch between rocket view and map |
| + 推力预估 | Click while thrusting to compare the coast path with a short continued burn |
| Esc / R | Pause or resume / restore the last safe checkpoint |
| T | Cycle 1×, 2×, 4×, 16× and 64× in manual free flight |

## What we want the game to feel like

- **Predictable flight.** Take inspiration from the readable orbital planning in *Spaceflight Simulator*. A pilot should see how a small input changes the projected path and be able to fly it. Use SI units, a fixed 1/120 s step and one shared flight state. The 3× launch pace changes the number of steps.
- **Honest trajectories.** In unpowered vacuum flight around one body, the path is a conic relative to that body. At a moving lunar boundary, preserve Earth-frame position and velocity. Thrust, atmospheric drag and changes of reference body can produce a more complex path. Keep every true contact point and never force a transfer into a closed ellipse.
- **Two consistent cameras.** Keep the rocket centered at 112 CSS pixels from nose to nozzle in every stage. Local view may crop a long arc. The map fits the full forecast. Both use the same prediction. Enabling the burn estimate must leave the primary line unchanged.
- **Clear guidance.** A new player should be able to launch, stage and reach orbit using the in-game prompts alone. Manual control is the default. Show the next action and update it as soon as the player takes over.
- **Original art in motion.** Use *Monument Valley* as a reference for composition, depth and restraint. Aim for a frame worth keeping during a turn, a pause or a landing. Protect the silhouette, telemetry and path contrast. Use original environments, models and artwork.

The first release focuses on one fixed three-stage vehicle with unlimited propellant, Earth and one moving Moon. The lunar orbital radius is compressed to 20,000 km for play. Vehicle assembly, extra planets, multiplayer, audio, native clients and touch controls are outside this release.

## Working on the code

| Area | Start here |
| --- | --- |
| Forces, integration, surface contact and orbital prediction | [Simulation](src/simulation/) · [Boundary tests](tests/patched-flight.test.ts) |
| Controls, guidance, mission state, recording and replay | [Game](src/game/) · [Mission matrix](tests/mission-matrix.test.ts) |
| Projection, cameras, surfaces and reusable line buffers | [Rendering](src/render/) · [Camera and trajectory tests](tests/flight-view.test.ts) |
| Browser lifecycle, frame timing, instruments and prompts | [Platform](src/platform/) · [UI](src/ui/) · [Host tests](tests/browser-host.test.ts) |

Keep the simulation and game modules independent of Three.js, the DOM and browser storage. The shipping game uses patched two-body gravity. Preserve the older perturbed model for compatible replays. The lunar switch occurs 6,000 km from the Moon's **center**.

### Before opening a pull request

1. Work on a feature branch from the default branch. For behavior changes, reproduce the problem with a failing test first. Fix the underlying layer and keep the regression test.
2. Run `npm run verify` for tests, type checks, production build and static asset validation. Run `npm run benchmark` for the five frame schedules, trajectory stress cases and randomized replay. The headless benchmark measures simulated progression. Measure actual FPS in a browser.
3. For visual, input or flow changes, run `npm run preview` after verification. Check **1024×768**, **1280×720** and **1440×900**. Test manual turns, staging, takeover, pause, recovery, orbit, the full assisted landing and restart. At 3, 16 and 35 km, compare both cameras with the burn estimate on and off.
4. Check every frame for missing segments, stale predictions, camera drift and unexpected recovery. Keep visible vertex error below 0.01 CSS pixels. Include key screenshots and a clean browser console. For timing changes, include the entire real-time run and its worst interval.
5. Link the issue in a draft PR. Describe the player-visible change, why it matters, verification results, risks and rollback. Keep in-game text, code comments, test names and commit subjects in Chinese. Do not commit browser data, local configuration or unrelated captures.

### Baseline and references

At [945ddae](https://github.com/Yhx888/star-launch-web/commit/945ddaecf981a737d9f411234c7a8f9c93256eb7), 284 tests passed. The three viewport runs checked 67,776 fixed-input frames. A separate 1440×900 real-time flight landed in 291.79 s at 59.94 FPS with a 17.5 ms maximum interval. An earlier 304.3 ms stall remains unexplained. These figures describe one test environment.

The detailed project documents are in Chinese. [AGENTS.md](AGENTS.md) defines the product rules and acceptance criteria. [HANDOFF.md](HANDOFF.md) records measurements and reproduction steps. [VISUAL_PLAN.md](VISUAL_PLAN.md) compares successive builds. The maintainer's machine-specific tooling paths are not needed to run the game.
