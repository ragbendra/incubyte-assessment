# Decisions

## About this project

**Almanac Box Office** is an event ticket booking system, built for the Incubyte assessment. People can browse events, book and cancel tickets, and admins can manage events. The backend is Python (FastAPI) with a PostgreSQL database, and the frontend is React.

This file is the **decision log**. The assessment brief and my plan left some things open, so I made choices while building. Each entry says **what** I decided and **why**, so a reviewer can see my reasoning without reading all the code. If a later decision replaced an earlier one, the entry says so.

## Words used in this file

| Term | Meaning |
|---|---|
| **Spec** | The original assessment brief from Incubyte. If the Spec and my plan disagree, the Spec wins. |
| **PRD** | The product requirements document I wrote with Claude to plan the build. |
| **Design** | The screen designs I made in Stitch. The frontend follows them, with a few changes noted below. |
| **Stage** | The build was split into numbered stages. Stages 0 to 9 are the backend, 10 to 15 are the frontend, and 16 is the finishing work (Docker, CI, docs). Each stage was built test-first: failing tests, then the code that makes them pass. |
| **Clock** | A small object the code asks for "the current time". In production it is the real clock. In tests it is fixed, so time-based rules can be tested exactly. |
| **UTC** | The world time standard. India Standard Time (IST) is 5 hours 30 minutes ahead of it. |
| **422, 404, 500** | HTTP status codes: 422 means the input is invalid, 404 means not found, 500 means a server error. |
| **Idempotency key** | A unique value sent with a request so the server can ignore an accidental repeat. This project does not have one. |

## At a glance

| Area | Main decision |
|---|---|
| Booking rules | An event starting exactly now counts as started. A booking keeps the price it was made at. |
| Time | One injectable clock, so tests never depend on the real time. |
| Errors | The server decides on booking and cancelling. Error responses never echo submitted data such as passwords. |
| Search | Date filters are plain UTC dates. |
| Documentation pages | Available in development, switched off in production. |
| Tests | Real PostgreSQL, a separate `_test` database, and tables cleared before every test. |
| Frontend | The booking drawer opens at 1 ticket, and the list refreshes quietly after booking. |

---

## Booking and event rules

### Start time: exactly now counts as started

- **Decision:** an event whose start time is exactly the current time counts as started. It cannot be booked or cancelled.
- **Why:** the Spec says past events cannot be booked but does not say what happens at the exact moment. Treating it as started is the simplest safe reading.

### A booking keeps its price

- **Decision:** each booking stores the price from the moment it was made. Changing the event's price later does not change old bookings.
- **Why:** a customer should pay what they were shown.

### Events with bookings cannot be deleted

- **Decision:** an event that has any booking, even a cancelled one, cannot be deleted.
- **Why:** it keeps the booking history complete.

### Money is exact

- **Decision:** prices and totals are exact decimals with two places, sent as strings, never as floating-point numbers.
- **Why:** floats cause rounding errors (for example 0.10 × 3 must be exactly 0.30).

### Event codes

- **Decision:** event codes are 3 to 20 characters: ASCII letters, digits or hyphens. Two codes that differ only in letter case count as the same code. Prices use ASCII digits only. Unicode letters and digits (for example `ÄÖÜ` or Arabic-Indic digits) are rejected.
- **Why:** the PRD says "letters, digits and -". This is my reading of it.

### Search filters (Stage 4)

- **Decision:** `date_from` and `date_to` are plain calendar dates (`YYYY-MM-DD`) and cover the whole named day in UTC. `price_min` and `price_max` follow the same rules as event prices: not negative, digits 0 to 9 only, up to two decimal places. A blank `q`, `name` or `venue` is ignored.
- **Why:** the PRD lists these filters and their checks, but not what format they use.
- **Note:** because days are in UTC, an event in the early hours of the morning in India (before 05:30 IST) falls on the previous UTC day.

---

## How the backend behaves

### The clock and the start-time rule

- **Decision:** the rule "start time must be in the future" lives in the events service and compares against the injected Clock. The request schema only checks that the value is an ISO-8601 string with a timezone offset. A start time that is not in the future returns 422 `VALIDATION`, with the error on `body.starts_at`.
- **Why:** time-based rules can be tested exactly (for example "starting exactly now"), and business rules stay in the services, not in the request format.

### Token expiry uses the system time

- **Decision:** a login token's expiry (`exp`) is calculated from the real system time, not from the injected Clock.
- **Why:** PyJWT checks `exp` against the system time when it decodes a token. With a fixed clock set in the past, every token would look expired.

### Shape of validation errors

- **Decision:** each item in `fields` of a 422 response contains only `loc` (where the problem is) and `msg` (what is wrong).
- **Why:** Pydantic's extra `input` and `ctx` values can repeat what the user submitted, including passwords.

### Wrong HTTP method

- **Decision:** a known path with the wrong method returns 404 `NOT_FOUND`. Any other framework HTTP error becomes 500 `INTERNAL` with a generic message.
- **Why:** the PRD error table has no 405, so I did not add a new code.

### Services raise their own errors

- **Decision:** the business code (the "services") raises its own exceptions, such as `EmailTakenError` and `EventCodeTakenError`, that know nothing about HTTP. The file `errors.py` turns them into status codes. A database integrity error becomes a "taken" error only when the broken constraint is `users_email_key` or `events_code_key`. Any other integrity error stays a 500.
- **Why:** it keeps HTTP out of the business code, and an unrelated database error is never reported as a duplicate email or code.

