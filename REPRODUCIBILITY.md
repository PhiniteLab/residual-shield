# Reproducibility Guide

This document defines the files and commands needed to inspect the simulation code and reproduce the stored experiment result surfaces.

## Source-of-truth contract

Raw benchmark outputs live under:

```text
experiments/paper-benchmark/raw/full-duration/
experiments/paper-benchmark/raw/coarse-20x50/
```

The table and figure scripts read these files directly. After changing raw benchmark outputs, refresh tables, figures, and hashes:

```bash
python scripts/export_tables.py
python scripts/write_figures.py
python scripts/write_readme_figures.py   # the chart of the README, from experiments/fair-comparison/runs.csv
make manifest
make verify-manifest
```

With pandas 2.3.3 and matplotlib 3.10.8 both scripts rebuild the stored tables and figures byte for byte. Other versions change the last digit
of some table values (relative difference below 1e-12) and the layout of the figures.

The manifest lists every tracked file, so refresh it with each change. The stored numbers under `experiments/paper-benchmark/` are unchanged since the first release.

## Environment

Tested local versions during preparation:

```text
Python: 3.12.3
Node:   22.x
```

The backend declares Python `>=3.10`; numeric results can vary slightly across NumPy/SciPy/Python versions.

## Backend quality gate

```bash
python -m venv .venv
. .venv/bin/activate
python -m pip install -e '.[dev,experiments]'
python -m py_compile $(find src tests -name '*.py' -print)
ruff check .
pyright
python -m pytest -q
```

## Frontend quality gate

```bash
cd web
npm install
npm run lint
npm run build
npm run smoke:browser
```

`npm run smoke:browser` starts Vite through Playwright and uses a dummy backend URL for browser smoke testing.

## Fast smoke benchmark

Use a temporary output directory for a quick environment sanity check:

```bash
. .venv/bin/activate
uavsim benchmark run \
  --output-dir /tmp/uavsim-benchmark-smoke \
  --max-scenarios 1 \
  --duration 2 \
  --step-log-stride 10
```

This checks the benchmark pipeline but does not replace the stored full result sets.

## Full result refresh

```bash
. .venv/bin/activate
uavsim benchmark run \
  --output-dir experiments/paper-benchmark/raw/full-duration \
  --step-log-stride 10

uavsim benchmark run \
  --output-dir experiments/paper-benchmark/raw/coarse-20x50 \
  --seed-count 50 \
  --duration 8 \
  --step-log-stride 0 \
  --substeps 1 \
  --sample-time 0.02
```

Then refresh the tables and figures:

```bash
python scripts/export_tables.py
python scripts/write_figures.py
```

## Metric dictionary

| Metric / CSV column | Implementation source | Interpretation boundary |
| --- | --- | --- |
| `rms_reference_error_m` | `benchmark/records.py` | Horizontal reference/path RMS; not a component ablation. |
| `rms_altitude_error_m` | `benchmark/records.py` | RMS of commanded altitude error. |
| `rms_airspeed_error_mps` | `benchmark/records.py` | RMS of runtime airspeed command error. |
| `control_energy_integral` | `benchmark/records.py` | Runtime actuator-command activity index; not physical energy. |
| `safety_time_fraction` | `benchmark/records.py` | Empirical threshold fraction; not a formal safety certificate. |
| `max_abs_load_factor_nz` | `runtime.py`, `benchmark/records.py` | Maximum absolute logged load-factor proxy. |
| `residual_active_fraction` | residual supervisors | Fraction of samples with nonzero residual activity. |
| `shield_active_fraction`, `mean_hjb_*`, `mean_candidate_count` | `sharq_hjb.py` | Diagnostics; not proof of HJB optimality or safety. |

## Scenario contract

The full-duration benchmark uses 20 matched scenario definitions for all three controller modes. Scenario fields include profile, seed, duration, target altitude, circle diameter/airspeed/direction, straight length, lookahead, steady wind N/E/D, body gust u/v/w, and turbulence standard deviation. See:

- `src/uavsim/benchmark/scenarios.py` (`REFERENCE_BENCHMARK_SCENARIOS`)
- `experiments/paper-benchmark/raw/full-duration/scenario_catalog.json`

## Claim boundaries to preserve

- The HJB residual supervisor is HJB/Bellman-inspired and finite-action; it does not solve a continuous HJB PDE.
- The CLF/CBF-style filter is a finite-candidate risk filter; it is not a formal CBF-QP certificate.
- The simulation runtime is software-in-the-loop only; no flight, wind-tunnel, HIL, or certification evidence is included.
- The 3D frontend is a visualization/demo layer, not aerodynamic evidence.
