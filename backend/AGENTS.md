# Backend

The backend is a FastAPI application. `main.py` defines the application, serves the statically exported Next.js site at `/`, and provides health, authentication, and board endpoints. Locally, the static export is read from `frontend/out`; the Docker image copies it to `/app/static`.

`board.py` defines the validated board model and initial demo board; `database.py` initializes SQLite and handles transactional reads and writes. The database path is set by `DATABASE_PATH`, defaulting to `data/kanban.sqlite3` in the project root. Session tokens are held in memory and invalidated by logout or server restart. See `docs/DATABASE.md` for the data and API contract.

Python dependencies are declared in `pyproject.toml` and resolved with `uv`; the Docker image installs the locked production dependencies. Run `uv run python -m pytest -q` from `backend/` for the backend tests.