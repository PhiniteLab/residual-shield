# Fair comparison

The question, design and decision rule are in [PROTOCOL.md](PROTOCOL.md), the outcome in [RESULTS.md](RESULTS.md). The code is `backend/src/uavsim/fair_comparison/`.

```bash
cd backend
export OMP_NUM_THREADS=1
uavsim-fair-comparison scenarios           # draws scenarios.json; refuses to replace a different one
uavsim-fair-comparison check --workers 10  # protocol section 8, items 1-4; writes check.json
uavsim-fair-comparison run --workers 10    # main campaign, 1680 runs; continues where it stopped
uavsim-fair-comparison run --campaign lookahead --workers 10  # protocol section 11, 720 runs
uavsim-fair-comparison analyse             # needs both complete tables; writes analysis.json and RESULTS.md
```

`run` starts only if `check.json` passed for the same git commit and the same source hash. The hash covers the package, the
aircraft files, `scenarios.json` and the Python, NumPy and SciPy versions. Commit first, then check, then run.

| File | Content |
|---|---|
| `scenarios.json` | The 24 stored scenarios; wind components point where the air moves to |
| `check.json` | Result and evidence of the check before the stored runs; its commit precedes the published history |
| `runs.csv`, `runs-lookahead.csv` | One row per run of each campaign, in the order the runs finished |
| `analysis.json`, `RESULTS.md` | Verdicts and tables |

## Known properties of the model

- The turbulence filters keep the bandwidth of the 200 m/s design speed of `Runtime.create`, not that of the flown
  25-38 m/s. Gusts therefore change faster than real ones at this speed; their strength matches the label.
- Turbulence starts from zero at the start of each run.
- Every scenario has at least 4 m/s of wind, so the TECS trigger is always met: "TECS on" means on all the time.
- The supervisors get the labelled sigma, but their wind speed input is the norm of wind plus current gust, as published.

## Choices the protocol leaves open

Each scenario takes its numbers from the generator in the order of section 4: airspeed, wind speed, direction, vertical wind,
sigma, turn, bank. The start is the trim in still air with its actuator positions, so the ground speed is 35 m/s and the first
airspeed depends on the wind. The calm-circle check reads "steady state" as the last 40 s of the circle of section 7. `course`
is compared with HJB both without and with TECS. Activity is the mean over the flown time of the squared actuator positions,
summed over the four actuators. In the no-op check the supervisor decides and learns as usual, but its command is discarded.
The maximum and final path error of a failed run are set to the 500 m cap.
