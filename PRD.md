# PRD: Almanac Box Office (Event Ticket Booking System)

Version 2.0 (simplified). Owner: Raghabendra. Deadline: Sun 2026-12-13, 22:00 Nepal time (treat as the hard cutoff).

Sources: the Incubyte assessment ("the Spec"), its FAQ, and the Stitch UI/UX export ("the Design").

---

## 1. What we are building

A web app where people browse upcoming events, book tickets, and cancel bookings before the event starts. Admins create, edit and delete events and add seats.

| Role | Can do |
|---|---|
| User | Register, log in, browse and search upcoming events, book tickets, see own bookings, cancel own bookings |
| Admin | Everything a user can, plus create, update, delete events and add seats |

Admins are never created by registration. A command-line tool creates them.

**Goals, in order:**
1. Meet every Spec requirement exactly.
2. Never oversell seats, even with simultaneous bookings.
3. Show clear red, green, refactor commit history and honest AI usage.
4. A clean, responsive UI that follows the Design.

**Rule of precedence:** the Spec wins over this PRD. This PRD wins over the Design.

---

## 2. Rules for AI assistants (Codex)

1. This PRD is the source of truth. Add no feature, endpoint, field, screen, file, dependency or env var that it does not list. If something seems needed, ask.
2. Work on one stage (section 9) at a time. Stop at the end of each stage.
3. Red first: write the stage's failing tests, run them, show the failure, then stop for human approval.
4. Green: write the smallest code that passes. No abstraction without two real uses today.
5. Refactor only when everything is green, as its own change.
6. Never edit a test to make it pass without human approval.
7. If anything is unclear or conflicts with the Spec, stop and ask. Do not guess.
8. Anything the PRD does not settle goes in `docs/decisions.md` as a short proposed entry.
9. Do not write tests only to raise coverage.
10. No browser automation, screenshots, mutation testing, or deployment work unless asked.
11. Keep Docker, nginx, CI and Makefile work to the minimum each stage needs. Full versions belong to the last stage.

---

## 3. Words used in this document

| Term | Meaning |
|---|---|
| Upcoming | `starts_at` is later than now |
| Started | `starts_at` is now or earlier. The exact start moment counts as started. |
| Now | Always comes from one injectable clock, so tests can fix the time |
| Money | A decimal with 2 places, never a float. One configured currency (default INR). |
| Time | Stored and sent as UTC. Shown in the browser's timezone. |
| Reference | `BK-` plus the booking id padded to 6 digits. Shown in the UI only. |

"Upcoming" and "started" are each written once (one backend function, one frontend function) and reused everywhere.

---

## 4. Tech stack

| Part | Choice |
|---|---|
| Backend | Python, FastAPI, Pydantic v2, SQLAlchemy 2 (sync), Alembic |
| Database | PostgreSQL (never SQLite, never in-memory) |
| Auth | JWT (HS256) with `PyJWT`; passwords hashed with argon2id |
| Backend tools | `uv`, ruff, mypy, pytest, pytest-cov |
| Frontend | React, Vite, TypeScript, Tailwind CSS, react-router |
| Frontend tools | ESLint, Vitest, React Testing Library, MSW |
| Delivery | Docker, docker compose, Makefile, GitHub Actions |

Use the current stable versions and pin them through lockfiles.

**Folders:** `backend/` (app, `alembic/`, `tests/`), `frontend/` (`src/`, tests), `docs/`, `prompts/`, `.github/workflows/`, and at the root `README.md`, `PRD.md`, `docker-compose.yml`, `Makefile`, `.env.example`, `.gitignore`.

**Backend layers:** routers only handle HTTP; services hold all business rules and transactions; models define tables. Services never know about HTTP. One small abstraction is allowed: a `Clock` (system and fixed).

---

## 5. Data

**users:** id, email (unique, stored lowercase and trimmed), password_hash, role (`user` or `admin`, default `user`), created_at.

**events:** id, code (unique, stored trimmed and uppercase), name, venue, category (`concert`, `conference`, `sports`, `theatre`), starts_at, price (decimal, 0 or more), seats_available (0 or more), created_at, updated_at.

