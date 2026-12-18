from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from board import Board
from database import BoardConflict, create_board, delete_board, get_board, list_boards, rename_board, save_board
from routes.auth import authenticated_user
from routes.dependencies import get_database_path

router = APIRouter(prefix="/api/board")
boards_router = APIRouter(prefix="/api/boards")


class BoardName(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=100)


@boards_router.get("")
def read_boards(
    user_id: Annotated[int, Depends(authenticated_user)],
    database_path: Annotated[Path, Depends(get_database_path)],
) -> list[dict]:
    return list_boards(database_path, user_id)


@boards_router.post("", status_code=201)
def add_board(
    data: BoardName,
    user_id: Annotated[int, Depends(authenticated_user)],
    database_path: Annotated[Path, Depends(get_database_path)],
) -> dict:
    return create_board(database_path, user_id, data.name)


@boards_router.patch("/{board_id}", status_code=204)
def update_board_name(
    board_id: int,
    data: BoardName,
    user_id: Annotated[int, Depends(authenticated_user)],
    database_path: Annotated[Path, Depends(get_database_path)],
) -> None:
    rename_board(database_path, user_id, board_id, data.name)


@boards_router.delete("/{board_id}", status_code=204)
def remove_board(
    board_id: int,
    user_id: Annotated[int, Depends(authenticated_user)],
    database_path: Annotated[Path, Depends(get_database_path)],
) -> None:
    try:
        delete_board(database_path, user_id, board_id)
    except BoardConflict as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


class BoardResponse(BaseModel):
    board: Board
    import_available: bool
    revision: int


@router.get("", response_model=BoardResponse)
def read_board(
    user_id: Annotated[int, Depends(authenticated_user)],
    database_path: Annotated[Path, Depends(get_database_path)],
    board_id: Annotated[int | None, Header(alias="X-Board-Id")] = None,
) -> BoardResponse:
    board, import_available, revision = get_board(database_path, user_id, board_id)
    return BoardResponse(board=board, import_available=import_available, revision=revision)


@router.put("", response_model=BoardResponse)
def update_board(
    board: Board,
    user_id: Annotated[int, Depends(authenticated_user)],
    revision: Annotated[int, Header(alias="X-Board-Revision")],
    database_path: Annotated[Path, Depends(get_database_path)],
    board_id: Annotated[int | None, Header(alias="X-Board-Id")] = None,
) -> BoardResponse:
    try:
        new_revision = save_board(
            database_path, user_id, board, importing=False, revision=revision, board_id=board_id
        )
    except BoardConflict as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return BoardResponse(board=board, import_available=False, revision=new_revision)


@router.post("/import", response_model=BoardResponse)
def import_board(
    board: Board,
    user_id: Annotated[int, Depends(authenticated_user)],
    database_path: Annotated[Path, Depends(get_database_path)],
    board_id: Annotated[int | None, Header(alias="X-Board-Id")] = None,
) -> BoardResponse:
    try:
        new_revision = save_board(database_path, user_id, board, importing=True, board_id=board_id)
    except BoardConflict as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return BoardResponse(board=board, import_available=False, revision=new_revision)
