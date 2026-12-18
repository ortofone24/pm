import hashlib
import secrets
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


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=16384, r=8, p=1)
    return f"{salt.hex()}:{digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    salt, digest = stored.split(":")
    candidate = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=16384, r=8, p=1)
    return secrets.compare_digest(candidate.hex(), digest)


def empty_board() -> Board:
    board = INITIAL_BOARD.model_copy(deep=True)
    board.cards.clear()
    for column in board.columns:
        column.cardIds.clear()
    return board


def initialize_database(path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with connect(path) as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        connection.execute(
            "CREATE TABLE IF NOT EXISTS users ("
            "id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE, password_hash TEXT)"
        )
        user_columns = [row[1] for row in connection.execute("PRAGMA table_info(users)")]
        if "password_hash" not in user_columns:
            connection.execute("ALTER TABLE users ADD COLUMN password_hash TEXT")
        connection.execute(
            "CREATE TABLE IF NOT EXISTS boards ("
            "id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id), "
            "name TEXT NOT NULL DEFAULT 'My board', "
            "board_json TEXT NOT NULL CHECK (json_valid(board_json)), "
            "import_available INTEGER NOT NULL DEFAULT 1 CHECK (import_available IN (0, 1)), "
            "revision INTEGER NOT NULL DEFAULT 0)"
        )
        columns = [row[1] for row in connection.execute("PRAGMA table_info(boards)")]
        if "id" not in columns:
            revision = "revision" if "revision" in columns else "0"
            connection.execute("ALTER TABLE boards RENAME TO old_boards")
            connection.execute(
                "CREATE TABLE boards (id INTEGER PRIMARY KEY AUTOINCREMENT, "
                "user_id INTEGER NOT NULL REFERENCES users(id), "
                "name TEXT NOT NULL DEFAULT 'My board', "
                "board_json TEXT NOT NULL CHECK (json_valid(board_json)), "
                "import_available INTEGER NOT NULL DEFAULT 1 CHECK (import_available IN (0, 1)), "
                "revision INTEGER NOT NULL DEFAULT 0)"
            )
            connection.execute(
                "INSERT INTO boards (user_id, board_json, import_available, revision) "
                f"SELECT user_id, board_json, import_available, {revision} FROM old_boards"
            )
            connection.execute("DROP TABLE old_boards")
        row = connection.execute(
            "SELECT id, password_hash FROM users WHERE username = 'user'"
        ).fetchone()
        if row is None:
            cursor = connection.execute(
                "INSERT INTO users (username, password_hash) VALUES (?, ?)",
                ("user", hash_password("password")),
            )
            connection.execute(
                "INSERT INTO boards (user_id, board_json) VALUES (?, ?)",
                (cursor.lastrowid, INITIAL_BOARD.model_dump_json()),
            )
        else:
            if row[1] is None:
                connection.execute(
                    "UPDATE users SET password_hash = ? WHERE id = ?",
                    (hash_password("password"), row[0]),
                )
            boards = connection.execute(
                "SELECT board_json FROM boards WHERE user_id = ?", (row[0],)
            ).fetchall()
            if not boards:
                raise RuntimeError("The existing user has no board.")
            for (board_json,) in boards:
                Board.model_validate_json(board_json)


def authenticate(path: Path, username: str, password: str) -> int | None:
    with connect(path) as connection:
        row = connection.execute(
            "SELECT id, password_hash FROM users WHERE username = ?", (username,)
        ).fetchone()
    if row and row[1] and verify_password(password, row[1]):
        return row[0]
    return None


def create_user(path: Path, username: str, password: str) -> int:
    password_hash = hash_password(password)
    with connect(path) as connection, connection:
        cursor = connection.execute(
            "INSERT INTO users (username, password_hash) VALUES (?, ?)",
            (username, password_hash),
        )
        user_id = cursor.lastrowid
        connection.execute(
            "INSERT INTO boards (user_id, board_json, import_available) VALUES (?, ?, 0)",
            (user_id, empty_board().model_dump_json()),
        )
    return user_id


def change_password(path: Path, user_id: int, old_password: str, new_password: str) -> bool:
    with connect(path) as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        row = connection.execute("SELECT password_hash FROM users WHERE id = ?", (user_id,)).fetchone()
        if row is None or not row[0] or not verify_password(old_password, row[0]):
            return False
        connection.execute(
            "UPDATE users SET password_hash = ? WHERE id = ?", (hash_password(new_password), user_id)
        )
    return True


class BoardConflict(Exception):
    pass


class BoardNotFound(Exception):
    pass


def list_boards(path: Path, user_id: int) -> list[dict]:
    with connect(path) as connection:
        rows = connection.execute(
            "SELECT id, name FROM boards WHERE user_id = ? ORDER BY id", (user_id,)
        ).fetchall()
    return [{"id": row[0], "name": row[1]} for row in rows]


def create_board(path: Path, user_id: int, name: str) -> dict:
    with connect(path) as connection, connection:
        cursor = connection.execute(
            "INSERT INTO boards (user_id, name, board_json, import_available) VALUES (?, ?, ?, 0)",
            (user_id, name, empty_board().model_dump_json()),
        )
    return {"id": cursor.lastrowid, "name": name}


def rename_board(path: Path, user_id: int, board_id: int, name: str) -> None:
    with connect(path) as connection, connection:
        cursor = connection.execute(
            "UPDATE boards SET name = ? WHERE id = ? AND user_id = ?", (name, board_id, user_id)
        )
        if not cursor.rowcount:
            raise BoardNotFound()


def delete_board(path: Path, user_id: int, board_id: int) -> None:
    with connect(path) as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        row = connection.execute(
            "SELECT id FROM boards WHERE id = ? AND user_id = ?", (board_id, user_id)
        ).fetchone()
        if row is None:
            raise BoardNotFound()
        count = connection.execute(
            "SELECT COUNT(*) FROM boards WHERE user_id = ?", (user_id,)
        ).fetchone()[0]
        if count == 1:
            raise BoardConflict("You cannot delete your last board.")
        connection.execute("DELETE FROM boards WHERE id = ? AND user_id = ?", (board_id, user_id))


def board_row(connection, user_id: int, board_id: int | None):
    row = connection.execute(
        "SELECT id, board_json, import_available, revision FROM boards "
        "WHERE user_id = ? AND (? IS NULL OR id = ?) ORDER BY id LIMIT 1",
        (user_id, board_id, board_id),
    ).fetchone()
    if row is None:
        raise BoardNotFound()
    return row


def get_board(path: Path, user_id: int, board_id: int | None = None) -> tuple[Board, bool, int]:
    with connect(path) as connection:
        row = board_row(connection, user_id, board_id)
    return Board.model_validate_json(row[1]), bool(row[2]), row[3]


def save_board(
    path: Path,
    user_id: int,
    board: Board,
    *,
    importing: bool,
    revision: int | None = None,
    board_id: int | None = None,
) -> int:
    with connect(path) as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        row = board_row(connection, user_id, board_id)
        current = Board.model_validate_json(row[1])
        if [column.id for column in board.columns] != [
            column.id for column in current.columns
        ]:
            raise BoardConflict("Columns cannot be added, removed, or reordered.")
        if importing and not row[2]:
            raise BoardConflict("Board import is no longer available.")
        if not importing and revision != row[3]:
            raise BoardConflict("The board was changed elsewhere. Reload it and retry.")
        connection.execute(
            "UPDATE boards SET board_json = ?, import_available = 0, "
            "revision = revision + 1 WHERE id = ? AND user_id = ?",
            (board.model_dump_json(), row[0], user_id),
        )
    return row[3] + 1