**bookings:** id, user_id, event_id, tickets (1 or more), total_price, booked_at, status (`confirmed` or `cancelled`).

The database enforces what it can: unique code, seats not negative, tickets at least 1, valid role, category and status. Deleting a user or event that has bookings is blocked.

**Input limits**
- Event code: 3 to 20 characters, letters, digits and `-`
- Name and venue: 1 to 120 characters
- Price: string like `"34.00"`, up to 7 digits before the point, up to 2 after; 0 allowed
- Seats on create: whole number 0 to 100,000. Add-seats per call: whole number 1 to 100,000
- Tickets: whole number, at least 1, at most the seats available
- Password: 8 to 128 characters. Email: valid, at most 254 characters
- Search text (`q`, `name`, `venue`): at most 100 characters
- Text fields reject NUL characters (422, never a database 500)

---

## 6. Business rules

| ID | Rule |
|---|---|
| BR-1 | Event codes are unique. Create or update with a taken code returns 409 `EVENT_CODE_TAKEN`. |
| BR-2 | Tickets must be a whole number from 1 up to the seats available. Otherwise rejected and seats do not change. |
| BR-3 | An event that has started cannot be booked. |
| BR-4 | A booking stores user, event, tickets, total price (price at booking time × tickets), booked-at, status. The total never changes afterwards. |
| BR-5 | Only the booking's owner can cancel it, and only before the event starts. |
| BR-6 | Cancelling marks it `cancelled` and returns its tickets to the seats. |
| BR-7 | A booking cannot be cancelled twice. Seats are never returned twice. |
| BR-8 | Only admins create, update, delete events and add seats. |
| BR-9 | The event list shows upcoming events only. |
| BR-10 | An event that has started cannot be updated or get more seats. A new start time must be in the future. |
| BR-11 | An event that has any booking cannot be deleted. |
| BR-12 | Updating an event never changes its seats. Only add-seats, booking and cancelling do. |

BR-10 to BR-12 are my interpretation of areas the Spec leaves silent. Each gets a decision-log entry.

**No overselling:** booking and cancelling change seats with a single atomic database statement, never read-then-write. The seat change and the booking record happen in one transaction.

---

## 7. API

Base path `/api`. JSON only. Protected routes need `Authorization: Bearer <token>`. Times are ISO-8601 with a timezone offset. Request bodies reject unknown fields. Money in requests and responses is a string with 2 places.

| # | Endpoint | Who | Body or query | Success |
|---|---|---|---|---|
| 1 | `POST /api/auth/register` | anyone | `email`, `password` | 201 user |
| 2 | `POST /api/auth/login` | anyone | `email`, `password` | 200 `access_token`, `token_type`, `expires_in`, `user` |
| 3 | `GET /api/events` | logged in | none | 200 `items` (upcoming only, by start time then id) |
| 4 | `GET /api/events/search` | logged in | `q`, `name`, `venue`, `category`, `date_from`, `date_to`, `price_min`, `price_max` (all optional) | 200 `items` |
| 5 | `POST /api/events` | admin | `code`, `name`, `venue`, `category`, `starts_at`, `price`, `seats_available` | 201 event |
| 6 | `PUT /api/events/{id}` | admin | `code`, `name`, `venue`, `category`, `starts_at`, `price` (all required, no seats) | 200 event |
| 7 | `DELETE /api/events/{id}` | admin | none | 204 |
| 8 | `POST /api/events/{id}/add-seats` | admin | `seats` | 200 event |
| 9 | `POST /api/events/{id}/book` | logged in | `tickets` | 201 booking |
| 10 | `GET /api/bookings/me` | logged in | none | 200 `items` (own bookings, newest first) |
| 11 | `POST /api/bookings/{id}/cancel` | logged in | none | 200 booking |
| 12 | `GET /api/health` | anyone | none | 200, or 503 if the database is unreachable |

**Shapes**
- User: `id`, `email`, `role`
- Event: `id`, `code`, `name`, `venue`, `category`, `starts_at`, `price`, `seats_available`
- Booking: `id`, `event` (`id`, `name`, `venue`, `starts_at`), `tickets`, `total_price`, `booked_at`, `status`

