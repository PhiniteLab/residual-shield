# Python package

The import package is `uavsim`, under `src/uavsim/`. This page says what each module is for. The ideas behind them are in [Concepts](concepts.md) and [Controllers](controllers.md).

| File | Responsibility |
| --- | --- |
| `cli.py` | The `uavsim` command; flies the single flight of `uavsim fly` itself and hands over to the other entry points. |
| `policy.py` | Your own controller: observation, limits, `fly_policy`, `attach_policy`. See [Gymnasium and your own controller](gymnasium.md). |
| `envs/` | The Gymnasium environment `uavsim/PathFollow-v0`. |
| `server.py` | FastAPI app, command validation, WebSocket loop. |
| `runtime.py` | `RuntimeOptions`: behaviour switches, corrected behaviour by default; `PUBLISHED_OPTIONS`: the behaviour of the published benchmark. `Runtime`: one flight. `step()` runs guidance, supervisor, TECS helper, autopilot, actuators, integration, and learning in that order. |
| `missions.py` | Profile names and envelopes, `MissionConfig`, and `MissionGuidance`, which owns the mission state and computes the nominal command. `FixedPath` and `FixedPathMission`: a route fixed in advance. |
| `disturbance.py` | `WindConfig` and the clamped wind/gust/turbulence settings. |
| `modes.py` | Controller modes and the spellings that the WebSocket and the command line accept. |
| `frames.py` | `simulation_frame` construction, one function per frame block. |
| `autopilot.py` | Fixed-gain cascaded autopilot and altitude state machine. |
| `gain_schedule.py` | Airspeed-indexed gain bank and interpolation. |
| `aircraft_config.py`, `configs/aircraft/` | Aircraft data files and their loader. |
| `parameters.py` | Physical constants, aerodynamic coefficients, trim/gain fields, sample time, actuator limits. |
| `dynamics.py` | 12-state rigid-body derivatives and RK4 integration. |
| `forces_moments.py` | Air data, gravity, aerodynamic, control, and propulsion forces/moments. |
| `wind.py` | Steady wind, body gusts, and Dryden-like turbulence generation. |
| `guidance.py` | Straight-path and orbit guidance helpers. |
| `commands.py` | Legacy command profile helpers. |
| `actuators.py` | Actuator limits, saturation, and lag behavior. |
| `q_learning.py` | Tabular Q-learning residual supervisor. |
| `sharq_hjb.py` | HJB residual supervisor. |
| `tecs.py` | TECS-style energy helper (pitch override, throttle floor, small elevator bias) and its diagnostics. |
| `experiment_runner.py` | Importable entry point of the offline runner; the code is in `benchmark/`. |
| `benchmark/scenarios.py` | `BenchmarkScenario` and the 20 reference scenarios. |
| `benchmark/episode.py` | Runtime preparation (with `PUBLISHED_OPTIONS` unless told otherwise), checkpoints, one episode. |
| `benchmark/records.py` | Result rows and the recorder that accumulates an episode's metrics. |
| `benchmark/suites.py` | Paired comparison, batch, and reference benchmark. |
| `benchmark/reporting.py` | CSV, JSONL, and README writers, method aggregates. |
| `benchmark/cli.py` | Compare/train/eval/batch/benchmark commands; `--log-level INFO` names every benchmark episode on stderr. |
| `fair_comparison/design.py` | Scenarios, arms, and seeds of the [fair comparison](../experiments/fair-comparison/PROTOCOL.md). |
| `fair_comparison/flight.py` | One run: preparation, failure rules, and measures. |
| `fair_comparison/checks.py` | Checks that must pass before the decisive run. |
| `fair_comparison/campaign.py` | The gate on those checks, and the resumable parallel runner. |
| `fair_comparison/analysis.py` | Decision rule and tables, as pure functions of the run table. |
| `fair_comparison/cli.py` | `uavsim fair-comparison` with `scenarios`, `check`, `run`, and `analyse`. |

The public functions and classes that used to live in `server.py` and `experiment_runner.py` can still be imported from there; of the constants, only the names in each module's `__all__`. Mission state is on `rt.mission`, for example `rt.mission.reference_n`.

The offline runner flies `PUBLISHED_OPTIONS`, so that the stored results reproduce; everything else flies the [defaults](controllers.md#switches). With `--sample-time`, the published options also keep the turbulence filters built for 0.01 s, as the stored coarse sweep did. An episode that diverges is stored with `finite=False`, and the run continues.
