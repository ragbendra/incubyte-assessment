.PHONY: test

test:
	uv run --project backend --group dev pytest
