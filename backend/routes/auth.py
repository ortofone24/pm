import secrets
import sqlite3
import time
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, ConfigDict, Field

from database import BoardNotFound, authenticate, change_password, create_user, get_board
from routes.dependencies import get_database_path

router = APIRouter(prefix="/api/auth")
bearer = HTTPBearer(auto_error=False)
SESSION_LIFETIME_SECONDS = 12 * 60 * 60


class Credentials(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    username: str = Field(max_length=50)
    password: str = Field(max_length=256)
    expected_board_id: int | None = None


class Registration(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    username: str = Field(min_length=1, max_length=50, pattern=r"^[a-zA-Z0-9_.-]+$")
    password: str = Field(min_length=8, max_length=256)


class PasswordChange(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    current_password: str = Field(max_length=256)
    new_password: str = Field(min_length=8, max_length=256)


def authenticated_user(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
) -> int:
    if credentials is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    with request.app.state.session_lock:
        session = request.app.state.sessions.get(credentials.credentials)
        if session is None or session[1] <= time.monotonic():
            request.app.state.sessions.pop(credentials.credentials, None)
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Authentication required.",
                headers={"WWW-Authenticate": "Bearer"},
            )
    return session[0]


@router.post("/login")
def login(
    credentials: Credentials,
    request: Request,
    database_path: Annotated[Path, Depends(get_database_path)],
) -> dict[str, str]:
    with request.app.state.session_lock:
        user_id = authenticate(database_path, credentials.username, credentials.password)
        if user_id is None:
            raise HTTPException(status_code=401, detail="Invalid username or password.")
        if credentials.expected_board_id is not None:
            try:
                get_board(database_path, user_id, credentials.expected_board_id)
            except BoardNotFound as exc:
                raise HTTPException(
                    status_code=403, detail="Sign in to the account that owns this board."
                ) from exc
        return issue_session(request, user_id)


def issue_session(request: Request, user_id: int) -> dict[str, str]:
    token = secrets.token_urlsafe(32)
    now = time.monotonic()
    with request.app.state.session_lock:
        sessions = request.app.state.sessions
        for expired in [key for key, value in sessions.items() if value[1] <= now]:
            del sessions[expired]
        sessions[token] = (user_id, now + SESSION_LIFETIME_SECONDS)
    return {"access_token": token, "token_type": "bearer"}


@router.post("/register", status_code=201)
def register(
    credentials: Registration,
    request: Request,
    database_path: Annotated[Path, Depends(get_database_path)],
) -> dict[str, str]:
    try:
        user_id = create_user(database_path, credentials.username, credentials.password)
    except sqlite3.IntegrityError as exc:
        if exc.sqlite_errorname != "SQLITE_CONSTRAINT_UNIQUE":
            raise
        raise HTTPException(status_code=409, detail="Username already exists.") from exc
    return issue_session(request, user_id)


@router.post("/password", status_code=204)
def update_password(
    passwords: PasswordChange,
    request: Request,
    user_id: Annotated[int, Depends(authenticated_user)],
    credentials: Annotated[HTTPAuthorizationCredentials, Depends(bearer)],
    database_path: Annotated[Path, Depends(get_database_path)],
) -> None:
    with request.app.state.session_lock:
        if not change_password(
            database_path, user_id, passwords.current_password, passwords.new_password
        ):
            raise HTTPException(status_code=401, detail="Current password is incorrect.")
        sessions = request.app.state.sessions
        for token in [
            key for key, value in sessions.items()
            if value[0] == user_id and key != credentials.credentials
        ]:
            del sessions[token]


@router.post("/logout", status_code=204)
def logout(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials, Depends(bearer)],
    _: Annotated[int, Depends(authenticated_user)],
) -> None:
    with request.app.state.session_lock:
        request.app.state.sessions.pop(credentials.credentials, None)
