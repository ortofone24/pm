# Frontend

The frontend is a Next.js App Router application under `src/app/`, statically exported to `out/` for FastAPI to serve. The home page renders the client-side Kanban board. Its current board data lives in React state and is initialized from `src/lib/kanban.ts`; it is not yet connected to a backend or persistent storage.

## Existing structure

- `src/app/`: page entry point, root layout, global styles, and metadata.
- `src/components/`: board, column, card, drag preview, and new-card form components.
- `src/lib/kanban.ts`: board/card/column types, demo data, ID creation, and card movement logic.
- `src/**/*.test.ts(x)`: Vitest unit and component tests.
- `tests/`: Playwright browser tests.

The demo has five columns and supports renaming columns, adding/removing cards, and dragging cards between or within columns. Sign-in, API integration, persistence, card editing, and AI chat are not implemented yet.

## Commands

Run these from `frontend/`:

- `npm run dev` — start the Next.js development server.
- `npm run build` — produce the static site in `out/`.
- `npm run lint` — run ESLint.
- `npm run test:unit` — run Vitest tests.
- `npm run test:e2e` — run Playwright tests against the static build served by FastAPI; the config builds the site and starts the backend.
- `npx playwright install chromium` — install the browser required for the first end-to-end test run.
- `PLAYWRIGHT_BASE_URL=http://127.0.0.1:8000 npm run test:e2e` — run browser tests against an already-running Docker app instead of starting a local server.
- `npm run test:all` — run unit and end-to-end tests.

Use the repository-level Docker/FastAPI setup for checks that need to verify the production static frontend served by the backend.
