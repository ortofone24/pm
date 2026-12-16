# Code review (Claude)

Scope: the whole repository at commit `69931fa` (working tree clean apart from the untracked [code_review.md](code_review.md)): FastAPI backend, SQLite storage, OpenRouter integration, Next.js frontend, Docker build, scripts, tests, and docs. Judged against [PLAN.md](PLAN.md) and the "keep it simple" standard in [AGENTS.md](../AGENTS.md). The hardcoded `user` / `password` login and local-only deployment are accepted MVP constraints and are not counted as defects.

## Summary

The code is small, readable, and well covered for its size. The backend validates the board strictly (Pydantic `strict`, `extra="forbid"`, one-card-one-column invariant), writes inside `BEGIN IMMEDIATE`, and treats AI output as untrusted. Remediation has addressed all High and Medium findings below: stale writes are rejected by board revision, request sizes and session lifetime are bounded, AI deletion is no longer supported, provider calls are bounded, and the frontend, Docker, scripts, docs, and dependency checks have been updated.

## Verification performed

| Check | Result |
| --- | --- |
| `uv run --frozen pytest -q` (backend) | 45 passed |
| `npm run test:unit` (frontend) | 23 passed |
| `npx eslint src tests` | No findings |
| `npm run build` (Next.js static export) | Passed, including TypeScript checks |
| `npx playwright test` (system Chrome) | 8 passed |
| `npm audit` | 0 vulnerabilities |
| PowerShell script syntax checks | Passed |
| Docker startup and persistence (Windows) | Passed with a copy of the existing database and the built image |
| Fresh Docker build, live OpenRouter, Unix shell syntax | Not reverified; provider calls are mocked |

Findings overlap in places with [code_review.md](code_review.md). Overlaps are marked "also in code_review.md"; the rest are additional.

## High priority

### 1. Lost updates between manual saves and AI changes (resolved; also in code_review.md)

`ai_chat` in [main.py](../backend/main.py) reads the board, waits for OpenRouter (up to minutes), applies changes to that snapshot, then `save_board` in [database.py](../backend/database.py) overwrites the whole document. `save_board` only checks column IDs and the import flag. A manual edit made in another tab, or a retried PUT, during that window is silently discarded. Two tabs have the same last-write-wins problem.

Actions:
- Add an integer `revision` column to `boards`; return it in `BoardResponse`; require it on PUT and on the AI save (the revision read before the provider call). Import remains protected by `import_available` in the same SQLite transaction.
- Compare and increment inside the existing `BEGIN IMMEDIATE` transaction; return 409 on mismatch.
- In the frontend, on 409 reload the board and tell the user. Add a migration for existing databases (`ALTER TABLE ... ADD COLUMN revision INTEGER NOT NULL DEFAULT 0`).
- Tests: stale PUT, stale AI save, and two sequential saves.

### 2. No limits on input size or lifetime of server state (resolved)

- [board.py](../backend/board.py): `Card.title`, `Card.details`, `Column.title`, and the number of cards have no maximum. [ai.py](../backend/ai.py): `question` and `history` are unbounded. FastAPI/uvicorn impose no body limit. A single request can store a very large board that is then re-sent in full to the provider on every chat turn.
- `app.state.sessions` in [main.py](../backend/main.py) grows with every login and never expires. Tokens are only removed by logout or restart.
- `/api/auth/login` has no throttling. The container publishes on `127.0.0.1` only, so this is low risk today, but the password is public.

Actions:
- Add `max_length` to titles, details, question, and message content; cap history length and card count (implemented caps: title 200, details 2,000, question 2,000, history 10 messages).
- Store a creation time with each token and reject tokens older than a fixed lifetime; prune on login.
- Optional: a small fixed delay or counter on failed logins. Do not build more than that.

### 3. AI can delete cards with no confirmation (resolved; also in code_review.md)

