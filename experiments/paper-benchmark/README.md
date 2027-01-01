# Benchmark of the paper

> **This benchmark does not show better path tracking by the Q or HJB supervisor.** The reference error stays near zero until a flight
> starts its path, and the Q and HJB flights never start it in 14 of 20 scenarios. Only these two modes had the energy helper, and the
> autopilot drifted off course in wind. For a comparison on equal terms see [`../fair-comparison/`](../fair-comparison/).

These are the stored results of arXiv:2606.01397 and the tables and figures made from them. The numbers are unchanged.

## Layout

| Path | Contents |
| --- | --- |
| `raw/full-duration/` | Full-duration benchmark outputs: 20 scenarios x 3 controller modes = 60 episodes. |
| `raw/coarse-20x50/` | Short-horizon coarse sweep: 20 scenarios x 50 seeds x 3 controller modes = 3000 episodes. |
| `tables/` | CSV tables, written by `scripts/export_tables.py` from `raw/`. |
| `figures/` | PNG figures, written by `scripts/write_figures.py` from `raw/`. |

## Controller modes

- `fixed_matlab_autopilot` — fixed/gain-scheduled autopilot only.
- `online_q_learning` — tabular Q residual command supervisor.
- `sharq_hjb` — HJB residual command supervisor.

## Result boundaries

- Full-duration results are the main mission-scale comparison in this repository.
- Coarse 20x50 results are short-horizon seed-sensitivity outputs.
- Fight-mode smoke output is a finite-runtime sanity check.
- Metrics are simulator diagnostics, not real-flight guarantees.
