# Almanac Box Office

An event ticket booking system built for the Incubyte assessment. Users can browse upcoming events, search and filter them, book tickets and cancel bookings. Admins can create, edit and delete events and add seats.

Built by Raghabendra K. Shah.

> Lines marked **[FILL IN]** or **[CHECK]** are for me to complete or confirm before submitting. Delete this note and every marker when done.

---

## What it does

- **Sign up and log in** with email and password.
- **Browse and search** upcoming events by text, category, date range and price range.
- **Book tickets** for an event. Seats are reduced safely, so two people can never book the same last seat.
- **Cancel a booking** any time before the event starts. The seats go back on sale.
- **See my bookings**, newest first.
- **Admin screen**: create, edit and delete events, and add seats.

Two roles exist: `user` (default) and `admin`. Admins are created from the command line, never through the sign-up form.

## Tech stack

| Part | What I used |
|---|---|
| Backend | Python, FastAPI, Pydantic v2, SQLAlchemy 2, Alembic |
| Database | PostgreSQL |
| Auth | JWT (HS256), passwords hashed with argon2id |
| Frontend | React, Vite, TypeScript, Tailwind CSS, react-router |
| Tests | pytest (backend), Vitest, React Testing Library and MSW (frontend) |
| Tools | uv, ruff, mypy, ESLint, Docker, docker compose, GitHub Actions |

## Run it with Docker (easiest)

You need Docker with Compose.

```bash
git clone https://github.com/ragbendra/incubyte-assessment.git
cd incubyte-assessment
cp .env.example .env          # on Windows cmd: copy .env.example .env
```

Open `.env` and set:

- `POSTGRES_PASSWORD`: any password (use letters and digits only).
- `JWT_SECRET`: a random string of at least 32 characters.

Then start everything:

```bash
docker compose up --build
```

- App: http://127.0.0.1:8080
- API: http://127.0.0.1:8000/api (health check: `/api/health`)

Load the demo data (in a second terminal):

```bash
docker compose exec backend python -m app.cli seed-demo
```

To create your own admin instead, put the password in the `ADMIN_PASSWORD` environment variable (or leave it unset to be prompted) and run:

```bash
docker compose exec -e ADMIN_PASSWORD=<your password> backend python -m app.cli create-admin --email you@example.com
```

`seed-demo` refuses to run when `ENVIRONMENT=production`, so the demo accounts can never be created on a live deployment. **[CHECK]** these commands against the final Docker setup.

To stop: `docker compose down` (add `-v` to also delete the database data).

## Run it locally (for development)

