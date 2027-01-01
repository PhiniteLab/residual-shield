# Shortcuts for the commands documented in README.md and REPRODUCIBILITY.md.

.PHONY: setup test lint type smoke manifest verify-manifest check clean

setup:
	python3 -m pip install -e './backend[dev,experiments]'
	npm install

test:
	cd backend && python3 -m pytest -q

lint:
	cd backend && ruff check .

type:
	cd backend && pyright src tests
	npm run lint

smoke:
	cd backend && PYTHONPATH=src python3 -m uavsim.experiment_runner benchmark \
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
	find backend -type d -name __pycache__ -exec rm -rf {} + 2>/dev/null || true
	rm -rf backend/.pytest_cache backend/.ruff_cache
	rm -rf dist node_modules/.vite