**Search behaviour**
- `q` matches name OR venue. `name` matches the name only. `venue` matches the venue only. All are case-insensitive "contains" matches, and `%`, `_` and `\` count as plain characters. The UI search box uses `q`.
- `category` must match exactly. `date_from`, `date_to`, `price_min`, `price_max` are inclusive.
- All filters combine with AND. `date_from` after `date_to`, or `price_min` above `price_max`, is a 422.
- Results are always upcoming events only. List (#3) is the same code as search with no filters.

**Other behaviour**
- `tickets` and `seats` must be real integers. Reject strings, booleans, null and `2.0`.
- Login treats the email case-insensitively. A wrong password and an unknown email give the same 401 and the same message.
- Someone else's booking returns 404 on cancel (admins too). This hides that it exists.
- Authorization reloads the user from the database each request, so role changes apply immediately.
- Check order for every endpoint: login (401), role (403), input (422), exists (404), state (409). The earliest failing check wins.
- If tickets are invalid, 422 comes before 404.

**Errors** always look like `{ "code": "...", "message": "...", "fields": [...] }`. `fields` appears for validation errors. `details.seats_available` appears for `INSUFFICIENT_SEATS`. Never include stack traces or internals.

| Code | HTTP | When |
|---|---|---|
| VALIDATION | 422 | Bad input |
| UNAUTHENTICATED | 401 | Missing, bad or expired token |
| INVALID_CREDENTIALS | 401 | Login failed |
| FORBIDDEN | 403 | Not an admin on an admin route |
| NOT_FOUND | 404 | Missing resource, or not your booking |
| EMAIL_TAKEN | 409 | Email already registered |
| EVENT_CODE_TAKEN | 409 | Event code already used |
| INSUFFICIENT_SEATS | 409 | Tickets exceed seats, including sold out |
| EVENT_STARTED | 409 | Event already started |
| ALREADY_CANCELLED | 409 | Booking already cancelled |
| HAS_BOOKINGS | 409 | Event with bookings cannot be deleted |
| SERVICE_UNAVAILABLE | 503 | Database unreachable |
| INTERNAL | 500 | Unexpected error, generic message |

Started takes priority over not enough seats when booking.

---

## 8. Security basics

- Passwords hashed with argon2id. Never logged, stored in plain text or returned.
- JWT: HS256 only, lifetime 60 minutes, `sub` and `exp` required. `JWT_SECRET` comes from the environment (at least 32 bytes); the app refuses to start without it.
- Role checks happen on the server. Hiding buttons is only cosmetic.
- Unknown request fields are rejected, so nobody can set their own `role`.
- Use the ORM or bound parameters only. Escape search wildcards.
- No secrets in the repository. `.env.example` holds placeholders only.
- CORS: no wildcard. Allowed origins come from `CORS_ALLOWED_ORIGINS` (empty by default).
- Frontend: no `dangerouslySetInnerHTML`. After login, only redirect to an internal path (starts with `/`, not `//`, no scheme).
- Containers run as a non-root user.

**Known gaps to state in the README:** no login rate limiting, tokens live in `localStorage`, logout does not invalidate the token, booking has no idempotency key, events with bookings can never be deleted.

---

## 9. Build plan (one stage at a time)

Each stage: red (failing tests, you approve) → green (smallest passing code) → refactor if needed. After each stage Codex stops, you test it by hand, then you commit and push.

### Backend

**Stage 0: Setup.** New repo, folders, tooling, docker compose with PostgreSQL, `make test` runs. First failing test is health.

**Stage 1: Foundation.**
- Unknown routes and validation errors use the error format
- Unexpected errors return 500 with a generic message
- Health returns 200, or 503 when the database is down
- Missing, short or placeholder `JWT_SECRET`, or missing `DATABASE_URL`, stops startup

