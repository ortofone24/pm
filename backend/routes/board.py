from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel

from board import Board
from database import BoardConflict, get_board, save_board
from routes.auth import authenticated_user
from routes.dependencies import get_database_path

router = APIRouter(prefix="/api/board")


class BoardResponse(BaseModel):
    board: Board
    import_available: bool
    revision: int


@router.get("", response_model=BoardResponse)
def read_board(
    user_id: Annotated[int, Depends(authenticated_user)],
    database_path: Annotated[Path, Depends(get_database_path)],
) -> BoardResponse:
    board, import_available, revision = get_board(database_path, user_id)
    return BoardResponse(board=board, import_available=import_available, revision=revision)


@router.put("", response_model=BoardResponse)
def update_board(
    board: Board,
    user_id: Annotated[int, Depends(authenticated_user)],
    revision: Annotated[int, Header(alias="X-Board-Revision")],
    database_path: Annotated[Path, Depends(get_database_path)],
) -> BoardResponse:
    try:
        new_revision = save_board(
            database_path, user_id, board, importing=False, revision=revision
        )
    except BoardConflict as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return BoardResponse(board=board, import_available=False, revision=new_revision)


@router.post("/import", response_model=BoardResponse)
def import_board(
    board: Board,
    user_id: Annotated[int, Depends(authenticated_user)],
    database_path: Annotated[Path, Depends(get_database_path)],
) -> BoardResponse:
    try:
        new_revision = save_board(database_path, user_id, board, importing=True)
    except BoardConflict as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return BoardResponse(board=board, import_available=False, revision=new_revision)
