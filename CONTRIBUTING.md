# Contributing

Bug reports, ideas and pull requests are welcome. For a question, open a
[discussion](https://github.com/PhiniteLab/residual-shield/discussions).

Good first contributions:

- a controller of your own, with its path error against the autopilot alone ([how](docs/gymnasium.md#your-own-controller));
- a new route or wind case;
- a sentence in the documentation that you had to read twice.

## Set up

```bash
git clone https://github.com/PhiniteLab/residual-shield
cd residual-shield
python -m venv .venv
. .venv/bin/activate              # Windows: .venv\Scripts\activate
python -m pip install -e '.[dev]'
```

The web interface needs Node.js 22: `cd web && npm ci`.

## Check

```bash
ruff check .
pyright
python -m pytest -q
```

After a change in `web/`, run `npm run lint && npm run build` there. `pre-commit install` runs the quick checks at each commit.

## Rules

- Keep a pull request to one topic, and give new behaviour a test.
- Say so if flights change, that is, if the same seed gives another trajectory. Put new behaviour behind a switch of
  `RuntimeOptions`, so that the stored results still reproduce.
- Never edit the files in `experiments/` by hand. They are written by the commands in [REPRODUCIBILITY.md](REPRODUCIBILITY.md).
- A claim needs a comparison on equal terms: same routes, wind and gusts for every controller.
- The maintainers refresh the hash list (`make manifest`) when they merge.

[docs/development.md](docs/development.md) shows which files belong to which change. By taking part you accept the
[code of conduct](CODE_OF_CONDUCT.md). Your contribution is published under the [Apache-2.0 license](LICENSE).