`DeleteCard` is advertised in `SYSTEM_PROMPT` and any valid operation is saved immediately. Card text is placed in the prompt as data, so a card containing instructions can influence the model. The "data, not instructions" prompt line is a mitigation, not a guarantee.

Actions: either drop `delete_card` from the AI operation set (simplest, and the PLAN only requires create, edit, and move), or return the proposed deletions and require a user confirmation before saving.

## Medium priority

### 4. OpenRouter calls: long timeout, blocking worker, silent retries (resolved)

[openrouter.py](../backend/openrouter.py) builds `OpenAI(...)` with the SDK default timeout (600 s) and default retries. The endpoint is a sync `def`, so each pending call occupies one threadpool worker, and the UI is made `inert` for the whole duration ([BoardWorkspace.tsx](../frontend/src/components/BoardWorkspace.tsx)). Also, a new client is created per call.

Actions: pass `timeout=` (for example 60 s) and `max_retries=1`; map `APITimeoutError` to a clear 504 message; keep one module-level client or leave as is if you prefer simplicity.

### 5. Unhandled 500s and silent static misconfiguration (resolved)

- `get_board`, `find_user`, and `save_board` raise `RuntimeError` for a missing user or board, which becomes a bare 500. Acceptable for an impossible state, but a corrupt `board_json` raises a Pydantic `ValidationError` on every request with no useful message.
- `StaticFiles(..., check_dir=False)` in [main.py](../backend/main.py) means a missing frontend build serves 404 for `/` with no startup warning, and unknown `/api/*` paths fall through to the static handler.

Actions: log a clear error at startup if the static directory is missing (or drop `check_dir=False` in production and keep it only for tests); register a catch-all `/api/{path}` 404 JSON route or accept the current behavior and document it.

### 6. Frontend dependencies and font fetch (resolved; also in code_review.md)

- `npm audit --omit=dev` reports 7 advisories. Next.js `16.1.6` accounts for the critical one and most of the high ones (rewrites smuggling, Server Actions CSRF, image optimizer, RSC DoS). The app is a static export served by FastAPI, so most of these code paths are not reachable at runtime, but the pinned version is still behind. `nanoid` and `source-map-js` are transitive.
- [layout.tsx](../frontend/src/app/layout.tsx) uses `next/font/google`, so `npm run build` (and the Docker build) needs internet access to Google at build time.

Actions: bump `next` and `eslint-config-next` to the latest patched release, run `npm audit fix` for the transitive ones, and rerun the unit and Playwright tests. Switch to `next/font/local` (or system fonts) so the build is hermetic.

### 7. Backend tests cannot be run with `uv run pytest` (resolved)

Tests import `main`, `ai`, and `openrouter` as top-level modules, but there is no `pythonpath` setting. `uv run pytest` fails at collection; only `python -m pytest` (which adds the current directory) works. Nothing in [LOCAL-DEV.md](LOCAL-DEV.md) documents the working command.

Actions: add `[tool.pytest.ini_options]` with `pythonpath = ["."]` and `testpaths = ["tests"]` to [pyproject.toml](../backend/pyproject.toml), and document `uv run pytest` in LOCAL-DEV.md.

### 8. Keyboard and accessibility gaps (resolved; also in code_review.md)

[KanbanBoard.tsx](../frontend/src/components/KanbanBoard.tsx) registers only `PointerSensor`, so cards cannot be moved by keyboard even though `useSortable` adds `tabIndex` and role attributes. Add `KeyboardSensor` with `sortableKeyboardCoordinates`. Also check focus-visible styling on column title inputs and that the new-card inputs have labels (they use placeholders only in [NewCardForm.tsx](../frontend/src/components/NewCardForm.tsx)).

### 9. Docker image hardening (partially resolved)

[Dockerfile](../Dockerfile) runs as root, has no `HEALTHCHECK`, and copies `backend/` and `frontend/` wholesale. [.dockerignore](../.dockerignore) lists `.env` and `.venv` only at the root, so `backend/.venv`, `backend/tests`, `backend/__pycache__`, `frontend/.env*`, and `frontend/test-results` can enter the build context or image (`frontend/node_modules` and `.next`/`out` are excluded).