**Stage 2: Auth.**
- Register creates a `user`, never returns the password hash; `role` in the body is rejected
- Duplicate email (case and spaces ignored) returns 409
- Bad email, short or long password, or NUL character returns 422
- Password is stored as an argon2id hash
- Login returns token and user; wrong password and unknown email give identical 401
- Bad signature, expired, `none` algorithm, missing `sub`, or deleted user returns 401
- Admin guard: anonymous 401, user 403, admin allowed

**Stage 3: Create event.**
- Admin creates an event (201). Anonymous 401, user 403
- Duplicate code, including different letter case, returns 409
- Code, name, venue, category, start time (past, naive or equal to now), price and seats are each validated (422); valid text is trimmed
- Price `"34.1"` is returned as `"34.10"`; `"0"` is accepted

**Stage 4: List and search.**
- List returns upcoming events only, ordered by start then id. An event starting exactly now is excluded; one second later is included. Sold-out events are included
- Anonymous gets 401
- `q`, `name`, `venue` behave as in section 7, including wildcard characters, blank values and the 100-character limit
- `category`, date range and price range filter correctly, reject bad values, and combine with AND
- No match returns 200 with an empty list
- List returns the same as search with no filters

**Stage 5: Update, delete, add seats.**
- Update: full replacement; own code allowed; another event's code returns 409; unknown or seat fields rejected; started event returns 409; moving the start to the past returns 422; existing booking totals do not change after a price change
- Delete: works with no bookings; any booking (even cancelled) returns 409 `HAS_BOOKINGS`
- Add seats: adds atomically; 0, negative, non-integer or over 100,000 returns 422; started event returns 409; a sold-out event becomes bookable again
- Anonymous 401, user 403, unknown event 404 on all of the above

**Stage 6: Book.**
- Success: 201, seats drop by `n`, booking stores everything in BR-4
- Total uses the price at booking time and exact decimals (0.10 × 3 = 0.30)
- Booking 1 ticket and booking exactly all remaining seats both work
- Tickets of 0, -1, 2.5, `"2"`, `true`, null or missing return 422, with seats and bookings unchanged
- Too many tickets returns 409 `INSUFFICIENT_SEATS`; a started event returns 409 `EVENT_STARTED`; starting exactly now is rejected and one second later is accepted
- Unknown event 404, anonymous 401, an admin can book, the same user may book the same event again

**Stage 7: Cancel and my bookings.**
- Owner cancels: 200, status `cancelled`, seats go back; released seats can be booked again
- Second cancel returns 409; another user or an admin who is not the owner gets 404; a started event returns 409 and nothing changes
- Cancel uses the event's current start time after an admin edit
- My bookings: only the caller's, all statuses, newest first, with event summary; a new user gets an empty list; anonymous 401

**Stage 8: Concurrency and schema.** Real PostgreSQL, at least 20 parallel requests each:
- Many bookings for k seats sell exactly k tickets, the rest get 409, seats never negative
- Two simultaneous cancels of one booking: one 200, one 409, seats returned once
- Simultaneous creates with one code: one 201, the rest 409, never 500
- Simultaneous add-seats add up correctly
- The database rejects invalid direct writes (negative seats, tickets below 1, bad status, role or category, duplicate code, orphan foreign key)
- Migrations build the schema from empty and match the models

**Stage 9: Command-line tools.**
- `create-admin --email ...` with the password from an environment variable or prompt (never an argument). No change if the admin exists; fails clearly if a normal user has that email
- `seed-demo` is safe to run twice, adds 8 to 10 upcoming events across all four categories (one nearly sold out, one sold out, one starting in about 10 minutes), a demo admin and a demo user, and one past event with a confirmed booking. It never runs by itself at startup

### Frontend

**Stage 10: Foundation.** Tailwind tokens from the Design, app shell, router with route guards, API client (token attached, errors parsed, 401 sends you back to login), auth storage, clock, date and money formatting, dialog component.
Tests: date and money formatting; filter-to-query conversion; safe redirect paths; auth storage and expiry; API client error handling; route guards; the "started" check.

**Stage 11: Login and register.** Tabs; validation errors; pending state locks submit; register logs in automatically; duplicate email and wrong password messages; network errors keep what was typed.

