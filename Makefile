.PHONY: test

test:
	cd backend && uv run --group dev pytest
