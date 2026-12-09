# Frontend

The frontend is a Next.js App Router application under `src/app/`. The home page renders the client-side Kanban board. Its current board data lives in React state and is initialized from `src/lib/kanban.ts`; it is not yet connected to a backend or persistent storage.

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
- `npm run build` — build the frontend.
- `npm run lint` — run ESLint.
- `npm run test:unit` — run Vitest tests.
- `npm run test:e2e` — run Playwright tests; its configuration starts the Next.js development server.
- `npm run test:all` — run unit and end-to-end tests.

Use the repository-level Docker/FastAPI setup for checks that need to verify the production static frontend served by the backend.
