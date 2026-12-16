# Repository code review

Reviewed 16 December 2026 against commit `69931fa` and the requirements in [PLAN.md](PLAN.md). Scope covered the tracked Next.js frontend, FastAPI API, SQLite storage and import, authentication, OpenRouter integration, Docker build, launch scripts, tests, lockfiles, configuration, and documentation. The local, single-user deployment and demo credentials are part of the MVP.

The highest-priority finding is a confirmed data-loss bug. An AI request can overwrite a successful manual save from another tab, even when the two changes affect different cards. Address stale writes before relying on the app for project data.

## P1 · Data integrity

### 1. Reject stale manual and AI writes

The AI route reads a board, waits for OpenRouter, applies operations to its original snapshot, and saves the entire document. Inside the SQLite transaction, `save_board` checks column IDs and the import flag but has no check for a newer board version. The manual PUT route has the same last-write-wins behavior for stale tabs and retries. In an isolated API check, a manual title edit returned 200 while an AI request was pending. The AI then moved a different card and returned 200. A fresh GET showed the move and the original title. See [AI route](../backend/main.py#L124), [manual route](../backend/main.py#L104), [SQLite write](../backend/database.py#L78), and [documented tab behavior](DATABASE.md#L71).

**Action.** Store a revision per board, return it on reads and writes, and compare it inside the same transaction that writes a new revision. Preserve existing boards via a migration. Return 409 on a mismatch. Preserve the user's pending edit or chat question and give them a way to reload the current board before retrying. Keep the provider call outside the SQLite write transaction. Test AI versus manual saves, two manual saves, and a retry after reauthentication.

## P2 · User-facing behavior and release reliability

### 2. Preserve unsaved form drafts and chat text

An AI update increments `boardRevision`, which remounts the entire Kanban board and destroys local state in open add/edit forms, even when the response changes an unrelated card. A chat 401 clears the session and unmounts the workspace, losing the question and conversation. The manual save path already keeps pending changes through reauthentication. See [workspace](../frontend/src/components/BoardWorkspace.tsx#L132), [board key](../frontend/src/components/BoardWorkspace.tsx#L230), [add draft](../frontend/src/components/NewCardForm.tsx#L9), [edit draft](../frontend/src/components/KanbanCard.tsx#L13), and [chat error handling](../frontend/src/components/AIChatSidebar.tsx#L47).

**Action.** Apply AI results without remounting unrelated forms. Preserve active drafts when their target changes and show a conflict if the target was deleted or edited. Retain the chat text through reauthentication and allow an explicit retry. Test both paths with unsent text.

### 3. Require explicit approval for AI deletions

Card deletion is advertised to the model, and every valid returned delete operation is committed immediately. The schema checks operation shape and card identity. It has no signal that the user approved the deletion. An incorrect model response can therefore remove cards permanently. See [AI operation definitions and prompt](../backend/ai.py#L66), [deletion handling](../backend/ai.py#L200), and [automatic commit](../backend/main.py#L134).

**Action.** Present the cards proposed for deletion and commit only after the user confirms the batch against the current board revision. Keep create, edit, and move available through the existing chat flow. Test that a proposed deletion leaves storage unchanged until confirmation.

### 4. Bound AI latency and request size

The OpenRouter client inherits the installed SDK's 600-second default timeout and two retries. The frontend makes the board inert and disables sign-out for the duration. Every request sends the full board and all conversation turns, and the request model has no length or count limits. Long sessions can eventually produce requests that are too large for the provider. See [OpenRouter client](../backend/openrouter.py#L17), [request schema](../backend/ai.py#L11), [prompt construction](../backend/ai.py#L111), and [workspace lock](../frontend/src/components/BoardWorkspace.tsx#L230).

**Action.** Set an explicit interactive timeout and retry budget, cap the conversation context and question size, and surface oversized context and timed-out requests with actionable messages. Preserve the question and restore board interaction. Test these cases with a mocked provider.

### 5. Make the static build independent of Google Fonts and update Next.js

The Docker build runs `next build`, which fetches Manrope and Space Grotesk from Google. The restricted build failed on those two downloads. The pinned Next.js 16.1.6 is also in the affected range of a maintainer advisory for Turbopack's `next/font/google` certificate trust. This applies to the build path used here. See [Docker build](../Dockerfile#L1), [font configuration](../frontend/src/app/layout.tsx#L1), [dependency pins](../frontend/package.json#L16), [Next.js font documentation](https://nextjs.org/docs/app/api-reference/components/font), and [maintainer advisory](https://github.com/vercel/next.js/security/advisories/GHSA-ccxq-p9j9-rxm5).

**Action.** Use trusted, licensed local font files with `next/font/local` or the existing system fallbacks. Upgrade Next.js and its ESLint configuration to a supported patched release, refresh the lockfile, and check the remaining lockfile advisories for applicability. Verify the frontend build after dependency installation with Google Fonts access disabled.

### 6. Isolate browser-test data and wait for saves

Playwright allocates one database per run and reuses it across tests. The import test requires an untouched board, and the drag test requires the seed card in Backlog. The external-server command and any retry reuse previously persisted state. The rename test also reloads immediately after filling the input, without waiting for the asynchronous PUT. The AI browser test fulfills a synthetic API response, so it only covers the browser side of the contract. See [Playwright config](../frontend/playwright.config.ts#L6), [import and rename specs](../frontend/tests/kanban.spec.ts#L12), [mocked AI spec](../frontend/tests/kanban.spec.ts#L82), and [move spec](../frontend/tests/kanban.spec.ts#L134).

**Action.** Give stateful tests reproducible fixtures, use a pristine isolated database for the import scenario, and await save completion before reload. Run a real browser-to-FastAPI chat test with a mock at the provider boundary and assert the resulting board after reload. Verify a repeated run and an individual retry.

### 7. Make card movement keyboard operable

The board replaces the default sensor list with a pointer-only sensor. The card still receives sortable role and focus attributes, but keyboard users have no way to initiate or complete a move. Column title fields also suppress their outline without a visible replacement. See [sensor configuration](../frontend/src/components/KanbanBoard.tsx#L42), [card attributes](../frontend/src/components/KanbanCard.tsx#L33), and [column title input](../frontend/src/components/KanbanColumn.tsx#L44).

**Action.** Add a keyboard move path using dnd-kit's keyboard sensor and an accessible drag handle, or explicit move controls. Restore visible focus and give the creation form fields persistent labels. Verify that a keyboard-only user can move a card between columns, reload, and confirm the move.

### 8. Recover cleanly when loading or importing a board fails

The workspace returns a separate error screen with no sign-out action. An ambiguous import result can also leave the fallback `serverBoard` pointing to the snapshot fetched before import. If the import committed but the response failed, choosing “Use server board instead” can display stale data and a subsequent edit can overwrite the imported board. See [load and import handling](../frontend/src/components/BoardWorkspace.tsx#L44) and [error screen](../frontend/src/components/BoardWorkspace.tsx#L155).

**Action.** Keep sign-out available during loading and error recovery. Re-fetch the persisted board before using the fallback and retain legacy data until import success is established. Test an import that commits followed by a failed response.

## P3 · Operations and maintainability

### 9. Distinguish an unavailable Docker engine from an absent container

The Unix stop script treats every failed Docker inspect as a successful no-op. The Windows script has the same broad check, although Windows PowerShell raised a native stderr error and exited 1 when checked here with Docker Desktop unavailable. The Unix start loop also has a retry count without a per-request timeout. Both start scripts return early for an existing running container without checking readiness. See [Unix stop](../scripts/stop-unix.sh#L4), [Windows stop](../scripts/stop-windows.ps1#L3), [Unix start](../scripts/start-unix.sh#L12), and [Windows start](../scripts/start-windows.ps1#L10).

**Action.** Check Docker availability separately, treat an absent container as a no-op, surface Docker errors consistently, and give the Unix health probe a per-request timeout. Check health before reporting an already-running container as ready. Exercise both scripts with a stopped daemon, an absent container, and an unready container.

### 10. Tighten Docker context and generated-file hygiene

Docker ignores the root `.env` and `data/`, and passes the key at runtime. It copies whole frontend and backend trees, while the ignore file does not cover nested dotenv files, `backend/.venv`, or test output. The frontend gitignore already recognises `.env*`, so a developer can have a local frontend env file excluded from Git but included in the Docker build. Playwright's last-run result is tracked. See [Dockerfile](../Dockerfile#L3), [Docker ignore rules](../.dockerignore#L1), [frontend ignore rules](../frontend/.gitignore#L13), and [tracked test result](../frontend/test-results/.last-run.json).

**Action.** Restrict Docker COPY inputs or exclude nested env files, Python environments and caches, and test output. Ignore Playwright output and remove the generated result from version control. Verify that a build from a populated checkout excludes local configuration and test artifacts.

### 11. Align local development instructions with the API

The frontend README advertises `npm run dev` as the run command, but the client calls same-origin `/api` paths and the Next.js config supplies no proxy. The `start` script invokes `next start` although the project is configured for static export. The normal Docker/FastAPI path is documented separately. See [frontend README](../frontend/README.md#L3), [API client](../frontend/src/lib/api.ts#L45), [package scripts](../frontend/package.json#L5), [export configuration](../frontend/next.config.ts#L3), and [local development guide](LOCAL-DEV.md#L1).

**Action.** Point the frontend README to the working Docker/FastAPI workflow and remove the unsupported start script. Document a backend-coupled development command only if live frontend editing is needed. Mention beside the AI sidebar that sending a message sends board content and conversation history to OpenRouter, as already described in the API documentation. See [sidebar copy](../frontend/src/components/AIChatSidebar.tsx#L75) and [data contract](DATABASE.md#L67).

## Validation

- **Backend:** 30 tests passed with the existing Python 3.15 virtual environment and a fresh temporary test directory. This covered authentication, user scoping, initialization, persistence, board validation, competing imports, and mocked OpenRouter responses. The separate stale-write check reproduced finding 1.
- **Frontend:** 19 unit/component tests passed and ESLint passed.
- **Production export:** `npm run build` passed when allowed to reach Google Fonts. The restricted attempt failed on those downloads.
- **Browser:** All six Playwright specs passed against the static export served by an isolated FastAPI instance with a fresh SQLite database. The run used installed Google Chrome because the matching managed Chromium executable was missing. The AI browser spec used its existing route mock.
- **Unix scripts:** Git Bash syntax checks passed for both scripts. Docker Desktop's Linux engine was unavailable, so the container build, startup, shutdown, and restart persistence were outside runtime verification. Live OpenRouter was outside this review. Provider checks used mocks.