### API documentation pages

- **Decision:** the first version switched off `/docs`, `/redoc` and `/openapi.json`, because the PRD lists 12 endpoints and no documentation routes. This was later changed: Swagger UI is served at `/api/docs` and the schema at `/api/openapi.json`, but only outside production. Both return 404 when `ENVIRONMENT=production`.
- **Why:** the docs are useful while developing and are not exposed on a live site.

---

## Backend testing

The tests call the real API over HTTP and use a real PostgreSQL database. There are no database mocks.

### Test routes for error handling (Stage 1)

- **Decision:** the Stage 1 tests create temporary validation and crash routes inside a test-built FastAPI app. That app registers the same error handlers as production. The routes are never added to the real app.
- **Why:** at that point no real endpoint could trigger a validation error or a crash, and adding a test-only endpoint to the product would break the rule that only the listed endpoints exist.

### Test routes for authentication (Stage 2)

- **Decision:** the Stage 2 tests create temporary protected routes in a test-built app, using the real current-user and admin checks. They are never added to the real app.
- **Why:** it tests token rejection and the admin guard before any real protected endpoint exists.

### Test database

- **Decision:** the tests build their database name from `DATABASE_URL` (default `postgresql+psycopg://almanac:test-password@127.0.0.1:5432/almanac`) and add `_test` to it. If that database does not exist, the shared test setup (`conftest.py`) creates it through the `postgres` maintenance database, so the database user needs permission to create databases (the Compose user has it).
- **Why:** the `_test` suffix is a guard so the test suite can never empty a real database.
- **To run the tests:** the password in `DATABASE_URL` must match `POSTGRES_PASSWORD`. Either set `DATABASE_URL` before `make test`, or use `POSTGRES_PASSWORD=test-password` for local development.

---

## Command-line tools (Stage 9)

There are two commands, run from the `backend` folder:

```
uv run python -m app.cli create-admin --email X
uv run python -m app.cli seed-demo
```

- **Passwords** are never passed as arguments. `create-admin` reads the `ADMIN_PASSWORD` environment variable or asks with a hidden prompt.
- **Demo accounts:** `admin@almanac.com` and `demo-user@gmail.com`, both with the password `DemoPass#2026`. These are public demo credentials for local use. Do not reuse that password anywhere real.
- **Safety:** both commands refuse to run when `ENVIRONMENT=production`.
- **Demo data:** event codes start at `DEMO-001`. Running `seed-demo` again changes nothing. The past event is inserted directly into the database, because the API does not allow creating events in the past.

---

## Frontend

### Sign-up form (Stage 11)

- **Decision:** the form asks for full name, email, password and a repeated password. After registering, the person goes back to the Sign in tab with the email filled in. They are not signed in automatically.
- **Why:** `full_name` is optional in the API, so a request with only email and password still works.

### Event descriptions

- **Decision:** events have no description field. The booking drawer shows general wording for the event's category.
- **Why:** the Spec does not list a description field, and I did not want to add one.

### Booking drawer defaults (Stage 13)

- **Decision:** the drawer opens with 1 ticket, not the 2 shown in the Design. The quantity box is a text input that shows a number keypad on phones (`inputmode="numeric"`):
  - only digits are kept
  - a number above the seats left drops to the maximum at once
  - 0 becomes 1
  - an empty box disables Book and goes back to 1 when you leave it
- **Why:** an event with one seat left must never open on an invalid quantity.
- **Note:** the total shown while choosing is for display only. After booking, the success view shows the server's `total_price`.

### Booking errors are decided by the server

- **Decision:** the drawer always sends the request. For `EVENT_STARTED`, `NOT_FOUND` and `INSUFFICIENT_SEATS` it shows the server's message and refreshes the list.
  - After `INSUFFICIENT_SEATS`, the seat count and quantity follow `details.seats_available`.
  - After `EVENT_STARTED` or `NOT_FOUND`, Book stays disabled.
- **Network failures:** a network error or timeout may hide a booking that did go through. The drawer shows a fixed "We couldn't confirm your booking" message and allows another attempt.
- **Known gap:** there is no idempotency key, so a repeated request can create a second booking.

### The list refreshes quietly after booking

- **Decision:** the events list is refetched in place after a booking, with no loading placeholder. If the refresh fails, the old list stays.
- **Why:** a placeholder would remove the Book button that opened the drawer, and focus could not return to it.

### My bookings sections and order (Stage 14)

- **Upcoming:** confirmed bookings whose event has not started, soonest event first.
- **Past:** everything else (completed and cancelled bookings), most recent event first. A booking you cancel before its event moves to Past as "Cancelled" straight away.
- **Row numbers** (#01, #02) continue across both sections.
- **No thumbnails:** bookings have no category, and the PRD allows no new API field for it.
- **Copy-reference button:** only on upcoming rows, as in the Design.

### Cancel errors are decided by the server (Stage 14)

- **Decision:** the Cancel button follows the browser clock, which is checked again every 30 seconds, but the server has the final say.
  - If the server answers `ALREADY_CANCELLED`, `EVENT_STARTED` or `NOT_FOUND`, the dialog closes, the message is shown and the list is refreshed in place.
  - A network failure, timeout or server error keeps the dialog open with a message, so the person can try again. If the first attempt did go through, the retry gets `ALREADY_CANCELLED` and the list refreshes.
  - After a successful cancel, the booking returned by the server replaces the row, with no refetch.
