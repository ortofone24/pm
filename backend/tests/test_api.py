import copy
import sqlite3
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier

import pytest
from fastapi.testclient import TestClient

from ai import AIProviderResponse
from board import INITIAL_BOARD, Board
from database import BoardConflict, connect, get_board, save_board
from main import create_app
from openrouter import (
    OpenRouterConfigurationError,
    OpenRouterRequestError,
)


@pytest.fixture
def paths(tmp_path: Path) -> tuple[Path, Path]:
    static_dir = tmp_path / "static"
    static_dir.mkdir()
    (static_dir / "index.html").write_text("test frontend", encoding="utf-8")
    return tmp_path / "data" / "test.sqlite3", static_dir


@pytest.fixture
def client(paths):
    database_path, static_dir = paths
    with TestClient(create_app(database_path, static_dir)) as test_client:
        yield test_client


def login(client: TestClient) -> dict[str, str]:
    response = client.post(
        "/api/auth/login", json={"username": "user", "password": "password"}
    )
    assert response.status_code == 200
    assert response.json()["token_type"] == "bearer"
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def test_initialization_and_restart_preserve_board(paths):
    database_path, static_dir = paths
    assert not database_path.exists()
    with TestClient(create_app(database_path, static_dir)) as client:
        assert client.get("/").text == "test frontend"
        assert client.get("/api/health").json() == {"status": "ok"}
        headers = login(client)
        response = client.get("/api/board", headers=headers)
        assert response.status_code == 200
        assert response.json() == {
            "board": INITIAL_BOARD.model_dump(),
            "import_available": True,
        }
        board = response.json()["board"]
        board["columns"][0]["title"] = "New name"
        assert client.put("/api/board", json=board, headers=headers).status_code == 200

    with TestClient(create_app(database_path, static_dir)) as client:
        assert client.get("/api/board", headers=headers).status_code == 401
        response = client.get("/api/board", headers=login(client))
        assert response.json()["board"] == board
        assert response.json()["import_available"] is False
    with sqlite3.connect(database_path) as connection:
        assert connection.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 1
        assert connection.execute("SELECT COUNT(*) FROM boards").fetchone()[0] == 1


def test_authentication_and_logout(client):
    assert client.get("/api/board").status_code == 401
    assert client.post(
        "/api/auth/login", json={"username": "user", "password": "wrong"}
    ).status_code == 401
    assert client.post(
        "/api/auth/login", json={"username": "other", "password": "password"}
    ).status_code == 401
    assert client.get(
        "/api/board", headers={"Authorization": "Bearer forged"}
    ).status_code == 401
    headers = login(client)
    assert client.post("/api/auth/logout", headers=headers).status_code == 204
    assert client.get("/api/board", headers=headers).status_code == 401


def test_ai_chat_requires_authentication_and_returns_response(client, monkeypatch):
    payload = {
        "question": "Summarize the board.",
        "history": [{"role": "user", "content": "Hello."}],
    }
    assert client.post("/api/ai/chat", json=payload).status_code == 401
    captured = {}

    def generate(board, question, history):
        captured["board"] = board
        captured["question"] = question
        captured["history"] = history
        return AIProviderResponse(assistant_text="There are five columns.")

    monkeypatch.setattr("main.generate_response", generate)
    response = client.post("/api/ai/chat", headers=login(client), json=payload)

    assert response.status_code == 200
    assert response.json() == {
        "assistant_text": "There are five columns.",
        "board": None,
    }
    assert captured["board"] == INITIAL_BOARD
    assert captured["question"] == payload["question"]
    assert [message.model_dump() for message in captured["history"]] == payload["history"]
    assert client.get("/api/board", headers=login(client)).json() == {
        "board": INITIAL_BOARD.model_dump(),
        "import_available": True,
    }


def test_ai_chat_applies_and_persists_valid_board_changes(client, monkeypatch):
    headers = login(client)
    response_content = AIProviderResponse.model_validate(
        {
            "assistant_text": "I renamed the column and updated the card.",
            "board_changes": [
                {
                    "operation": "rename_column",
                    "column_id": "col-review",
                    "title": "Ready",
                },
                {
                    "operation": "update_card",
                    "card_id": "card-1",
                    "title": "Roadmap themes",
                },
            ],
        }
    )
    monkeypatch.setattr("main.generate_response", lambda *_args: response_content)
    response = client.post(
        "/api/ai/chat",
        headers=headers,
        json={"question": "Rename review and update roadmap."},
    )

    assert response.status_code == 200
    assert response.json()["assistant_text"] == response_content.assistant_text
    assert response.json()["board"]["columns"][3]["title"] == "Ready"
    assert response.json()["board"]["cards"]["card-1"]["title"] == "Roadmap themes"
    persisted = client.get("/api/board", headers=headers).json()
    assert persisted["board"] == response.json()["board"]
    assert persisted["import_available"] is False


