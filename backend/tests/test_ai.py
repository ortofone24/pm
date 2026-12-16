import copy

import pytest
from pydantic import ValidationError

import ai
from ai import (
    AIProviderResponse,
    AIResponseError,
    ConversationMessage,
    apply_board_changes,
    generate_response,
)
from board import INITIAL_BOARD
from openrouter import OpenRouterRequestError


def test_generate_response_includes_board_question_and_history(monkeypatch):
    captured = {}

    def fake_completion(messages, *, response_format):
        captured["messages"] = messages
        captured["response_format"] = response_format
        return '{"assistant_text":"I will add the requested work.","board_changes":[]}'

    monkeypatch.setattr(ai, "chat_completion", fake_completion)
    history = [
        ConversationMessage(role="user", content="What is currently in backlog?"),
        ConversationMessage(role="assistant", content="Two cards are in backlog."),
    ]

    response = generate_response(INITIAL_BOARD, "Add a release checklist.", history)

    assert response.assistant_text == "I will add the requested work."
    assert response.board_changes == []
    assert captured["response_format"] == {"type": "json_object"}
    assert captured["messages"][0]["role"] == "system"
    assert captured["messages"][1:3] == [message.model_dump() for message in history]
    latest = captured["messages"][-1]
    assert latest["role"] == "user"
    assert "Current board JSON" in latest["content"]
    assert '"card-1"' in latest["content"]
    assert "Add a release checklist." in latest["content"]


@pytest.mark.parametrize(
    "content",
    [
        "not json",
        '{"assistant_text":"Done","board_changes":[{"operation":"replace_board"}]}',
    ],
)
def test_malformed_or_unsupported_provider_responses_are_rejected(monkeypatch, content):
    monkeypatch.setattr(ai, "chat_completion", lambda *_args, **_kwargs: content)
    original = INITIAL_BOARD.model_copy(deep=True)

    with pytest.raises(AIResponseError, match="invalid AI response"):
        generate_response(original, "Change the board.", [])

    assert original == INITIAL_BOARD


def test_provider_failure_propagates(monkeypatch):
    def fail(*_args, **_kwargs):
        raise OpenRouterRequestError("OpenRouter request failed.")

    monkeypatch.setattr(ai, "chat_completion", fail)

    with pytest.raises(OpenRouterRequestError, match="OpenRouter request failed"):
        generate_response(INITIAL_BOARD, "Summarize the board.", [])


def test_valid_operations_update_cards_and_columns():
    response = AIProviderResponse.model_validate(
        {
            "assistant_text": "I updated the board.",
            "board_changes": [
                {
                    "operation": "rename_column",
                    "column_id": "col-review",
                    "title": "Ready for review",
                },
                {
                    "operation": "update_card",
                    "card_id": "card-1",
                    "title": "Updated roadmap",
                    "details": "Revised details.",
                },
                {
                    "operation": "move_card",
                    "card_id": "card-1",
                    "column_id": "col-progress",
                    "position": 0,
                },
                {
                    "operation": "create_card",
                    "column_id": "col-done",
                    "title": "Publish notes",
                    "details": "Share the release notes.",
                    "position": 0,
                },
            ],
        }
    )

    updated = apply_board_changes(INITIAL_BOARD, response.board_changes)

    assert updated.columns[3].title == "Ready for review"
    assert updated.cards["card-1"].title == "Updated roadmap"
    assert updated.cards["card-1"].details == "Revised details."
    assert updated.columns[2].cardIds[0] == "card-1"
    assert len(updated.columns[4].cardIds) == 3
    new_card_id = updated.columns[4].cardIds[0]
    assert updated.cards[new_card_id].title == "Publish notes"


def test_invalid_operation_set_does_not_change_original_board():
    original = INITIAL_BOARD.model_copy(deep=True)
    unchanged = copy.deepcopy(original)
    changes = AIProviderResponse.model_validate(
        {
            "assistant_text": "I will update it.",
            "board_changes": [
                {
                    "operation": "rename_column",
                    "column_id": "col-review",
                    "title": "Renamed",
                },
                {"operation": "move_card", "card_id": "missing-card", "column_id": "col-done"},
            ],
        }
    ).board_changes

    with pytest.raises(AIResponseError, match="unknown card"):
        apply_board_changes(original, changes)

    assert original == unchanged


def test_delete_operation_is_not_accepted():
    with pytest.raises(ValidationError):
        AIProviderResponse.model_validate(
            {
                "assistant_text": "Deleted.",
                "board_changes": [{"operation": "delete_card", "card_id": "card-1"}],
            }
        )
