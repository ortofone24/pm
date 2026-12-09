# Backend

The backend is a FastAPI application. `main.py` defines the application and serves the temporary static page from `static/` at `/`, with a health endpoint at `/api/health`.

Python dependencies are declared in `pyproject.toml` and resolved with `uv`; the Docker image installs the locked production dependencies. Run local backend commands from `backend/`.