def test_ai_chat_errors_do_not_mutate_board(client, monkeypatch):
    headers = login(client)
    original = client.get("/api/board", headers=headers).json()
    invalid_operations = AIProviderResponse.model_validate(
        {
            "assistant_text": "I updated the board.",
            "board_changes": [
                {
                    "operation": "rename_column",
                    "column_id": "col-review",
                    "title": "Renamed",
                },
                {"operation": "delete_card", "card_id": "missing-card"},
            ],
        }
    )
    monkeypatch.setattr("main.generate_response", lambda *_args: invalid_operations)
    response = client.post(
        "/api/ai/chat", headers=headers, json={"question": "Change the board."}
    )
    assert response.status_code == 502
    assert response.json()["detail"] == "AI response refers to an unknown card."
    assert client.get("/api/board", headers=headers).json() == original

    def missing_key(*_args):
        raise OpenRouterConfigurationError("OPENROUTER_API_KEY is not configured.")

    monkeypatch.setattr("main.generate_response", missing_key)
    response = client.post(
        "/api/ai/chat", headers=headers, json={"question": "Change the board."}
    )
    assert response.status_code == 503
    assert response.json()["detail"] == "OPENROUTER_API_KEY is not configured."

    def provider_failure(*_args):
        raise OpenRouterRequestError("OpenRouter request failed with HTTP 402.")

    monkeypatch.setattr("main.generate_response", provider_failure)
    response = client.post(
        "/api/ai/chat", headers=headers, json={"question": "Change the board."}
    )
    assert response.status_code == 502
    assert response.json()["detail"] == "OpenRouter request failed with HTTP 402."
    assert client.get("/api/board", headers=headers).json() == original


def test_board_crud_and_move_preserve_order(client):
    headers = login(client)
    board = client.get("/api/board", headers=headers).json()["board"]
    board["columns"][0]["title"] = "Ideas"
    board["cards"]["new-card"] = {
        "id": "new-card",
        "title": "New task",
        "details": "Notes",
    }
    board["columns"][0]["cardIds"].append("new-card")
    assert client.put("/api/board", headers=headers, json=board).status_code == 200

    board["cards"]["new-card"]["title"] = "Edited task"
    board["columns"][0]["cardIds"].remove("new-card")
    board["columns"][1]["cardIds"].insert(0, "new-card")
    board["columns"][0]["cardIds"].remove("card-1")
    del board["cards"]["card-1"]
    response = client.put("/api/board", headers=headers, json=board)
    assert response.status_code == 200
    assert response.json() == {"board": board, "import_available": False}
    assert client.get("/api/board", headers=headers).json()["board"] == board


@pytest.mark.parametrize(
    "mutation",
    [
        lambda board: board["columns"].pop(),
        lambda board: board["columns"][0].update(id=board["columns"][1]["id"]),
        lambda board: board["columns"][0]["cardIds"].append("missing"),
        lambda board: board["columns"][1]["cardIds"].append("card-1"),
        lambda board: board["cards"]["card-1"].update(id="another-id"),
        lambda board: board["cards"]["card-1"].update(title="  "),
        lambda board: board["columns"][0].update(unexpected=True),
    ],
)
def test_invalid_boards_do_not_mutate_storage(client, mutation):
    headers = login(client)
    original = client.get("/api/board", headers=headers).json()
    invalid = copy.deepcopy(original["board"])
    mutation(invalid)
    assert client.put("/api/board", json=invalid, headers=headers).status_code == 422
    assert client.get("/api/board", headers=headers).json() == original


def test_fixed_columns_cannot_be_reordered_or_replaced(client):
    headers = login(client)
    original = client.get("/api/board", headers=headers).json()
    board = copy.deepcopy(original["board"])
    board["columns"].reverse()
    assert client.put("/api/board", json=board, headers=headers).status_code == 409
    board = copy.deepcopy(original["board"])
    board["columns"][0]["id"] = "new-column"
    assert client.put("/api/board", json=board, headers=headers).status_code == 409
    assert client.get("/api/board", headers=headers).json() == original


