# Frontend

The frontend is a Next.js App Router application under `src/app/`, statically exported to `out/` for FastAPI to serve. The home page supports account registration and sign-in, and loads the user's private boards from SQLite through the API.

## Existing structure

- `src/app/`: page entry point, root layout, global styles, and metadata.
- `src/components/`: board, column, card, drag preview, and new-card form components.
- `src/lib/kanban.ts`: board/card/column types, demo data, ID creation, and card movement logic.
- `src/**/*.test.ts(x)`: Vitest unit and component tests.
- `tests/`: Playwright browser tests.

Each board has five columns and supports renaming columns, adding/editing/removing cards, and dragging cards between or within columns. `SignInGate` stores the backend-issued token in `sessionStorage`; `BoardsWorkspace` manages board selection and accounts, while `BoardWorkspace` loads, imports, and saves the selected board, preserving unsaved changes on errors. The AI sidebar keeps conversation history per board and applies returned board updates.

## Commands

Run these from `frontend/`:

- `npm run dev` — start the Next.js development server.
- `npm run build` — produce the static site in `out/`.
- `npm run lint` — run ESLint.
- `npm run test:unit` — run Vitest tests.
- `npm run test:unit -- --coverage` — run the frontend coverage check.
- `npm run test:e2e` — run Playwright tests against the static build served by FastAPI with a temporary SQLite database.
- `npx playwright install chromium` — install the browser required for the first end-to-end test run.
- `PLAYWRIGHT_BASE_URL=http://127.0.0.1:8000 npm run test:e2e` — run browser tests against an already-running Docker app; use an isolated test instance because tests modify its board.
- `npm run test:all` — run unit and end-to-end tests.

Use the repository-level Docker/FastAPI setup for checks that need to verify the production static frontend served by the backend.
