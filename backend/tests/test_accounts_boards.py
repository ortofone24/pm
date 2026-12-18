import sqlite3
from contextlib import closing
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Event

from fastapi.testclient import TestClient

from ai import AIProviderResponse
from board import INITIAL_BOARD
from database import authenticate
from main import create_app


def headers(response):
    assert response.status_code in (200, 201), response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def register(client, username):
    return headers(client.post("/api/auth/register", json={
        "username": username, "password": "secure-password",
    }))


def test_registration_password_change_and_session_revocation(tmp_path: Path):
    with TestClient(create_app(tmp_path / "db.sqlite", tmp_path)) as client:
        assert client.post("/api/auth/register", json={"username": "bad name", "password": "secure-password"}).status_code == 422
        assert client.post("/api/auth/register", json={"username": "alice", "password": "short"}).status_code == 422
        alice = register(client, "alice")
        assert client.post("/api/auth/register", json={"username": "alice", "password": "secure-password"}).status_code == 409
        other_session = headers(client.post("/api/auth/login", json={"username": "alice", "password": "secure-password"}))
        assert client.post("/api/auth/password", headers=alice, json={
            "current_password": "wrong", "new_password": "new-password",
        }).status_code == 401
        assert client.post("/api/auth/password", headers=alice, json={
            "current_password": "secure-password", "new_password": "new-password",
        }).status_code == 204
        assert client.get("/api/boards", headers=other_session).status_code == 401
        assert client.get("/api/boards", headers=alice).status_code == 200
        assert client.post("/api/auth/login", json={"username": "alice", "password": "secure-password"}).status_code == 401
        headers(client.post("/api/auth/login", json={"username": "alice", "password": "new-password"}))
    with closing(sqlite3.connect(tmp_path / "db.sqlite")) as db:
        stored = db.execute("SELECT password_hash FROM users WHERE username = 'alice'").fetchone()[0]
        assert "new-password" not in stored


def test_boards_are_private_isolated_and_persistent(tmp_path: Path, monkeypatch):
    path = tmp_path / "db.sqlite"
    with TestClient(create_app(path, tmp_path)) as client:
        alice = register(client, "alice")
        bob = register(client, "bob")
        first = client.get("/api/boards", headers=alice).json()[0]["id"]
        second_response = client.post("/api/boards", headers=alice, json={"name": "  Project B  "})
        assert second_response.status_code == 201
        second = second_response.json()["id"]
        assert second_response.json()["name"] == "Project B"
        assert client.post("/api/boards", headers=alice, json={"name": " "}).status_code == 422
        assert client.patch(f"/api/boards/{second}", headers=alice, json={"name": "Renamed"}).status_code == 204
        assert [b["name"] for b in client.get("/api/boards", headers=alice).json()] == ["My board", "Renamed"]
        for method, url, kwargs in [
            ("get", "/api/board", {"headers": {**bob, "X-Board-Id": str(second)}}),
            ("put", "/api/board", {"headers": {**bob, "X-Board-Id": str(second), "X-Board-Revision": "0"}, "json": INITIAL_BOARD.model_dump()}),
            ("post", "/api/board/import", {"headers": {**bob, "X-Board-Id": str(second)}, "json": INITIAL_BOARD.model_dump()}),
            ("patch", f"/api/boards/{second}", {"headers": bob, "json": {"name": "Stolen"}}),
            ("delete", f"/api/boards/{second}", {"headers": bob}),
            ("post", "/api/ai/chat", {"headers": {**bob, "X-Board-Id": str(second)}, "json": {"question": "Hello"}}),
        ]:
            assert getattr(client, method)(url, **kwargs).status_code == 404
        assert client.post("/api/auth/login", json={
            "username": "bob", "password": "secure-password", "expected_board_id": second,
        }).status_code == 403
        board_headers = {**alice, "X-Board-Id": str(second)}
        board = client.get("/api/board", headers=board_headers).json()["board"]
        assert board["cards"] == {}
        board["columns"][0]["title"] = "Second project"
        assert client.put("/api/board", headers={**board_headers, "X-Board-Revision": "0"}, json=board).status_code == 200
        assert client.put("/api/board", headers={**board_headers, "X-Board-Revision": "0"}, json=board).status_code == 409
        assert client.get("/api/board", headers={**alice, "X-Board-Id": str(first)}).json()["board"]["columns"][0]["title"] == "Backlog"
        seen = []
        monkeypatch.setattr("routes.chat.generate_response", lambda board, *_: (
            seen.append(board.columns[0].title) or AIProviderResponse.model_validate({
                "assistant_text": "Updated",
                "board_changes": [{"operation": "rename_column", "column_id": "col-review", "title": "AI review"}],
            })
        ))
        assert client.post("/api/ai/chat", headers=board_headers, json={"question": "Summarize"}).status_code == 200
        assert seen == ["Second project"]
        assert client.get("/api/board", headers=board_headers).json()["board"]["columns"][3]["title"] == "AI review"
        assert client.get("/api/board", headers={**alice, "X-Board-Id": str(first)}).json()["board"]["columns"][3]["title"] == "Review"
    with TestClient(create_app(path, tmp_path)) as client:
        alice = headers(client.post("/api/auth/login", json={"username": "alice", "password": "secure-password"}))
        assert client.get("/api/board", headers={**alice, "X-Board-Id": str(second)}).json()["board"]["columns"][0]["title"] == "Second project"
        assert client.get("/api/board", headers={**alice, "X-Board-Id": str(second)}).json()["board"]["columns"][3]["title"] == "AI review"
        assert client.delete(f"/api/boards/{second}", headers=alice).status_code == 204
        replacement = client.post("/api/boards", headers=alice, json={"name": "Replacement"}).json()["id"]
        assert replacement != second
        assert client.get("/api/board", headers={**alice, "X-Board-Id": str(second)}).status_code == 404
        assert client.delete(f"/api/boards/{replacement}", headers=alice).status_code == 204
        assert client.delete(f"/api/boards/{first}", headers=alice).status_code == 409