**Stage 12: Events screen.** Grouped by local day; loading, error with retry, empty and no-match states; filters (search text debounced 300 ms, category, dates, prices, clear); invalid ranges show an error and send no request; Book is disabled with text "Sold out" or "Started".

**Stage 13: Booking drawer.** Quantity 1 to seats left (typed values corrected), live total (display only), success view with the server's total; handles not-enough-seats, started, not found, network failure ("We couldn't confirm your booking. Check My bookings before trying again."); double-click sends one request.

**Stage 14: My bookings.** Upcoming versus past and cancelled; chips Confirmed, Completed, Cancelled; Cancel only when allowed, with a confirm dialog; handles already cancelled, started and network errors.

**Stage 15: Admin.** Table (cards on mobile); create and edit form (code, name, venue, category, date and time, price, seats on create only); add seats dialog; delete confirm; duplicate code shown under the code field; "has bookings" message on delete.

### Final stage

**Stage 16: Finish.** Dockerfiles, final compose, CI, test report, screenshots, README, decision log, `prompts/` check, secret scan, tag, submit. Deployment only if time remains.

---

## 10. Frontend rules

**Routes:** `/` goes to `/events`. `/login` (logged out only). `/events` and `/my-bookings` (logged in). `/admin` (admins only; others go to `/events` with "You don't have access to that page."). Anything else shows Not found. Logged-out visitors go to `/login` and return after signing in.

**Behavior**
- One auth object (`token`, `user`, `expiresAt`) kept in `localStorage`. An expired session is dropped on load.
- Each screen loads its own data and refetches on open. Requests time out after 15 seconds.
- Whether an event "has started" is re-checked every 30 seconds so Book flips to Started without a refresh.
- Dates use the browser timezone and a 24-hour clock. Price 0 shows "Free". Totals use whole minor units, never floats.
- Always show a clear state for loading, error, empty and no match.
- The server decides. If the client and server disagree on time, show the server's error and refetch.

**Accessibility (keep it simple):** visible labels, visible focus ring, native `<dialog>` that returns focus, errors announced in a live region, touch targets at least 44 px, no meaning by color alone, reduced motion respected, no horizontal scroll from 320 px wide. You check this by hand with the keyboard. No automated accessibility scans.

---

## 10A. UI extras (frontend only)

Rules. Build each extra inside the stage it belongs to, after that stage's required behavior is green. No new API, stored data or dependencies. Cut first if behind schedule. Messages use plain wording with no exclamation marks. Tests are limited to the four listed at the end.

**Stage 11 (login, register)**
- Show/hide password toggle (`aria-pressed`, resets to hidden when switching tabs).
- `autocomplete`: `new-password` on register, `current-password` on login, `email` on email.
- Static hints linked with `aria-describedby`: password "8 to 128 characters".
- Inputs are at least 16px.
- Document title "{Screen} — Almanac" per route. Focus moves to the h1 on navigation.

**Stage 12 (events)**
- Result count: "N upcoming" (or "N results" when filtered). No sold-out or low-seat summary counts.
- "Few seats left" tag on a row when 0 < `seats_available` <= `LOW_SEATS_THRESHOLD` (code constant, 10).
- Date shortcuts "Today" and "Next 7 days" fill the from and to inputs (today through today + 6, local time). They stay editable.
- Filters mirrored into the query string using replace, not push. Refresh and shared links restore them. Invalid URL values are ignored silently.
- Static (non-animated) loading placeholders with a visually hidden "Loading events" message.
- Refetch Events and My bookings when the tab becomes visible or the browser comes back online, if the last fetch was more than 60 seconds ago. Skip while a dialog is open.

**Stage 13 (booking drawer)**
- Plural-aware wording. Stepper buttons disabled at their bounds. Quantity field uses `inputmode="numeric"`.
- Refetch the events list after a successful booking.

**Stage 14 (my bookings)**
- "Cancel until {date and time, timezone}" line on each cancellable booking.
- Cancel dialog reads "Cancel {n} ticket(s) for {event name}? The seats go back on sale immediately." No mention of refunds (there are no payments).
- After cancelling, show "Booking cancelled. {n} seats returned." in the live region until the next action or navigation.

