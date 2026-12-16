from pathlib import Path

from fastapi import Request


def get_database_path(request: Request) -> Path:
    return request.app.state.database_path
