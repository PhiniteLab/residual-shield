# Experiments

```text
experiments/
  CLAIMS.md               # what the code and the results support, and what they do not
  fair-comparison/        # pre-registered comparison on equal terms: protocol, scenarios, runs, verdict
  paper-benchmark/        # stored benchmark of the paper
    raw/                  # files as written by `uavsim benchmark run`
    tables/               # CSV tables made from raw/
    figures/              # PNG figures made from raw/
```

Start with the [fair comparison](fair-comparison/RESULTS.md). The [paper benchmark](paper-benchmark/README.md) is kept so that its numbers can
be checked; it does not show better path tracking.

Rebuild the tables and figures, and check every stored file:

```bash
python -m pip install -e '.[experiments]'
python scripts/export_tables.py
python scripts/write_figures.py
make verify-manifest
```
