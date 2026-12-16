import sqlite3
from contextlib import contextmanager
from pathlib import Path

from board import INITIAL_BOARD, Board


@contextmanager
def connect(path: Path):
    connection = sqlite3.connect(path)
    try:
        connection.execute("PRAGMA foreign_keys = ON")
        yield connection
    finally:
        connection.close()


def initialize_database(path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with connect(path) as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        connection.execute(
            "CREATE TABLE IF NOT EXISTS users ("
            "id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE)"
        )
        connection.execute(
            "CREATE TABLE IF NOT EXISTS boards ("
            "user_id INTEGER PRIMARY KEY REFERENCES users(id), "
            "board_json TEXT NOT NULL CHECK (json_valid(board_json)), "
            "import_available INTEGER NOT NULL DEFAULT 1 "
            "CHECK (import_available IN (0, 1)))"
        )
        columns = [row[1] for row in connection.execute("PRAGMA table_info(boards)")]
        if "revision" not in columns:
            connection.execute(
                "ALTER TABLE boards ADD COLUMN revision INTEGER NOT NULL DEFAULT 0"
            )
        cursor = connection.execute(
            "INSERT INTO users (username) VALUES (?) ON CONFLICT(username) DO NOTHING",
            ("user",),
        )
        if cursor.rowcount:
            connection.execute(
                "INSERT INTO boards (user_id, board_json) VALUES (?, ?)",
                (cursor.lastrowid, INITIAL_BOARD.model_dump_json()),
            )
        else:
            row = connection.execute(
                "SELECT boards.board_json FROM users "
                "JOIN boards ON boards.user_id = users.id WHERE users.username = ?",
                ("user",),
            ).fetchone()
            if row is None:
                raise RuntimeError("The existing user has no board.")
            Board.model_validate_json(row[0])


def find_user(path: Path, username: str) -> int:
    with connect(path) as connection:
        row = connection.execute(
            "SELECT id FROM users WHERE username = ?", (username,)
        ).fetchone()
    if row is None:
        raise RuntimeError("Authenticated user is missing from the database.")
    return row[0]


def get_board(path: Path, user_id: int) -> tuple[Board, bool, int]:
    with connect(path) as connection:
        row = connection.execute(
            "SELECT board_json, import_available, revision FROM boards WHERE user_id = ?",
            (user_id,),
        ).fetchone()
    if row is None:
        raise RuntimeError("Authenticated user's board is missing.")
    return Board.model_validate_json(row[0]), bool(row[1]), row[2]


class BoardConflict(Exception):
    pass


def save_board(
    path: Path,
    user_id: int,
    board: Board,
    *,
    importing: bool,
    revision: int | None = None,
) -> int:
    with connect(path) as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        row = connection.execute(
            "SELECT board_json, import_available, revision FROM boards WHERE user_id = ?",
            (user_id,),
        ).fetchone()
        if row is None:
            raise RuntimeError("Authenticated user's board is missing.")

        current = Board.model_validate_json(row[0])
        if [column.id for column in board.columns] != [
            column.id for column in current.columns
        ]:
            raise BoardConflict("Columns cannot be added, removed, or reordered.")
        if importing and not row[1]:
            raise BoardConflict("Board import is no longer available.")
        if not importing and revision != row[2]:
            raise BoardConflict("The board was changed elsewhere. Reload it and retry.")

        connection.execute(
            "UPDATE boards SET board_json = ?, import_available = 0, "
            "revision = revision + 1 WHERE user_id = ?",
            (board.model_dump_json(), user_id),
        )
    return row[2] + 1
