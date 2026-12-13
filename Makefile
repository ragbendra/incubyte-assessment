SHELL := /bin/bash
.SHELLFLAGS := -eu -o pipefail -c
.ONESHELL:

# Stage 9 decides the real CLI entry point; change this one line if it differs.
CLI ?= python -m app.cli

.PHONY: up down seed create-admin test lint typecheck test-report

up:
	docker compose up --build -d

down:
	docker compose down

seed:
	docker compose exec backend $(CLI) seed-demo

create-admin:
	docker compose exec backend $(CLI) create-admin

test:
	cd backend && uv run --group dev pytest

lint:
	(cd backend && uv run --group dev ruff check . && uv run --group dev ruff format --check .)
	(cd frontend && npm run lint)

typecheck:
	(cd backend && uv run --group dev mypy .)
	(cd frontend && npm run typecheck)

# Writes raw tool output to docs/test-report.md. Needs the database running.
# The report is generated, never edited by hand. A failing suite still writes
# the report, then the target exits non-zero.
test-report:
	mkdir -p docs
	status=0
	{
	  echo "# Test report"
	  echo
	  echo "Raw output of make test-report, generated $$(date -u +%Y-%m-%dT%H:%M:%SZ) at commit $$(git rev-parse --short HEAD). Not edited by hand."
	  echo
	  echo "## Backend (pytest with coverage)"
	  echo
	  echo '```text'
	  (cd backend && uv run --group dev pytest --cov=app --cov-report=term-missing -q --tb=short) 2>&1 || status=1
	  echo '```'
	  echo
	  echo "## Frontend (Vitest with coverage)"
	  echo
	  echo '```text'
	  (cd frontend && npm test -- --coverage) 2>&1 || status=1
	  echo '```'
	} > docs/test-report.md
	exit $$status
