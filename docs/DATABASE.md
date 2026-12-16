# SQLite and Kanban data proposal

Status: implemented.

## Storage model

SQLite stores user identities and boards in two tables:

| Table | Columns and constraints |
| --- | --- |
| `users` | `id INTEGER PRIMARY KEY`, `username TEXT NOT NULL UNIQUE` |
| `boards` | `user_id INTEGER PRIMARY KEY REFERENCES users(id)`, `board_json TEXT NOT NULL CHECK (json_valid(board_json))`, `import_available INTEGER NOT NULL DEFAULT 1 CHECK (import_available IN (0, 1))`, `revision INTEGER NOT NULL DEFAULT 0` |

`boards.user_id` is both the owner reference and primary key, allowing at most one board per user. Each user gets one board on creation. SQLite foreign keys must be enabled for every connection. The MVP has the hardcoded account `user`; passwords are not stored in these tables.

The JSON document in `board_json` conforms to the `board` definition in [kanban.schema.json](./kanban.schema.json). The schema's top-level `user` and `board` illustrate the complete data model; the user is stored as a row, not embedded in `board_json`. The shape matches the existing frontend:

```json
{
  "user": { "id": 1, "username": "user" },
  "board": {
    "columns": [
      { "id": "col-backlog", "title": "Backlog", "cardIds": ["card-1"] },
      { "id": "col-discovery", "title": "Discovery", "cardIds": [] },
      { "id": "col-progress", "title": "In Progress", "cardIds": [] },
      { "id": "col-review", "title": "Review", "cardIds": [] },
      { "id": "col-done", "title": "Done", "cardIds": [] }
    ],
    "cards": {
      "card-1": {
        "id": "card-1",
        "title": "Example task",
        "details": "Example details"
      }
    }
  }
}
```

The column array defines column order; each `cardIds` array defines card order in its column. The backend must also validate invariants that JSON Schema alone does not enforce:

- Column IDs are unique and the existing five columns cannot be added, removed, or reordered; only their titles may change.
- Every card map key equals its card's `id`. Every card ID appears exactly once across all columns, and every referenced ID exists in `cards`.
- Card titles contain non-whitespace text. Column titles may be empty, matching the current UI.

The backend validates the whole board before saving it. A change to a board, including a card move, is written atomically in one SQLite transaction. Invalid input or database errors are reported, not silently replaced with a fresh board.

## Initialization and lifetime

- `DATABASE_PATH` points to `/app/data/kanban.sqlite3` in Docker; `data/` is mounted from the project root and survives container replacement.
- On backend startup, create the database and tables if absent; initialize the `user` account and its board with the existing five-column demo only if they do not already exist. Repeated starts must not overwrite data; initialization is transactional.
- If an existing database cannot be read or initialized, report the error rather than resetting it.
- Existing databases gain the `revision` column at startup without changing their board contents.
- Board data survives reload, sign-out, browser and container restarts. A new browser tab can load the same server-side board after signing in.
- A board in the current tab's `sessionStorage` is automatically imported once after sign-in into a newly initialized server board. Keep the existing tab open until that transition: the server cannot access another tab's session storage.
- `import_available` allows this import only before the server-side board has been changed. Import checks the flag, validates and writes the board, and clears the flag in one transaction. Any normal board modification also clears the flag in its transaction, so an import cannot overwrite later server changes. A failed import leaves the browser data intact and reports the error.

## Authentication and ownership

The backend authenticates the hardcoded account and resolves the owner from a server-verified session, never from a client-supplied user ID. Board queries and mutations are scoped to that owner. Sessions expire after 12 hours or on logout/backend restart. The database structure supports multiple users later, but the MVP does not add user registration or multi-user login.

## Backend API

- `POST /api/auth/login` takes `{"username":"user","password":"password"}` and returns an `access_token` and `token_type` of `bearer`. Send the token as `Authorization: Bearer <token>` on subsequent requests.
- `POST /api/auth/logout` invalidates that token. Tokens are held only in server memory and expire after 12 hours, on logout, or backend restart; restarting does not erase the board.
- `GET /api/board` returns `{"board": {...}, "import_available": true, "revision": 0}` for the authenticated user. `PUT /api/board` accepts the complete board JSON and requires the current revision in `X-Board-Revision`; it returns the incremented revision after saving.
- `POST /api/board/import` accepts the complete board JSON for the one-time browser import and returns the saved board and revision. Import is unavailable after a successful import or normal board change.
- `POST /api/ai/chat` accepts a question up to 2,000 characters and at most 10 history messages of up to 4,000 characters each; `history` may be omitted. The board and conversation are sent to OpenRouter. The response includes the new revision when board changes are saved. AI may rename columns and create, edit, or move cards; deletion remains a manual action.
- Unauthenticated requests receive `401`, invalid data receives `422`, a stale revision, changed column identity/order, or unavailable import receives `409`. No user ID can be supplied to select another user's board.
- AI requests return `503` when `OPENROUTER_API_KEY` is not configured, `502` for provider or invalid AI responses, and `504` when OpenRouter times out.

The frontend uses these endpoints, sends changes sequentially, and keeps unsaved changes visible with a retry option on failure. Stale edits in another tab or an AI request return `409`; reload the server board before continuing.

Run backend tests from `backend/` with `uv run pytest -q`. They use temporary databases and cover initialization, repeated startup, validation, ordered updates, rollback, persistence, authentication, user isolation, and competing imports.