**Stage 15 (admin)**
- Event form and Add seats dialog ignore backdrop clicks. Escape and Cancel still close them, but neither works while a request is pending.
- Admin date and time input has `min` set to now (the server still validates). Price input uses `inputmode="decimal"`.
- Static hints: price "2 decimal places", code "letters, digits, hyphen".

**Tests (only these)**
- Filter URL round-trip, with an invalid value ignored.
- Focus or reconnect refetch respects the 60-second throttle.
- "Few seats left" tag derives from the list and the threshold.
- "Cancel until" line appears only on cancellable bookings.

**Decision-log entries:** low-seats threshold and label, "Next 7 days" instead of "This week", URL sync using replace, the 60-second refetch throttle, and how the backend reads `date_from` and `date_to` (calendar date in which timezone), so the Today shortcut is documented.

---

## 11. Design (from Stitch)

The UI/UX was designed in Stitch. Use its `code.html` files and `almanac_design_system.md` as a visual reference, rebuilt as React components. Do not copy the HTML, the Tailwind CDN script or the CDN icon font.

**Look:** calm, editorial ticket-programme style. Warm paper background, dark ink text, hairline borders, serif headings, mono labels, orange date stubs, 6px radius, a shadow only on the drawer.

**Main colors:** paper `#EEE9DF`, surface `#FAF8F4`, ink `#1B2632`, primary `#2C3B4D`, muted `#4B5663`, marigold `#FFB162` (only as a fill behind dark text), open `#1E6B52`, sold-out and error `#A35139`. Define each once in the Tailwind config.

**One contrast rule:** the light border color `#C9C1B1` is too faint for input and button borders. Use the muted color for those, and the light one only for decoration.

**Fonts:** Instrument Serif (headings), Figtree (body), JetBrains Mono (times, codes, references), self-hosted. Inline SVG icons.

**Where this PRD overrides the Design**
- Cancellation text: "You can cancel until the event starts." (not "2 hours before")
- No full-name field on register (the API has no such field)
- Show "N seats left" only, not "42 / 120" (the API has no capacity)
- Use the browser timezone and the configured currency, not hard-coded "GMT-08:00" and "$"
- Add the missing states: loading, error with retry, empty, not found, session expired, field errors
- Everything else follows the Design exactly: stats band (derived from API data only), "filling fast" tag, # column, copy-reference button, date presets with the Design's labels (in addition to real from/to and min/max price inputs), and the admin forms and Add seats dialog.

---

## 12. Configuration

Environment variables (all in `.env.example` with placeholders): `DATABASE_URL`, `JWT_SECRET`, `JWT_EXPIRES_MINUTES` (60), `ENVIRONMENT`, `CORS_ALLOWED_ORIGINS`, `LOG_LEVEL`. Frontend: `VITE_API_BASE_URL` (`/api`), `VITE_CURRENCY_CODE` (`INR`). Settings are validated once at startup.

---

## 13. Testing

- Tests come before the code they cover.
- Test behavior through public interfaces: HTTP for the backend, the rendered screen for the frontend.
- Backend tests use real PostgreSQL. No database mocks. Mock only the clock, the network at the frontend edge (MSW), and failures.
- Time-based tests use a fixed clock. Nothing sleeps.
- Test names read as behavior, for example `test_book_rejects_tickets_above_seats_available`.
- Backend coverage target: 90% overall, checked at the final stage. Frontend coverage is reported, not gated. Coverage is a floor, not proof of quality.
- Frontend flows are tested in depth only for money paths: auth, booking, cancelling and creating an event. Other screens get one happy path plus the main error.
- `docs/test-report.md` comes from real test output and is never hand-edited.
- UI is checked manually: all screens, keyboard only, and widths 320, 768, 1024 and 1440. Record a short checklist in the README.

---

## 14. Git and AI usage

**Workflow:** one branch per stage is fine. Merge without squashing so red and green stay visible. Do not rewrite pushed history.

**Stage routine:** Codex stops after red; you approve and commit. Codex writes green; you review the diff, run the app, and commit. Refactor (only if needed) is a separate commit.

