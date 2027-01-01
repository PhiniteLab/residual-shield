# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2027-01-01

The simulator becomes a project of its own. No stored number changed.

### Added
- Seven routes that are fixed on the ground: circle, figure eight, racetrack, square, survey lines, spiral, and your own
  waypoints. In the page, on the command line (`uavsim fly --profile route_figure_eight`) and over the WebSocket.
- The 3D view shows a real place, Page Municipal Airport at Lake Powell in Arizona, from open aerial photos and heights.
- New operator view: flight display, route map, comparison of the three controllers at the same flight time, route editor.
- Gymnasium environment `uavsim/PathFollow-v0` (extra `rl`), and `uavsim.policy`: fly your own controller, alone or by the
  rules of the fair comparison.
- One command, `uavsim`, with `serve`, `fly`, `benchmark` and `fair-comparison`. It replaces `uavsim-backend`,
  `uavsim-experiments` and `uavsim-fair-comparison`; `python -m uavsim.server` and `python -m uavsim.experiment_runner`
  still work.
- A [documentation site](https://phinitelab.github.io/residual-shield/) and a [demo in the browser](https://phinitelab.github.io/residual-shield/demo/) with recorded flights.
- Four examples, which CI runs. `docker compose up` for the simulator and the web page.
- Contribution guide, code of conduct, security policy and issue forms.

### Changed
- New layout: the Python package is at the root (`src/uavsim`, `tests`), the frontend in `web/`, and the stored
  benchmark in `experiments/paper-benchmark/`. The distribution is called `residual-shield`; the import name stays `uavsim`.
- The server and `npm run dev` listen on this computer only. Use `uavsim serve --host 0.0.0.0` to open the server to others.
- The aircraft files are part of the package, so an installed wheel works without the repository.
- The package loads on Windows. Only a fair-comparison campaign needs Linux, macOS or WSL.
- The aircraft of the 3D view is drawn by the project's own code; the third-party meshes are gone.

### Fixed
- The README gave the median path error with crab-angle correction as 2.8 m. The stored value is 2.746 m, so 2.7 m.
- The live view stood still for two to four seconds when the HJB supervisor first ran: its table is now computed at the
  start of the server.
- After a reset the view could stay frozen, and reloading one page stopped the simulator for all others.
- The 3D view was mirrored: a right turn looked like a left turn.
- Commands sent to the live server in quick succession could get lost.

### Removed
- Second copies of stored results, empty time series, and `uavsim.output`, which nothing used.

## [0.0.0] - 2027-01-01

First version of this repository: a 12-state fixed-wing UAV simulator with a
gain-scheduled autopilot, Q-learning and HJB residual supervisors, a live 3D
frontend, and the benchmark of arXiv:2606.01397. The entries below are relative
to the code used for the paper.

### Added
- Pre-registered comparison of the supervisors on equal terms
  (`experiments/fair-comparison/`, `uavsim.fair_comparison`). The HJB supervisor
  is not supported as better than no supervisor or tabular Q.
- `RuntimeOptions`, with the published behaviour under `PUBLISHED_OPTIONS`.
- Separate controller selector in the UI; frontend checks in CI; `uv.lock`.

### Fixed
- The rudder loop regulated drift over the ground instead of slip through the
  air, so the aircraft left its route in wind.
- The ground track, not the nose, now follows the route.
- Turbulence was about ten times weaker than its label.
- The load factor missed the load of a steady turn.
- The energy helper ran only in the two residual modes; it is off by default.
- Live stream: no more pause after a reset, real-time pacing, and a command
  without a controller keeps the current one.
- Benchmark runner: a diverged episode is recorded instead of ending the run;
  an unknown profile name is rejected.
- UI: the envelope badge was always critical, wind presets changed the
  controller, and seven mission buttons flew the same route.

### Changed
- Backend and frontend are split into modules by responsibility. The stored
  benchmark results still reproduce.
- Documentation describes the energy helper and the limits of the stored
  benchmark.
- Repository renamed to `residual-shield`; the former address redirects here.
