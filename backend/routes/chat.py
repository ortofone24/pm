from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException

from ai import (
    AIChatRequest,
    AIChatResponse,
    AIResponseError,
    apply_board_changes,
    generate_response,
)
from database import BoardConflict, get_board, save_board
from openrouter import (
    OpenRouterConfigurationError,
    OpenRouterRequestError,
    OpenRouterTimeoutError,
)
from routes.auth import authenticated_user
from routes.dependencies import get_database_path

router = APIRouter(prefix="/api/ai")


@router.post("/chat", response_model=AIChatResponse)
def ai_chat(
    chat_request: AIChatRequest,
    user_id: Annotated[int, Depends(authenticated_user)],
    database_path: Annotated[Path, Depends(get_database_path)],
    board_id: Annotated[int | None, Header(alias="X-Board-Id")] = None,
) -> AIChatResponse:
    board, _, revision = get_board(database_path, user_id, board_id)
    try:
        ai_response = generate_response(board, chat_request.question, chat_request.history)
        updated_board = None
        new_revision = None
        if ai_response.board_changes:
            updated_board = apply_board_changes(board, ai_response.board_changes)
            new_revision = save_board(
                database_path, user_id, updated_board, importing=False, revision=revision,
                board_id=board_id,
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