Actions: add `USER` for a non-root account (ensure the bind-mounted `data` directory stays writable, which needs care on Linux hosts), add `HEALTHCHECK` using `/api/health`, and extend `.dockerignore` with `**/.env*`, `**/.venv`, `**/__pycache__`, `frontend/test-results`, and `backend/tests`.

The image defaults to a non-root user and the Unix script uses the host UID and GID. The Windows script runs as root because Docker Desktop presents existing bind-mounted database files as root-owned and non-writable by UID 1000. The Docker startup, migration, and persistence were verified on a copy of the existing database.

## Low priority

### 10. Data and validation consistency

- Column titles may be empty: `Column.title: str` in [board.py](../backend/board.py), and the AI `RenameColumn.title` has no pattern. Cards require a non-blank title, so use the same `Field(pattern=r"\S")` for columns.
- Adding a card with empty details stores `"No details yet."`, while editing a card to empty details stores `""` ([KanbanBoard.tsx](../frontend/src/components/KanbanBoard.tsx)). Pick one behavior.
- The seed board exists three times: `INITIAL_BOARD` in [board.py](../backend/board.py), `initialData` in [kanban.ts](../frontend/src/lib/kanban.ts), and [kanban.schema.json](kanban.schema.json) (schema only). The frontend copy is used only by tests and the component default. Keep it to tests or remove the default to avoid drift.
- `createId` in [kanban.ts](../frontend/src/lib/kanban.ts) uses `Math.random()`; `crypto.randomUUID()` is simpler and collision-free.
- Manual card removal is immediate with no undo or confirmation.
- Move/create in `apply_board_changes` ([ai.py](../backend/ai.py)) is correct, but the three repeated `next(... column ...)` lookups could be one helper.

### 11. Repository hygiene (also in code_review.md)

- `frontend/test-results/.last-run.json` and `.vscode/settings.json` are tracked. Ignore `frontend/test-results/` and `git rm --cached` the file.
- Session state in memory means the server must run with a single uvicorn worker; note this in [LOCAL-DEV.md](LOCAL-DEV.md) or the Dockerfile so nobody adds `--workers`.

### 12. Scripts (also in code_review.md)

[stop-unix.sh](../scripts/stop-unix.sh) and [stop-windows.ps1](../scripts/stop-windows.ps1) treat any failure of `docker container inspect` as "not running", which hides a stopped Docker daemon. [start-unix.sh](../scripts/start-unix.sh) uses `curl` without `--max-time`. Both start scripts report an already-running container as ready without a health check.

### 13. Docs

[code_review.md](code_review.md) is untracked and covers much of the same ground. Decide which review to keep, or merge them, so the docs folder has one source of truth. The frontend README still describes `npm run dev`, which cannot reach the API (no proxy; same-origin `/api` calls).

## Action checklist

Order suggested by risk per effort:

1. [x] Add limits to board, AI request, and message fields (finding 2).
2. [x] Remove `delete_card` from AI operations (finding 3).
3. [x] Add board revision, conflict handling, and reload (finding 1).
4. [x] Set OpenRouter timeout/retry limits and return 504 on timeout (finding 4).
5. [x] Add session expiry and pruning (finding 2).
6. [x] Configure pytest and document the test command (finding 7).
7. [x] Upgrade dependencies, obtain a clean audit, and use local fonts (finding 6).
8. [x] Add keyboard movement controls, focus styling, and field labels (finding 8).
9. [x] Harden Dockerfile and `.dockerignore` (finding 9).
10. [ ] Lower-priority consistency and data-model cleanup (finding 10).
11. [x] Untrack generated Playwright output and fix script error handling; the pre-existing untracked review document was left untouched (findings 11 to 13).
