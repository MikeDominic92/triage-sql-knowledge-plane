# ResolveGraph reviewer contract.
#   make verify     seed determinism, pytest, golden evals, diagrams, clean room, clean copy, frontend build
#   make verify-pg  the same 56 cases against PostgreSQL 16 in Docker Compose
#   make e2e        QA runner and Playwright suite against the built frontend/dist
#   make demo       serve the static browser build on 127.0.0.1:4173

PY ?= .venv/bin/python
PORT ?= 4173

.PHONY: verify verify-pg e2e demo diagrams frontend

verify: frontend
	$(PY) scripts/seed_synthetic.py --verify-determinism
	$(PY) -m pytest backend/tests -q
	$(PY) evals/run_eval.py
	$(PY) scripts/generate_svg_diagram.py
	$(PY) scripts/check_confidentiality.py
	$(PY) scripts/check_clean_copy.py

frontend:
	test -d frontend/node_modules || (cd frontend && npm ci --no-audit --no-fund)
	cd frontend && npm run typecheck && npm run build
	@test -z "$$(find frontend/dist -name '*.map')" || (echo "sourcemaps found in frontend/dist" && exit 1)
	@echo "frontend/dist built with 0 sourcemaps"

verify-pg:
	docker compose up --build --wait
	docker compose exec -T api sh -c 'python evals/run_eval.py --database-url "$$DATABASE_URL"'
	curl -fsS http://127.0.0.1:8000/api/health

e2e: frontend
	test -d e2e/node_modules || (cd e2e && npm ci --no-audit --no-fund && npx playwright install chromium)
	cd e2e && RG_PORT=$(PORT) node verify-phase3.mjs
	cd e2e && RG_PORT=$(PORT) npx playwright test

demo: frontend
	cd frontend && npm run preview

diagrams:
	$(PY) scripts/generate_svg_diagram.py
	node scripts/render_arch_png.mjs
