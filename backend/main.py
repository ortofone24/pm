import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles

from database import initialize_database
from routes import auth, board, chat

logger = logging.getLogger("uvicorn.error")


def create_app(database_path: Path | None = None, static_dir: Path | None = None) -> FastAPI:
    db_path = database_path or Path(
        os.environ.get(
            "DATABASE_PATH",
            Path(__file__).parent.parent / "data" / "kanban.sqlite3",
        )
    )
    frontend = static_dir or Path(
        os.environ.get(
            "STATIC_DIR",
            Path(__file__).parent.parent / "frontend" / "out",
        )
    )

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        initialize_database(db_path)
        app.state.sessions = {}
        yield
        app.state.sessions.clear()

    app = FastAPI(title="Project Management MVP", lifespan=lifespan)
    app.state.database_path = db_path

    @app.get("/api/health")
    def health_check() -> dict[str, str]:
        return {"status": "ok"}

    app.include_router(auth.router)
    app.include_router(board.router)
    app.include_router(chat.router)

    @app.api_route("/api/{path:path}", methods=["GET", "POST", "PUT", "DELETE", "PATCH"])
    def unknown_api_route(path: str) -> None:
        raise HTTPException(status_code=404, detail="Not found.")

    if not frontend.is_dir():
        logger.warning("Static frontend directory %s does not exist.", frontend)
    app.mount(
        "/", StaticFiles(directory=frontend, html=True, check_dir=False), name="frontend"
    )
    return app


app = create_app()
