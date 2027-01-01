# Web interface

The page in `web/` shows the flight in 3D and controls the simulator. It is written in TypeScript with React, Three.js and Vite. [Getting started](getting-started.md#live-3d-view) shows how to run it; the [live demo](https://phinitelab.github.io/residual-shield/demo/) is the same page with recorded flights.

## Two views

| View | For |
| --- | --- |
| Operator | inspecting: controls, flight instruments, route map, telemetry, charts and the state of the connection |
| Cinematic | watching: a large 3D view with a few numbers |

## Controls

Controller and wind are chosen independently, so the same wind can be flown with each controller. Both can change in flight.

| Controller | Sends |
| --- | --- |
| Fixed autopilot (default) | `fixed_matlab_autopilot` |
| Q-learning | `online_q_learning` |
| SHARQ-HJB | `sharq_hjb` |

| Route | Sends |
| --- | --- |
| Classic circle (default) | `runway_takeoff_accel_200`, the mission of the paper |
| Circle, Figure eight, Racetrack, Square, Survey lines, Spiral | the matching [`route_` profile](routes.md) |
| Draw your own | `route_custom` with the points you set on the map |
| Fight mode | `fight_mode`; the extra rolls are drawn for show and are not part of the simulation |

The wind presets are Calm, Headwind, Tailwind, Crosswind, Turbulence and Gust.

Keys: space starts and stops, `R` resets, `V` changes the view, `1` `2` `3` choose the controller, `?` lists them all.

The page offers the three built-in controllers only. A controller of your own flies in [Python](gymnasium.md#your-own-controller).

## The land

The flight takes off from a real place: Page Municipal Airport in Arizona, beside Lake Powell. Aerial photos and heights come from the US Geological Survey (NAIP and 3DEP, public domain). The land is turned by about 10 degrees, so that the real runway points to the simulator's north, and the ground around the runway, which really falls by 20 m, is made level. It is scenery only: the simulator itself knows a flat ground.

`uv run scripts/build_world.py web/public/world --cache /tmp/world-cache` downloads the data again and writes the files. The flight starts once the land is on the screen.

## Connection to the simulator

The page connects to `ws://localhost:8000/ws/uav-digital-twin`. To use another address, set `VITE_BACKEND_WS_URL` before `npm run dev` or `npm run build`.

With `npm run dev`, the buttons **Start** and **Stop** run the simulator as a child process. The development server answers `GET /api/backend/status` and `POST /api/backend/start` and `/stop` for them. If a simulator already runs on port 8000, the page uses that one.

## The demo

`VITE_DEMO=true npm run build` makes the static demo. It needs no simulator: it replays flights recorded with the real one and says so. It opens with the figure eight in a crosswind; five routes, the three controllers and the wind can be chosen. The paths of the other two controllers stay visible as thin traces. `scripts/record_demo_flights.py` records the flights again.

## Source

Paths are relative to `web/src/`.

| Folder | Content |
| --- | --- |
| `simulation/backend/` | WebSocket connection, commands, and the mapping from frames to telemetry |
| `simulation/contracts/` | TypeScript types of commands, frames and telemetry |
| `state/simulationStore.ts` | The state shared by all components |
| `components/scene/` | 3D view: aircraft, landscape, traces, camera |
| `components/operator/`, `components/cinematic/` | The two views |
| `components/routes/` | Route list and route editor |
| `components/hud/` | Route map and number displays |
| `demo/` | The static demo |

## Rules for changes

- The simulator decides where the aircraft is. The page may smooth the ten samples per second for the eye, but nothing flows back.
- Keep memory bounded: telemetry history has a limit, charts are thinned out, geometry is reused and disposed.
- A new field in the frame needs the type in `simulation/contracts/`, the mapping in `simulation/backend/` and the page [WebSocket API](api-websocket.md).
