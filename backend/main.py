import logging
import os
import secrets
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated

from fastapi import Depends, FastAPI, Header, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field

from ai import (
    AIChatRequest,
    AIChatResponse,
    AIResponseError,
    apply_board_changes,
    generate_response,
)
from board import Board
from database import BoardConflict, find_user, get_board, initialize_database, save_board
from openrouter import (
    OpenRouterConfigurationError,
    OpenRouterRequestError,
    OpenRouterTimeoutError,
)

bearer = HTTPBearer(auto_error=False)
SESSION_LIFETIME_SECONDS = 12 * 60 * 60
logger = logging.getLogger("uvicorn.error")


class Credentials(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    username: str = Field(max_length=50)
    password: str = Field(max_length=256)


class BoardResponse(BaseModel):
    board: Board
    import_available: bool
    revision: int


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

    def authenticated_user(
        request: Request,
        credentials: Annotated[
            HTTPAuthorizationCredentials | None, Depends(bearer)
        ],
    ) -> int:
        if credentials is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Authentication required.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        session = request.app.state.sessions.get(credentials.credentials)
        if session is None or session[1] <= time.monotonic():
            request.app.state.sessions.pop(credentials.credentials, None)
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Authentication required.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        return session[0]

    @app.get("/api/health")
    def health_check() -> dict[str, str]:
        return {"status": "ok"}

    @app.post("/api/auth/login")
    def login(credentials: Credentials, request: Request) -> dict[str, str]:
        if not (
            secrets.compare_digest(credentials.username.encode("utf-8"), b"user")
            and secrets.compare_digest(credentials.password.encode("utf-8"), b"password")
        ):
            raise HTTPException(status_code=401, detail="Invalid username or password.")
        user_id = find_user(db_path, credentials.username)
        token = secrets.token_urlsafe(32)
        now = time.monotonic()
        sessions = request.app.state.sessions
        for expired in [key for key, value in sessions.items() if value[1] <= now]:
            del sessions[expired]
        sessions[token] = (user_id, now + SESSION_LIFETIME_SECONDS)
        return {"access_token": token, "token_type": "bearer"}

    @app.post("/api/auth/logout", status_code=204)
    def logout(
        request: Request,
        credentials: Annotated[HTTPAuthorizationCredentials, Depends(bearer)],
        _: Annotated[int, Depends(authenticated_user)],
    ) -> None:
        request.app.state.sessions.pop(credentials.credentials, None)

    @app.get("/api/board", response_model=BoardResponse)
    def read_board(user_id: Annotated[int, Depends(authenticated_user)]) -> BoardResponse:
        board, import_available, revision = get_board(db_path, user_id)
        return BoardResponse(
            board=board, import_available=import_available, revision=revision
        )

    @app.put("/api/board", response_model=BoardResponse)
    def update_board(
        board: Board,
        user_id: Annotated[int, Depends(authenticated_user)],
        revision: Annotated[int, Header(alias="X-Board-Revision")],
    ) -> BoardResponse:
        try:
            new_revision = save_board(
                db_path, user_id, board, importing=False, revision=revision
            )
        except BoardConflict as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        return BoardResponse(board=board, import_available=False, revision=new_revision)

    @app.post("/api/board/import", response_model=BoardResponse)
    def import_board(
        board: Board, user_id: Annotated[int, Depends(authenticated_user)]
    ) -> BoardResponse:
        try:
            new_revision = save_board(db_path, user_id, board, importing=True)
        except BoardConflict as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        return BoardResponse(board=board, import_available=False, revision=new_revision)

    @app.post("/api/ai/chat", response_model=AIChatResponse)
    def ai_chat(
        chat_request: AIChatRequest,
        user_id: Annotated[int, Depends(authenticated_user)],
    ) -> AIChatResponse:
        board, _, revision = get_board(db_path, user_id)
        try:
            ai_response = generate_response(
                board, chat_request.question, chat_request.history
            )
            updated_board = None
            new_revision = None
            if ai_response.board_changes:
                updated_board = apply_board_changes(
                    board, ai_response.board_changes
                )
                new_revision = save_board(
                    db_path, user_id, updated_board, importing=False, revision=revision
                )
        except OpenRouterConfigurationError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        except OpenRouterTimeoutError as exc:
            raise HTTPException(status_code=504, detail=str(exc)) from exc
        except OpenRouterRequestError as exc:
            raise HTTPException(status_code=502, detail=str(exc)) from exc
        except AIResponseError as exc:
            raise HTTPException(status_code=502, detail=str(exc)) from exc
        except BoardConflict as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        return AIChatResponse(
            assistant_text=ai_response.assistant_text,
            board=updated_board,
            revision=new_revision,
        )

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
