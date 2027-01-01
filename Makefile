# Shortcuts for the commands documented in README.md and REPRODUCIBILITY.md.

.PHONY: setup test lint type smoke manifest verify-manifest check clean

setup:
	python3 -m pip install -e '.[dev,experiments]'
	npm --prefix web install

test:
	python3 -m pytest -q

lint:
	ruff check .

type:
	pyright
	npm --prefix web run lint

smoke:
	PYTHONPATH=src python3 -m uavsim.cli benchmark run \
		--output-dir /tmp/uavsim-benchmark-smoke \
		--max-scenarios 1 \
		--duration 2 \
		--step-log-stride 10

# Hash every tracked file except the manifest itself.
manifest:
	git ls-files -z ':!reproducibility/MANIFEST.sha256' | LC_ALL=C sort -z | xargs -0 sha256sum > reproducibility/MANIFEST.sha256

verify-manifest:
	sha256sum -c --quiet reproducibility/MANIFEST.sha256

check: lint type test verify-manifest

clean:
	find src tests scripts -type d -name __pycache__ -exec rm -rf {} + 2>/dev/null || true
	rm -rf .pytest_cache .ruff_cache build dist src/*.egg-info
	rm -rf web/dist web/node_modules/.vite
