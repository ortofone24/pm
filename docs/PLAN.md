# Project plan

## Approval gates

- The completed MVP restrictions on one hardcoded user and one board are superseded by the approved account and private multi-board expansion. The existing demo account and board are migrated without discarding data.
- Part 1 must be reviewed and approved before Part 2 begins.
- The database schema in Part 5 must be reviewed and approved before Part 6 begins.
- Keep the app local and simple: one Docker container and the specified OpenRouter model.
- Do not put the OpenRouter API key in frontend code or expose it in the built static files.
- The backend-issued sign-in token uses `sessionStorage` and is cleared by sign-out or rejected after a backend restart. Board data is stored in SQLite and persists independently of the browser session.

## Part 1: Plan

- [x] Expand this plan into implementation checklists, tests, and success criteria for every part.
- [x] Add `frontend/AGENTS.md` describing the current frontend and its test commands.
- [x] Have the user review and approve this plan before starting Part 2.

**Tests:** Documentation review; confirm the plan covers all requested parts and their validation.

**Success criteria:** The plan is actionable, the frontend guidance reflects the existing code, and the user has approved the plan.

## Part 2: Scaffolding

- [x] Add a Docker build and local run configuration for the app.
- [x] Create the FastAPI backend in `backend/`; use `uv` for Python dependency management in the container.
- [x] Configure the container to serve a temporary Hello World page at `/` and a simple test API endpoint.
- [x] Add start and stop scripts under `scripts/` for macOS, Windows, and Linux.
- [x] Keep the SQLite database in a persistent local/container data location and load `OPENROUTER_API_KEY` from the project-root `.env` at runtime.
- [x] Document the minimum build, start, stop, and smoke-test commands.

**Tests:** Build the Docker image; start the container; request `/` and the test API endpoint; stop the container using each platform's script where available.

**Success criteria:** The app starts locally in Docker, the temporary page and API endpoint respond, the database location persists across container restarts, and scripts report startup/shutdown failures rather than silently succeeding.

## Part 3: Add in Frontend

- [x] Configure Next.js to produce a static build that FastAPI can serve at `/`.
- [x] Serve the existing Kanban demo from the built frontend without changing its core board behavior.
- [x] Update end-to-end testing so it can exercise the app served by FastAPI, not only the Next.js development server.
- [x] Keep or update focused unit tests for board behavior and add integration coverage for the static-site/API serving setup.

**Tests:** Run frontend lint, unit tests, and production build; start the Docker app and run browser tests against it.

**Success criteria:** The built site loads at `/` through FastAPI, displays the five-column demo board, and retains current add, remove, rename, and drag-and-drop behavior.

## Part 4: Add a fake user sign-in experience

- [x] Add a sign-in screen that accepts only the MVP credentials `user` / `password`.
- [x] Show the board only after sign-in; provide a working sign-out action.
- [x] Decide and document the minimal session behavior that works with the static frontend and backend API before implementing it.
- [x] Preserve board changes across sign-out, sign-in, and reload within the same tab session.
- [x] Cover successful and unsuccessful sign-in, protected board visibility, and sign-out.

**Tests:** Frontend unit/component tests and browser tests for valid credentials, invalid credentials, signed-out access, logout, and board restoration during the same tab session.

**Success criteria:** The unauthenticated user sees the sign-in screen; the specified credentials reveal the board; incorrect credentials do not; sign-out returns to the sign-in screen without discarding the board's tab-session data.

## Part 5: Database modeling

- [x] Propose a JSON schema for users, a user's single board, its fixed/renamable columns, and cards.
- [x] Include ownership and ordering information needed to load a user's board and persist card moves.
- [x] Document the SQLite approach, database creation behavior, and proposed schema in `docs/`.
- [x] Present the proposal and obtain user approval before implementing the data model.

**Tests:** Validate the proposed JSON and review that it represents one board per user, ordered columns/cards, and the required card and column fields.

**Success criteria:** The schema proposal and database approach are documented and explicitly approved before Part 6 starts.

## Part 6: Backend

- [x] Implement the approved SQLite schema and create/initialize the database when it does not exist.
- [x] Add FastAPI routes to read and update the signed-in user's board.
- [x] Support the board changes required by the UI: rename columns, create/edit/delete cards, and move cards.
- [x] Keep board ownership enforced by the authenticated user; do not allow one user's requests to read or mutate another user's board.
- [x] Add focused backend tests for initialization, route behavior, persistence, invalid input, and user isolation.

**Tests:** Run the backend test suite against temporary SQLite databases, including a fresh-database case and requests scoped to different users.

**Success criteria:** A new database is initialized automatically; API changes persist; the board can be read and modified through the API; user data is isolated.

## Part 7: Frontend + Backend

- [x] Replace the frontend's in-memory-only board source with the backend API.
- [x] Persist board changes and load the signed-in user's board from the API.
- [x] Import an existing board from the current tab's `sessionStorage` once into a newly initialized server board without overwriting server changes.
- [x] Add UI support to edit a card's title and details.
- [x] Show clear loading and API error states without discarding local input or displaying success when a request fails.
- [x] Exercise the complete UI/API flow through the Docker-served application.

**Tests:** Run frontend unit tests and browser integration tests against the live local backend for load, rename, add/edit/delete, move, and reload persistence.

**Success criteria:** Board changes survive page reloads and container restarts; the UI reflects persisted API state and communicates API failures.

## Part 8: AI connectivity

- [x] Add a backend OpenRouter client using `openai/gpt-oss-120b`.
- [x] Read the key from `OPENROUTER_API_KEY` on the backend only; do not log or return the key.
- [x] Add a temporary backend connectivity path.
- [x] With a configured key, verify the connectivity path with a `2+2` request.
- [x] Test request construction and provider error handling without requiring a live key in the automated test suite.

**Tests:** Mocked backend tests pass; the manual live request returned `4`.

**Success criteria:** A configured backend can call the selected OpenRouter model; missing configuration/provider failures are reported clearly; the key remains server-side.

## Part 9: Structured AI board responses

- [x] Extend the AI request to include the current board JSON, the user's question, and conversation history.
- [x] Define and validate a structured response containing assistant text and an optional set of board changes.
- [x] Apply only valid, supported card/column operations and return the resulting board state to the caller.
- [x] Add tests for normal responses, no board changes, valid changes, malformed output, and provider errors.

**Tests:** Backend tests pass with mocked provider responses, including schema validation, malformed and unsupported changes, error responses, and persisted board-state assertions.

**Success criteria:** The endpoint returns the assistant response and optional validated board update; invalid or unsupported changes are not silently accepted.

## Part 10: AI chat sidebar

- [x] Add a sidebar chat interface to the board and connect it to the structured AI endpoint.
- [x] Send the conversation history with each question; the backend loads and includes the authenticated user's current board.
- [x] Display the assistant response and update the board automatically when a valid change is returned.
- [x] Cover chat submission, assistant response display, board refresh after changes, and error states.

**Tests:** Frontend unit tests (19), lint, and production build pass. A controlled browser session confirmed the reply and board update. The Playwright CLI suite could not launch because the matching Chromium binary is missing and installation stalled in this environment.

**Success criteria:** A user can chat from the board; the assistant responds; returned board changes appear without a manual page refresh; failures are visible and do not report false success.