def test_import_only_once_and_never_after_edit(client):
    headers = login(client)
    board = client.get("/api/board", headers=headers).json()["board"]
    board["columns"][0]["title"] = "Imported"
    assert client.post("/api/board/import", json=board, headers=headers).status_code == 200
    assert client.post("/api/board/import", json=board, headers=headers).status_code == 409
    board["columns"][0]["title"] = "Edited"
    assert client.put("/api/board", json=board, headers=headers).status_code == 200
    assert client.post(
        "/api/board/import", json=INITIAL_BOARD.model_dump(), headers=headers
    ).status_code == 409
    assert client.get("/api/board", headers=headers).json()["board"] == board


def test_edit_disables_import(client):
    headers = login(client)
    board = client.get("/api/board", headers=headers).json()["board"]
    board["columns"][0]["title"] = "Server edit"
    assert client.put("/api/board", json=board, headers=headers).status_code == 200
    assert client.post(
        "/api/board/import", json=INITIAL_BOARD.model_dump(), headers=headers
    ).status_code == 409
    assert client.get("/api/board", headers=headers).json()["board"] == board


def test_other_users_boards_are_not_exposed(client, paths):
    database_path, _ = paths
    with connect(database_path) as connection, connection:
        cursor = connection.execute("INSERT INTO users (username) VALUES (?)", ("other",))
        other_id = cursor.lastrowid
        connection.execute(
            "INSERT INTO boards (user_id, board_json) VALUES (?, ?)",
            (other_id, INITIAL_BOARD.model_dump_json()),
        )
    client.app.state.sessions["test-other-token"] = other_id
    user_headers = login(client)
    other_headers = {"Authorization": "Bearer test-other-token"}
    other_board = client.get("/api/board", headers=other_headers).json()["board"]
    other_board["columns"][0]["title"] = "Other user's board"
    assert client.put("/api/board", json=other_board, headers=other_headers).status_code == 200
    assert client.get("/api/board", headers=user_headers).json()["board"] != other_board
    assert client.get("/api/users/2/board", headers=user_headers).status_code == 404
    other_board["user_id"] = other_id
    assert client.put("/api/board", json=other_board, headers=user_headers).status_code == 422


def test_database_constraints_and_rollback(client, paths):
    database_path, _ = paths
    headers = login(client)
    original = client.get("/api/board", headers=headers).json()
    with connect(database_path) as connection:
        with pytest.raises(sqlite3.IntegrityError):
            connection.execute(
                "INSERT INTO boards (user_id, board_json) VALUES (?, ?)",
                (999, INITIAL_BOARD.model_dump_json()),
            )
        connection.execute(
            "CREATE TRIGGER reject_board_update BEFORE UPDATE ON boards "
            "BEGIN SELECT RAISE(ABORT, 'test failure'); END"
        )
        connection.commit()
    board = copy.deepcopy(original["board"])
    board["columns"][0]["title"] = "Rejected"
    with pytest.raises(sqlite3.IntegrityError):
        client.put("/api/board", json=board, headers=headers)
    assert client.get("/api/board", headers=headers).json() == original


def test_missing_existing_board_is_not_recreated(paths):
    database_path, static_dir = paths
    with TestClient(create_app(database_path, static_dir)):
        pass
    with sqlite3.connect(database_path) as connection:
        connection.execute("DELETE FROM boards")
    with pytest.raises(RuntimeError, match="existing user has no board"):
        with TestClient(create_app(database_path, static_dir)):
            pass
    with sqlite3.connect(database_path) as connection:
        assert connection.execute("SELECT COUNT(*) FROM boards").fetchone()[0] == 0


def test_invalid_existing_board_fails_startup_without_reset(paths):
    database_path, static_dir = paths
    with TestClient(create_app(database_path, static_dir)):
        pass
    with sqlite3.connect(database_path) as connection:
        connection.execute("UPDATE boards SET board_json = '{}'")
    with pytest.raises(ValueError):
        with TestClient(create_app(database_path, static_dir)):
            pass
    with sqlite3.connect(database_path) as connection:
        assert connection.execute("SELECT board_json FROM boards").fetchone()[0] == "{}"


def test_concurrent_imports_only_one_succeeds(client, paths):
    database_path, _ = paths
    barrier = Barrier(2)

    def attempt(title: str) -> str:
        board = INITIAL_BOARD.model_copy(deep=True)
        board.columns[0].title = title
        barrier.wait()
        try:
            save_board(database_path, 1, Board.model_validate(board), importing=True)
        except BoardConflict:
            return "conflict"
        return "saved"

    with ThreadPoolExecutor(max_workers=2) as executor:
        results = list(executor.map(attempt, ["First", "Second"]))
    assert sorted(results) == ["conflict", "saved"]
    saved, available = get_board(database_path, 1)
    assert saved.columns[0].title in {"First", "Second"}
    assert available is False
