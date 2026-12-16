import secrets
import time
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, ConfigDict, Field

from database import find_user
from routes.dependencies import get_database_path

router = APIRouter(prefix="/api/auth")
bearer = HTTPBearer(auto_error=False)
SESSION_LIFETIME_SECONDS = 12 * 60 * 60


class Credentials(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    username: str = Field(max_length=50)
    password: str = Field(max_length=256)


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
    if not (
        secrets.compare_digest(credentials.username.encode("utf-8"), b"user")
        and secrets.compare_digest(credentials.password.encode("utf-8"), b"password")
    ):
        raise HTTPException(status_code=401, detail="Invalid username or password.")
    user_id = find_user(database_path, credentials.username)
    token = secrets.token_urlsafe(32)
    now = time.monotonic()
    sessions = request.app.state.sessions
    for expired in [key for key, value in sessions.items() if value[1] <= now]:
        del sessions[expired]
    sessions[token] = (user_id, now + SESSION_LIFETIME_SECONDS)
    return {"access_token": token, "token_type": "bearer"}


@router.post("/logout", status_code=204)
def logout(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials, Depends(bearer)],
    _: Annotated[int, Depends(authenticated_user)],
) -> None:
    request.app.state.sessions.pop(credentials.credentials, None)
