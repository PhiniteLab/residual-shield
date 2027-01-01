# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
