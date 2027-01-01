# Development

How to propose a change is in [CONTRIBUTING.md](../CONTRIBUTING.md). This page shows how to work on the code.

## Set up

```bash
git clone https://github.com/PhiniteLab/residual-shield
cd residual-shield
python -m venv .venv
. .venv/bin/activate
python -m pip install -e '.[dev,experiments,docs]'
```

`uv sync --extra dev` does the same with the exact versions of `uv.lock`. For the web page: `cd web && npm ci`.

## Check

| Part | Command | In CI |
| --- | --- | --- |
| Python style | `ruff check .` | each push |
| Python types | `pyright` | each push |
| Python tests | `python -m pytest -q` | each push on Linux; Python 3.10 to 3.13 on Linux, macOS and Windows after a merge and weekly |
| Examples | `python examples/fly_a_route.py`, and so on | each push |
| Web types and build | `npm run lint && npm run build` in `web/` | each push |
| Web in a browser | `npx playwright install chromium`, then `npm run smoke:browser` in `web/` | after a merge and weekly |
| Documentation | `mkdocs build --strict` | each push |

`make lint type test` runs the Python checks and the web types together.

## Which files belong to a change

| Change | Files |
| --- | --- |
| Aircraft, forces | `dynamics.py`, `forces_moments.py`, `configs/aircraft/`, `tests/test_uavsim_core.py` |
| Autopilot | `autopilot.py`, `gain_schedule.py`, `runtime.py`, `tests/test_uavsim_core.py` |
| Routes | `missions.py`, `guidance.py`, `tests/test_uavsim_server.py` |
| Built-in supervisors | `q_learning.py`, `sharq_hjb.py`, `tests/test_uavsim_core.py`, [Controllers](controllers.md) |
| Your controller, Gymnasium | `policy.py`, `envs/`, `tests/test_policy_and_env.py`, [Gymnasium](gymnasium.md) |
| WebSocket frame | `frames.py`, `web/src/simulation/contracts/`, `web/src/simulation/backend/frameMapper.ts`, `tests/test_uavsim_server.py`, [WebSocket API](api-websocket.md) |
| Fair comparison | `fair_comparison/`, `tests/test_fair_comparison.py`, the protocol first |
| README figures | `scripts/write_readme_figures.py` |

## What must stay true

- The autopilot flies in every mode. A supervisor changes only airspeed, altitude and heading commands.
- "No change" is always an allowed action, and the command stays within its limits.
- All controllers get the same equipment outside `PUBLISHED_OPTIONS`.
- The stored results reproduce with `PUBLISHED_OPTIONS`. New behaviour gets a switch in `RuntimeOptions`.
- The frame shows why a supervisor acted.

## Look into a flight

This prints the speed, altitude and throttle of a `fight_mode` flight every five seconds. Use it when the aircraft loses speed or the reference runs away.

```python
from uavsim.runtime import Runtime

rt = Runtime.create("fight_mode")
for step in range(1, 6001):
    info = rt.step()
    if step % 500 == 0:
        airspeed, altitude, _ = info["commands"]
        print(f"{rt.t:5.1f} s  airspeed {info['Va']:5.1f} of {airspeed:5.1f} m/s  "
              f"altitude {-rt.x[2]:5.1f} of {altitude:5.1f} m  throttle {info['delta'][3]:4.2f}")
```

## Release

1. Set the version in `pyproject.toml`, `uv.lock`, `web/package.json`, `web/package-lock.json`, `CITATION.cff` and `src/uavsim/server.py`.
2. Add a section to `CHANGELOG.md` and run `make manifest`.
3. Push a tag such as `v0.1.0`. The release workflow builds the wheel and the source archive and attaches them to the release.
