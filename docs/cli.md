# Command line

One command, `uavsim`, with four subcommands. `uavsim <subcommand> --help` lists every option.

| Command | Does |
| --- | --- |
| `uavsim fly` | flies once and prints a summary |
| `uavsim serve` | runs the simulator for the web page and other clients |
| `uavsim benchmark` | compares, trains and tests the built-in supervisors; repeats the benchmark of the paper |
| `uavsim fair-comparison` | repeats the comparison on equal terms |

## fly

```bash
uavsim fly --controller sharq_hjb --wind-e 8 --turbulence 1 --csv flight.csv
```

| Option | Default | Meaning |
| --- | --- | --- |
| `--controller` | `fixed_matlab_autopilot` | or `online_q_learning`, `sharq_hjb` |
| `--profile` | `loiter_orbit` | [route](concepts.md#routes) |
| `--wind-n`, `--wind-e` | 0 | wind towards north and east, -10 to 10 m/s |
| `--turbulence` | 0 | strength of the gusts, 0 to 2 m/s |
| `--duration` | 60 | simulated seconds |
| `--csv` | none | file for the values of every step |

The same command always flies the same flight. The exit code is 1 if the simulation diverged.

## serve

```bash
uavsim serve --port 8000
```

It listens on this computer only. The server has no login, so open it to others (`--host 0.0.0.0`) in a trusted network only. Check that it runs:

```bash
curl http://127.0.0.1:8000/health
```

## benchmark

Fly all three controllers on one route:

```bash
uavsim benchmark compare --all-methods --profile loiter_orbit --duration 60 --summary-csv runs/compare.csv
```

Train a supervisor, keep its table, and test it without exploration:

```bash
uavsim benchmark train --duration 60 --checkpoint-out runs/policy.json --summary-csv runs/train.csv
uavsim benchmark eval --duration 60 --checkpoint-in runs/policy.json --summary-csv runs/eval.csv
```

Many routes and seeds at once:

```bash
uavsim benchmark batch --profiles loiter_orbit,fight_mode --seeds 1,2,3 --duration 60 --summary-csv runs/batch.csv
```

These commands fly the published behaviour (`PUBLISHED_OPTIONS`), not the corrected default. `uavsim benchmark run` repeats the benchmark of the paper, see [Reproducing the paper](reproducing.md).

## fair-comparison

```bash
uavsim fair-comparison analyse
```

This computes the verdicts from the stored runs again. Flying the 2,400 runs again takes `scenarios`, `check`, `run` and `analyse`, in a git clone on Linux, macOS or WSL; the steps are in [experiments/fair-comparison](../experiments/fair-comparison/README.md).