**Commit format**
```
type(scope): short imperative summary (72 characters or fewer)

Why this change. If AI helped, what it did and what you changed.


Co-authored-by: Codex <noreply@openai.com>
```
- Types: `test` (red), `feat` or `fix` (green), `refactor`, `docs`, `chore`, `ci`, `build`.
- Two empty lines before the trailer.
- Codex goes on every AI-assisted commit. Add `Co-authored-by: Claude <noreply@anthropic.com>` only to commits where Claude contributed (such as the PRD). Stitch is mentioned in the body, not as a trailer.
- Group closely related rules into one red/green pair. Tests always come before the code. Total commits are not a target; around 60 is fine.

**AI tools:** Claude (PRD and Stitch prompts), Stitch (UI/UX design), Codex (implementation). Each gets a trailer where used, a README entry, and its sessions saved in `prompts/<tool>/<date>-<topic>.<ext>`, exactly as exported. Redact only credentials, personal information and local file paths.

**Your responsibilities:** approve every failing test set, read every diff and be able to explain it, write decision-log entries in your own words, and write the README prose and the "My AI Usage" reflection yourself.

**Honesty:** do not stage fake mistakes. Every README claim must be true of the final commit. Tag the submission `v1.0.0`.

---

## 15. Delivery

**Docker and CI (final stage unless a stage needs it sooner)**
- Backend image: multi-stage, non-root, health check on `/api/health`, runs migrations then the server.
- Frontend image: build with Node, serve with unprivileged nginx, SPA fallback to `index.html`, proxy `/api/` to the backend.
- Compose: `db` (health check, named volume), `backend`, `frontend`. Fails fast if `JWT_SECRET` or the database password is unset.
- Makefile targets: `up`, `down`, `seed`, `create-admin`, `test`, `lint`, `typecheck`, `test-report`.
- CI on pull requests and `main`: backend (ruff, mypy, migrations, pytest with coverage), frontend (ESLint, `tsc`, Vitest, build), Docker build. Dependency audits run but do not block.
- Deployment is optional and last. Do not link a deployment that has not passed a manual smoke test.

**Spec deliverables checklist**
- [ ] Public GitHub repo or a verified `git bundle`
- [ ] README: project explanation, setup (local and Docker), screenshots, "My AI Usage", assumptions, known gaps, demo credentials
- [ ] Test report from real output
- [ ] `prompts/` complete and unedited
- [ ] Co-author trailers on AI-assisted commits
- [ ] Fresh repository, first commit after you received the assessment
- [ ] Optional: live link

**Before submitting:** fresh clone works with `docker compose up --build` and `make test`; repo opens while logged out; no secrets in files, history or `prompts/`; CI green on `main`; submit the form well before the cutoff and keep a confirmation screenshot.

---

## 16. Schedule

Written Sat 2026-12-12. About 36 hours remain, roughly 20 to 24 focused hours.

| Target | By (Nepal time) |
|---|---|
| Stages 0 to 9, backend frozen | Sat 24:00 |
| Stages 10 to 15, frontend features done | Sun 14:00 |
| Stage 16, finish and submit | Sun 19:00 |
| Reserve (submission fixes only) | Sun 19:00 to 22:00 |

**If behind, cut in this order:** deployment, UI polish, `seed-demo` extras, admin screen polish.
**Never cut:** Spec requirements, red and green history, concurrency tests, security basics, "My AI Usage", `prompts/`, trailers.

---

## 17. Open items

| Item | Default |
|---|---|
| Docker and PostgreSQL work locally | Verify before Stage 0 |
| Where Codex saves history and how to export it | Verify before Stage 0 |
| Whether the Stitch session can be exported | Verify, otherwise document |
| Repository visibility | Public GitHub (so `prompts/` is public), or a bundle |
| Currency | INR, one config value |
| Non-owner cancel returns 404 (hides existence) rather than 403 | Keep 404, record in the decision log |
| BR-10 to BR-12 interpretations | Confirm and log |
| Eligibility (graduation year, on-site training) | Confirm with Incubyte if not done |
