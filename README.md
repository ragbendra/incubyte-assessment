# Almanac Box Office

An event ticket booking system built for the Incubyte assessment. Users can browse upcoming events, search and filter them, book tickets and cancel bookings. Admins can create, edit and delete events and add seats.

Built by Raghabendra K. Shah.

---

## Live demo

- App: https://almanac-web-7k0oq.onrender.com/
- API health check: https://almanac-api-xiwv.onrender.com/api/health

Log in with the demo accounts listed under [Demo credentials](#demo-credentials). They are public and only meant for trying the app. The backend runs on Render's free plan, so the first request after a quiet period can take about a minute while it wakes up. The interactive API docs are switched off on the live site (they are on in development).

## What it does

- **Sign up and log in** with email and password.
- **Browse and search** upcoming events by text, category, date range and price range.
- **Book tickets** for an event. Seats are reduced safely, so two people can never book the same last seat.
- **Cancel a booking** any time before the event starts. The seats go back on sale.
- **See my bookings**, split into upcoming and past, with a "Cancel until" line on bookings that can still be cancelled.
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
| Hosting | Render (static site for the frontend, Docker web service for the API) and Neon PostgreSQL |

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

To create an admin with the documented prompt for its password, run:

```bash
docker compose exec backend python -m app.cli create-admin --email admin@example.com
```

`seed-demo` refuses to run when `ENVIRONMENT=production`, so the demo accounts can never be created on a live deployment.

To stop: `docker compose down` (add `-v` to also delete the database data).

## Run it locally (for development)

You need: Docker (for PostgreSQL), [uv](https://docs.astral.sh/uv/) with Python 3.13, and Node.js 22 or 24.

**1. Start the database**

```bash
cp .env.example .env
```

In `.env`, set `POSTGRES_PASSWORD=test-password`, a `DATABASE_URL` that matches it (host `127.0.0.1`, port `5432`, for example `postgresql+psycopg://almanac:test-password@127.0.0.1:5432/almanac`), and a `JWT_SECRET` of at least 32 characters. The tests use `test-password` by default.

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

The frontend calls `/api`, and the Vite dev server forwards those requests to the backend on port 8000. In the Docker setup, nginx does the same on one address.

## Demo credentials

These are for local development and demos only. They are created by `seed-demo`. If the admin account is missing after seeding, create it with `create-admin` as shown above.

| Role | Email | Password |
|---|---|---|
| Admin | `admin@almanac.com` | `DemoPass#2026` |
| User | `demo-user@gmail.com` | `DemoPass#2026` |

## Run the tests

```bash
docker compose up -d db

cd backend
uv run --group dev ruff check .                # lint
uv run --group dev ruff format --check .       # formatting
uv run --group dev mypy .                      # types
uv run --group dev pytest --cov=app --cov-report=term-missing --cov-fail-under=90

cd ../frontend
npm test
npm run lint
npm run typecheck
npm run build
```

The backend suite has 182 tests with 99% coverage, and the frontend suite has 265 tests. The raw output of both runs is in [docs/test-report-backend.txt](docs/test-report-backend.txt) and [docs/test-report-frontend.txt](docs/test-report-frontend.txt), not edited. How the tests work:

- Backend tests call the real API over HTTP and use a **real PostgreSQL** database. There are no database mocks.
- Tests run on a separate database, `almanac_test`. It is derived from `DATABASE_URL` by adding `_test` to the name, and it is created automatically if it does not exist. Every test starts with empty tables, so your development data is never touched.
- Time-based rules use a fixed clock, so nothing sleeps or depends on today's date.
- Concurrency tests fire many parallel requests at PostgreSQL to prove seats are never oversold.
- The command-line tests run the CLI as a real subprocess. Coverage measures those child processes through coverage's `patch = subprocess` setting.
- Frontend tests render the real screens and fake only the network, using MSW.

If `make` is installed (Git Bash, WSL, Linux, macOS), `make test`, `make lint`, `make typecheck` and `make test-report` do the same. On plain Windows cmd, `make` is not available, so use the commands above. `make test-report` writes the same kind of output to `docs/test-report.md`.

## Continuous integration and deployment

GitHub Actions runs on every push, with four jobs:

- **backend**: lint, format check, type check, database migrations, then the tests against a real PostgreSQL service, failing if coverage drops below 90%.
- **frontend**: the frontend checks (lint, type check, tests and a production build).
- **docker**: builds both Docker images.
- **audit**: a separate audit job.

There is no separate deploy job. Render redeploys the frontend and the API automatically on every push to `main`, and the API container runs the database migrations when it starts.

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
- Date filters use plain `YYYY-MM-DD` dates. How they are interpreted is recorded in `docs/decisions.md`.
- Money is handled as exact decimals with two places, never as floats.
- Prices show in INR by default (`VITE_CURRENCY_CODE`).
- Someone else's booking returns 404 on cancel, so its existence is not revealed.
- Event updates never change seats. Only booking, cancelling and add-seats do.
- The interactive API docs (`/api/docs`) are an addition beyond my requirements document. I approved them as an exception, and they are off in production.
- The screens follow the Stitch designs, except where the API or product behavior differs: the cancellation text is "until the event starts" rather than "2 hours before"; registration collects a full name and returns to sign-in after creating the account; event availability is shown as "N seats left" rather than "42 / 120" because the API has no capacity; and dates and prices use the browser's timezone and configured currency rather than hard-coded values.
- Event images are one static image per category, because the API has no per-event image. The My bookings screen shows no thumbnails, because the bookings API returns no category to choose one from.
- The other decisions are listed in `docs/decisions.md`.

## Known gaps

- No limit on login attempts.
- The login token is stored in the browser's `localStorage`, and logging out does not invalidate it on the server.
- Booking has no idempotency key, so a repeated request makes a second booking.
- Events with bookings can never be deleted.
- No pagination, password reset or email verification. The Spec does not ask for them.
- Database migrations run every time the backend container starts. A deployment with several backend copies would need a separate migration step.
- The server always decides whether an event has started, so a stale Book button shows a clear error instead of booking.
- The Events and My bookings screens do not refetch when the browser tab regains focus or the network returns. That was an optional extra in my requirements document, and I did not build it.
- The live site runs on free plans, so it sleeps when idle and the first request can be slow.

## How it was built

I wrote a requirements document first (with Claude), designed the screens in Stitch, then built the backend one stage at a time using test-driven development:

1. **Red**: write failing tests for the stage and check they fail for the right reason.
2. **Green**: write the smallest code that makes them pass.
3. **Refactor**: tidy up only when everything is green, as its own commit.

The git history shows this. A `test(...)` commit comes before the `feat(...)` commit it belongs to. Commits that an AI helped with carry a `Co-authored-by` line.

Three honest exceptions to the plain red-green order:

- **Stage 8 (concurrency and schema tests)** passed on the first run, because the atomic seat updates and database constraints from the booking stages already satisfied them. I committed it as a tests-only commit instead of faking a failing step.
- **The first version of the frontend foundation** (Stage 10 code) was written by Claude in a separate chat. The Stage 10 tests were written by Codex before I added that code, and the code was then checked against them. A contract mismatch (timestamps instead of dates in the date filters) was caught during that check.
- **The My bookings and admin screens** came from a Claude web chat as two zips each: first only the failing tests, then only the code. For each screen I extracted the tests alone, ran them to confirm they failed because the page was a placeholder, committed them, and only then added the code and ran every check.

## My AI usage

### Tools

| Tool | Used for |
|---|---|
| Claude | Requirements document, Stitch prompts, the first frontend foundation code, the My bookings and admin screens with their tests (separate web chats), the Docker, nginx, CI and Makefile files, this README, and a long working chat where it wrote the prompts I gave Codex, wrote commit messages and helped me debug |
| Stitch | UI/UX design (screens at 390, 768, 1024 and 1440 px) |
| Codex | Backend code and tests, stage by stage; the API docs endpoint; frontend tests; the login, events and booking screens |

### Who did what

| Part | Done by | My role |
|---|---|---|
| Requirements document | Claude | Reviewed it and used it as the plan |
| Screen designs | Stitch | Used them as the visual reference |
| Backend: foundation, auth, events, search, booking, cancel, concurrency tests, command-line tools, API docs | Codex wrote the tests and code | Approved every failing test set, ran the checks, reviewed the diffs, sent back incomplete tests, and approved every commit |
| Frontend foundation (Stage 10 code) | Claude, in a separate chat | Extracted it, ran it against Codex's tests, found and fixed the date-filter mismatch |
| Frontend tests and screens (Stage 10 tests, login and register, events screen and its fixes, booking drawer) | Codex | Approved the red tests and checked the screens in the browser against the Design |
| Frontend my bookings and admin screens | Claude, in a separate web chat, as a test zip and a code zip for each screen | Confirmed the tests failed for the right reason and committed them first, then added the code, ran every check and tried the screens in the browser |
| Docker, nginx, CI, Makefile | Claude drafted them | Fixed the CI failures (see below), and deployed the frontend and API to Render with a Neon PostgreSQL database |
| Git commits | Me for most of them, and Codex ran some after I approved them | Reviewed each diff before every commit and wrote or approved each message |
| This README | Claude drafted it | I checked and edited it |

Commits that contain Claude's work carry a `Co-authored-by: Claude` line, and commits with Codex's work carry `Co-authored-by: Codex`, including the commits Codex ran itself. Stitch is mentioned in commit bodies, not as a trailer.

### What I did myself

- Chose to work in strict red-green order, kept the red tests and the code in separate commits, and grouped related rules into one red and green pair per stage to keep the commit count down.
- Sent back incomplete test sets (for example the first authentication tests, which had no token or admin-guard cases) before approving the red step.
- Found that a second PostgreSQL on my machine was using port 5432 and stopped it, which fixed the failing health tests.
- Decided the Stage 9 command-line details (how admins and demo users are created, which environment variable holds the password).
- Decided to add the interactive API docs page, and to turn it off in production.
- Decided to follow the Stitch designs exactly except where the Spec or API conflicts, and updated the requirements document to say so.
- Cut or kept the UI extras after thinking through which ones a real ticketing product needs.
- Approved only test fixes that did not change what a test checks (for example the date-filter format and an MSW typing fix), and recorded them in commit messages.
- Decided to build the frontend foundation with Claude and have Codex test and review it, and later to build the last two screens with Claude because my Codex limit ran out.
- Used the running app by hand and wrote down the UI and UX problems I found.
- Chose Render and Neon, deployed the app, seeded the live database from my own machine, and rotated the database password after it was exposed in a chat.
- Read the failing CI logs and applied the fixes below.

### Where the AI got it wrong

I did not hide these. They are why I reviewed everything:

- The first authentication tests were incomplete (no token-rejection or admin-guard cases), so I sent them back.
- The Claude-written frontend code generated timestamps for the date filters, but the backend accepts plain dates. The tests passed anyway, and Codex's review caught the mismatch. When I copied the Claude code into the project it also overwrote the corrected test, so I had to restore it.
- The first Events screen was only a functional baseline and looked much plainer than the Design. Codex had also drawn its own placeholder images instead of using the Design's. I only noticed by comparing the page with the Design files.
- The Events screen had visible bugs after the first pass: an unreadable "Sold out" badge, "1 seats left", a button that said "Open" instead of "Book", and date filters that started pre-filled and hid later events.
- Codex's first Stage 8 run did not turn red, because the behaviour already existed. It said so and proposed a test-only commit instead of breaking working code to create a red step.
- When a Windows PostgreSQL blocked the tests, Codex tried to kill the process and asked me to do it; I stopped the service myself.
- The CI workflow Claude drafted used `astral-sh/setup-uv@v10`, a tag that does not exist, so the backend and audit jobs failed before running anything. I pinned an exact release.
- The first backend CI run then failed the 90% coverage gate at about 87%, because the command-line tests run the CLI in a child process and coverage did not measure it. I fixed it with coverage's subprocess setting instead of excluding the file or writing filler tests.
- Claude gave me some wrong or incomplete commands along the way: it assumed `make` was installed on Windows, passed a `..\.env` path that `uv` mangled on Windows, assumed the `/docs` page existed, wrote a PowerShell command that failed on quoting, and first described an in-container database check as proving more than it did. I had to run the checks and report back.

### Saved sessions

The AI sessions are saved unedited in `prompts/`, in folders per tool: `prompts/claude/`, `prompts/codex/` and `prompts/stitch/`. Credentials were redacted from them.

## Screenshots

**Login and sign up**

![Login](docs/screenshots/login.png)

**Upcoming events, with search and filters**

![Events](docs/screenshots/events.png)

**Booking drawer: choosing the number of tickets**

![Booking drawer](docs/screenshots/booking.png)

**My bookings: upcoming and past, with Cancel**

![My bookings](docs/screenshots/my-bookings.png)

**Admin screen: events table, add, edit, delete and add seats**

![Admin](docs/screenshots/admin.png)