You need: Docker (for PostgreSQL), [uv](https://docs.astral.sh/uv/) with Python 3.13, and Node.js 22 or 24.

**1. Start the database**

```bash
cp .env.example .env
```

Set `POSTGRES_PASSWORD=test-password`, a matching `DATABASE_URL` (host `127.0.0.1`, port `5432`) and a `JWT_SECRET` of at least 32 characters in `.env`. **[CHECK]**

```bash
docker compose up -d db
```

If port 5432 is already used by another PostgreSQL on your machine, the tests and the app will talk to the wrong database and fail with "password authentication failed". Stop the other PostgreSQL first.

**2. Start the backend**

The backend reads settings from environment variables, not from the `.env` file by itself. The easiest way is to let `uv` load the file (use forward slashes, even on Windows):

```bash
cd backend
uv sync
uv run --env-file ../.env alembic upgrade head
uv run --env-file ../.env python -m app.cli seed-demo
uv run --env-file ../.env uvicorn app.main:app --reload
```

Use `127.0.0.1`, not `localhost`, in `DATABASE_URL`.

Interactive API docs are at http://127.0.0.1:8000/api/docs. They are switched off when `ENVIRONMENT=production`.

**3. Start the frontend** (new terminal)

```bash
cd frontend
npm ci
npm run dev
```

**[CHECK]** how the dev frontend reaches the backend (Vite proxy for `/api`, or `VITE_API_BASE_URL`). The Docker setup avoids this because nginx serves the frontend and proxies `/api` to the backend on one address.

Note: every backend test run empties the tables of the development database, so run `seed-demo` again before you click around.

## Demo credentials

These are for local development only. They are created by `seed-demo`. **[CHECK]** that `admin@almanac.com` is created by the seed; if not, create it with `create-admin` as shown above.

| Role | Email | Password |
|---|---|---|
| Admin | `admin@almanac.com` | `DemoPass#2026` |
| User | `demo-user@gmail.com` | `DemoPass#2026` |

## Run the tests

```bash
docker compose up -d db

cd backend
uv run --group dev pytest                    # backend tests
uv run --group dev ruff check .              # lint
uv run --group dev mypy -p app               # types

cd ../frontend
npm test
npm run lint
npm run typecheck
npm run build
```

How the tests work:

- Backend tests call the real API over HTTP and use a **real PostgreSQL** database. There are no database mocks.
- Every test starts with empty tables. **[CHECK]** whether tests use a separate `almanac_test` database or the development one (they currently clear the development tables).
- Time-based rules use a fixed clock, so nothing sleeps or depends on today's date.
- Frontend tests render the real screens and fake only the network, using MSW.
- Concurrency tests fire many parallel requests at PostgreSQL to prove seats are never oversold.

If `make` is installed (Git Bash, WSL, Linux, macOS), `make test`, `make lint`, `make typecheck` and `make test-report` do the same. `make test-report` writes the raw test output to `docs/test-report.md`. On plain Windows cmd, `make` is not available, so use the commands above. **[FILL IN]** test counts and coverage from the final run: backend **[N]** tests, **[N]%** coverage; frontend **[N]** tests.

## API summary

All paths start with `/api`. Errors always look like `{ "code": "...", "message": "...", "fields": [...] }`.

| Method and path | Who | What it does |
|---|---|---|
| `POST /auth/register` | anyone | Create an account |
| `POST /auth/login` | anyone | Get a token |
| `GET /events` | logged in | Upcoming events |
| `GET /events/search` | logged in | Search and filter upcoming events |
| `POST /events` | admin | Create an event |
| `PUT /events/{id}` | admin | Replace an event's details |
| `DELETE /events/{id}` | admin | Delete an event with no bookings |
| `POST /events/{id}/add-seats` | admin | Add seats |
| `POST /events/{id}/book` | logged in | Book tickets |
| `GET /bookings/me` | logged in | My bookings |
| `POST /bookings/{id}/cancel` | logged in | Cancel a booking |
| `GET /health` | anyone | 200, or 503 if the database is down |

## Project layout

```
backend/    FastAPI app (app/), migrations (alembic/), tests (tests/)
frontend/   React app (src/) and its tests
docs/       Decision log and test report
prompts/    Saved AI sessions
.github/    CI workflow
docker-compose.yml, Makefile, .env.example
```

## Assumptions I made

- An event whose start time is exactly now counts as started, so it can no longer be booked or cancelled.
- A booking stores the price at the time of booking, so a later price change does not change old bookings.
- An event that has any booking, even a cancelled one, cannot be deleted.
- Date filters use plain `YYYY-MM-DD` dates. **[CHECK]** the timezone the backend uses for them (see `docs/decisions.md`); near midnight, the "Today" shortcut can be off by a day for users far from UTC.
- Money is handled as exact decimals with two places, never as floats.
- Prices show in INR by default (`VITE_CURRENCY_CODE`).
- Someone else's booking returns 404 on cancel, so its existence is not revealed.
- Event updates never change seats. Only booking, cancelling and add-seats do.
- The interactive API docs (`/api/docs`) are an addition beyond the PRD. I approved them as an exception, and they are off in production.
- The screens follow the Stitch designs, except four places where the Spec or the API forbids it: the cancellation text ("until the event starts", not "2 hours before"), no full-name field on register, "N seats left" instead of "42 / 120" (the API has no capacity), and the browser's timezone and configured currency instead of hard-coded ones.
- Event images are one static image per category, because the API has no per-event image. **[CHECK]** whether these are the Design's images or generated placeholders.
- **[FILL IN]** anything else, for example the rules in `docs/decisions.md`.

## Known gaps

- No limit on login attempts.
- The login token is stored in the browser's `localStorage`, and logging out does not invalidate it on the server.
- Booking has no idempotency key, so a repeated request makes a second booking.
- Events with bookings can never be deleted.
- No pagination, password reset or email verification. The Spec does not ask for them.
- Database migrations run every time the backend container starts. A deployment with several backend copies would need a separate migration step.
- **[CHECK]** whether the frontend re-checks "event started" every 30 seconds. The server always decides, so a stale Book button shows a clear error.
- **[FILL IN]** screens or features not finished.

## How it was built

I wrote a requirements document first (with Claude), designed the screens in Stitch, then built the backend one stage at a time using test-driven development:

1. **Red**: write failing tests for the stage and check they fail for the right reason.
2. **Green**: write the smallest code that makes them pass.
3. **Refactor**: tidy up only when everything is green, as its own commit.

The git history shows this. A `test(...)` commit comes before the `feat(...)` commit it belongs to. Commits that an AI helped with carry a `Co-authored-by` line.

Two honest exceptions to the red-green order:

- **Stage 8 (concurrency and schema tests)** passed on the first run, because the atomic seat updates and database constraints from the booking stages already satisfied them. I committed it as a tests-only commit instead of faking a failing step.
- **The first version of the frontend foundation** (Stage 10 code) was written by Claude in a separate chat. The Stage 10 tests were written by Codex before I added that code, and the code was then checked against them. A contract mismatch (timestamps instead of dates in the date filters) was caught during that check.

## My AI usage

### Tools

| Tool | Used for |
|---|---|
| Claude | Requirements document, Stitch prompts, the first frontend foundation code (separate chat), and a long working chat where it wrote the prompts I gave Codex, wrote commit messages and helped me debug. **[CHECK]** also: backend code review, Docker/CI drafts, this README. |
| Stitch | UI/UX design (screens at 390, 768, 1024 and 1440 px) |
| Codex | Backend code and tests, stage by stage; the API docs endpoint; frontend tests; frontend screens from Stage 11 on |

### Who did what

| Part | Done by | My role |
|---|---|---|
| Requirements document | Claude | Reviewed it and used it as the plan |
| Screen designs | Stitch | Used them as the visual reference |
| Backend: foundation, auth, events, search, booking, cancel, concurrency tests, command-line tools, API docs | Codex wrote the tests and code | Approved every failing test set, ran the checks, reviewed the diffs, sent back incomplete tests, and approved every commit |
| Frontend foundation (Stage 10 code) | Claude, in a separate chat | Extracted it, ran it against Codex's tests, found and fixed the date-filter mismatch |
| Frontend tests and screens (Stage 10 tests, Stage 11 login/register, Stage 12 events screen and fixes) | Codex | Approved the red tests, checked the screens in the browser against the Design |
| Frontend booking, my bookings and admin screens (Stages 13 to 15) | **[FILL IN]** | **[FILL IN]** |
| Docker, nginx, CI, Makefile | **[FILL IN]** | **[FILL IN]** what I tested and changed |
| Git commits | Me for the early stages, then Codex ran some of the commits after I approved them. **[CHECK]** from which stage Codex committed | I reviewed each diff before every commit and wrote or approved each message |
| This README | Claude drafted it | I checked and edited it |

Commits that contain Claude's work carry a `Co-authored-by: Claude` line, and commits with Codex's work carry `Co-authored-by: Codex`, including the commits Codex ran itself. Stitch is mentioned in commit bodies, not as a trailer.

### What I did myself

- Chose to work in strict red-green order, kept the red tests and the code in separate commits, and kept the history to about 50 commits.
- Sent back incomplete test sets (for example the first authentication tests, which had no token or admin-guard cases) before approving the red step.
- Found that a second PostgreSQL on my machine was using port 5432 and stopped it, which fixed the failing health tests.
- Decided the Stage 9 command-line details (how admins and demo users are created, which environment variable holds the password).
- Decided to add the interactive API docs page, and decided to turn it off in production.
- Decided to follow the Stitch designs exactly except where the Spec or API conflicts, and updated the PRD to say so.
- Cut or kept the UI extras after thinking through which ones a real ticketing product needs.
- Approved only test fixes that did not change what a test checks (for example the date-filter format and an MSW typing fix), and recorded them in commit messages.
- Decided to build the frontend foundation with Claude and have Codex test and review it.
- Tried the main flows by hand. **[CHECK]** and list which ones.
- **[ADD]** anything else I did, and delete any line above that is not true.

### Where the AI got it wrong

I did not hide these. They are why I reviewed everything:

- The first authentication tests were incomplete (no token-rejection or admin-guard cases), so I sent them back.
- The Claude-written frontend code generated timestamps for the date filters, but the backend accepts plain dates. The tests passed anyway, and Codex's review caught the mismatch. When I copied the Claude code into the project it also overwrote the corrected test, so I had to restore it.
- The first Events screen was only a functional baseline and looked much plainer than the Design. Codex had also drawn its own placeholder images instead of using the Design's. I only noticed by comparing the page with the Design files.
- The Events screen had visible bugs after the first pass: an unreadable "Sold out" badge, "1 seats left", a button that said "Open" instead of "Book", and date filters that started pre-filled and hid later events.
- Codex's first Stage 8 run did not turn red, because the behaviour already existed. It said so and proposed a test-only commit instead of breaking working code to create a red step.
- When a Windows PostgreSQL blocked the tests, Codex tried to kill the process and asked me to do it; I stopped the service myself.
- Claude gave me some wrong or incomplete commands along the way: it assumed `make` was installed on Windows, passed a `..\.env` path that `uv` mangled on Windows, assumed the `/docs` page existed, and first described an in-container database check as proving more than it did. I had to run the checks and report back.
- **[CHECK]** from my earlier notes: a code review of the first backend found error responses that echoed the submitted password, a public `/docs` page, a settings value that was never read, and error messages that revealed internals; the first search endpoint returned 500 instead of 422 on some invalid filters. Keep this only if it is true of my project.

### Saved sessions

The AI sessions are saved in `prompts/`, in folders per tool (`prompts/claude/`, `prompts/codex/`, `prompts/stitch/`). **[FILL IN]** anything missing, for example an early Codex session that was no longer available.

## Screenshots

**[FILL IN]** add screenshots of: login, events list, booking drawer, my bookings, admin screen, and one mobile width. The Swagger page at `/api/docs` is also a good one to include.
