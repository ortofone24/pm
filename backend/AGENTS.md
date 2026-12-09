# Backend

The backend is a FastAPI application. `main.py` defines the application, serves the statically exported Next.js site at `/`, and exposes the health endpoint at `/api/health`. Locally, the static export is read from `frontend/out`; the Docker image copies it to `/app/static`.

Python dependencies are declared in `pyproject.toml` and resolved with `uv`; the Docker image installs the locked production dependencies. Run local backend commands from `backend/`.