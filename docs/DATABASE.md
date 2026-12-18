# SQLite and API

SQLite stores accounts and private boards. `users` has an ID, unique username,
and salted scrypt password hash. `boards` has its own ID, owner ID, name,
validated board JSON, import flag, and revision. Foreign keys are enabled on
every connection. The board document conforms to the `board` definition in
[kanban.schema.json](./kanban.schema.json); fixed column identities and card
references are also validated by the backend.

On startup, an existing single-board database is migrated transactionally,
preserving each board, its import flag, and revision. The legacy `user` account
retains its password `password` until it is changed. Fresh databases also
create this demo account and board. Back up `data/kanban.sqlite3` before
upgrading. Data and passwords persist across restarts; sessions do not.

Each registered user starts with one empty board. Additional boards start
empty; each user must retain at least one board. Board and card changes are
atomic. Revision checks reject stale saves. A one-time browser storage import
is available only for an unmodified legacy/demo board; a failed import keeps
the browser data.

## Authentication

- `POST /api/auth/register` accepts a username (1-50 ASCII letters, digits,
  `_`, `-`, or `.`) and password (8-256 characters), creates an account and
  returns a bearer token. Duplicate usernames return `409`.
- `POST /api/auth/login` takes username and password and returns a bearer
  token. `expected_board_id` can be supplied when reauthenticating unsaved
  changes; login is rejected if the account does not own that board.
- `POST /api/auth/password` takes `current_password` and `new_password`;
  it invalidates the account's other sessions.
- `POST /api/auth/logout` invalidates the current token. Tokens expire after
  12 hours or backend restart and are stored in the browser's session storage.

## Boards

All endpoints require a bearer token and scope results to its owner. A board
belonging to another user is indistinguishable from a missing board (`404`).

- `GET /api/boards` lists board IDs and names.
- `POST /api/boards` creates a board from `{"name":"Project"}`.
- `PATCH /api/boards/{id}` renames a board; `DELETE /api/boards/{id}` deletes
  it and its cards, unless it is the user's last board (`409`).
- `GET /api/board` reads a board, its import flag, and revision. `PUT
  /api/board` accepts the full board JSON with `X-Board-Revision`; stale
  revisions return `409`. `POST /api/board/import` imports a board once.
- `POST /api/ai/chat` sends the selected board and conversation to OpenRouter;
  supported changes are validated and saved with revision checks.

For board and AI endpoints, `X-Board-Id` selects a board. Omitting it selects
the first board for compatibility with existing clients. The selected ID is
always checked against the authenticated user. Invalid input returns `422`;
unauthenticated requests return `401`.

The AI endpoint returns `503` for missing configuration, `502` for provider or
invalid AI responses, and `504` for provider timeouts. Its history is scoped
to the selected board in browser session storage.
