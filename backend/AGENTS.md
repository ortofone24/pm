# Backend

The backend is a FastAPI application. `main.py` configures the app, lifecycle, health check, and static frontend; `routes/` contains the authentication, board, and AI endpoints and shared request dependencies. Locally, the static export is read from `frontend/out`; the Docker image copies it to `/app/static`.

`board.py` defines the validated board model and initial demo board; `database.py` initializes and migrates SQLite and handles transactional account and board reads and writes. The database path is set by `DATABASE_PATH`, defaulting to `data/kanban.sqlite3` in the project root. Session tokens are held in memory and expire after 12 hours or on logout or server restart. See `docs/DATABASE.md` for the data and API contract.

Python dependencies are declared in `pyproject.toml` and resolved with `uv`; the Docker image installs the locked production dependencies. Run `uv run pytest -q --cov` from `backend/` for the backend tests and coverage check.