def test_legacy_migration_preserves_data_and_revision(tmp_path: Path):
    path = tmp_path / "db.sqlite"
    board = INITIAL_BOARD.model_copy(deep=True)
    board.columns[0].title = "Existing project"
    with closing(sqlite3.connect(path)) as db, db:
        db.execute("CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE)")
        db.execute("CREATE TABLE boards (user_id INTEGER PRIMARY KEY REFERENCES users(id), board_json TEXT NOT NULL, import_available INTEGER NOT NULL, revision INTEGER NOT NULL)")
        db.execute("INSERT INTO users VALUES (1, 'user')")
        db.execute("INSERT INTO boards VALUES (1, ?, 0, 7)", (board.model_dump_json(),))
    with TestClient(create_app(path, tmp_path)) as client:
        user = headers(client.post("/api/auth/login", json={"username": "user", "password": "password"}))
        summary = client.get("/api/boards", headers=user).json()[0]
        result = client.get("/api/board", headers={**user, "X-Board-Id": str(summary["id"])}).json()
        assert result == {"board": board.model_dump(), "import_available": False, "revision": 7}


def test_password_change_revokes_a_concurrent_login(tmp_path: Path, monkeypatch):
    verified = Event()
    release = Event()
    password_request_started = Event()

    def paused_authenticate(*args):
        result = authenticate(*args)
        verified.set()
        assert release.wait(5)
        return result

    with TestClient(create_app(tmp_path / "db.sqlite", tmp_path)) as client:
        alice = register(client, "alice")
        monkeypatch.setattr("routes.auth.authenticate", paused_authenticate)

        def update_password():
            password_request_started.set()
            return client.post("/api/auth/password", headers=alice, json={
                "current_password": "secure-password", "new_password": "new-password",
            })

        with ThreadPoolExecutor(max_workers=2) as executor:
            login = executor.submit(client.post, "/api/auth/login", json={
                "username": "alice", "password": "secure-password",
            })
            assert verified.wait(5)
            change = executor.submit(update_password)
            assert password_request_started.wait(5)
            try:
                assert not change.done()
            finally:
                release.set()
            login_headers = headers(login.result(timeout=5))
            assert change.result(timeout=5).status_code == 204
        assert client.get("/api/boards", headers=login_headers).status_code == 401
