# Decisions

## Stage 1 error-handler test routes

The Stage 1 test suite creates temporary validation and crash routes in test-built FastAPI apps. Those apps use the production error-handler registration, but the routes are never added to the production application. This makes the global validation and unexpected-error contracts testable before a production endpoint has suitable input or failure behavior.

## Stage 2 authentication test routes

The Stage 2 suite creates temporary protected routes in test-built FastAPI apps. They use the reusable production current-user and admin dependencies, but are never added to the production application. This tests token rejection and the admin guard before a production protected route is introduced in a later stage.

## Event start time and the clock

The "start time must be in the future" rule now lives in the events service and compares against the injected `Clock` (system in production, fixed in tests). The request schema only checks that the value is an ISO-8601 string with a timezone offset. A start time that is not in the future still returns 422 `VALIDATION`, with `fields` pointing at `body.starts_at`.

## Validation error shape

`fields` in a 422 contains only `loc` and `msg` for each problem. Pydantic's `input` and `ctx` are dropped because they can echo submitted values, including passwords.

## ASCII-only code and price

Event codes are 3 to 20 ASCII letters, digits or hyphens, and prices are ASCII digits only. Unicode letters and digits (for example `ÄÖÜ` or Arabic-Indic digits) are rejected. The PRD says "letters, digits and -", so this is a proposed reading.

## Wrong HTTP method

A request to a known path with the wrong method returns 404 `NOT_FOUND`. The PRD error table has no 405, so no new code is added. Any other framework HTTP error becomes 500 `INTERNAL` with the generic message.

## Services raise domain errors

Services raise domain exceptions (`EmailTakenError`, `EventCodeTakenError`, and so on) that know nothing about HTTP. `errors.py` maps them to status codes. A database integrity error is turned into a "taken" error only when the violated constraint is `users_email_key` or `events_code_key`; any other integrity error stays a 500.

## API documentation routes

`/docs`, `/redoc` and `/openapi.json` are switched off. The PRD lists 12 endpoints and no documentation routes.

## Test database

Tests derive their database from `DATABASE_URL` (default `postgresql+psycopg://almanac:test-password@localhost:5432/almanac`) and append `_test` to the name. The `_test` suffix is the guard that stops the suite from truncating a real database. If the test database does not exist, `conftest.py` creates it through the `postgres` maintenance database, so the database user needs permission to create databases (the Compose user does). The password in `DATABASE_URL` must match `POSTGRES_PASSWORD`; either export `DATABASE_URL` before `make test` or set `POSTGRES_PASSWORD=test-password` for local development.

## Token expiry and the clock

Token `exp` is computed from the system time, not the injected `Clock`, because PyJWT checks `exp` against the system time when decoding. Using a fixed clock for issuing would make tokens expire immediately in any test that fixes the clock in the past.
