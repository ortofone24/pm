import pytest
from openai import APIError

import openrouter
from openrouter import (
    BASE_URL,
    MODEL,
    OpenRouterConfigurationError,
    OpenRouterRequestError,
    connectivity_answer,
)


def test_connectivity_request_uses_openrouter_and_selected_model(monkeypatch):
    calls = {}

    class FakeCompletions:
        def create(self, **kwargs):
            calls["request"] = kwargs
            return type(
                "Response",
                (),
                {
                    "choices": [
                        type(
                            "Choice",
                            (),
                            {
                                "message": type(
                                    "Message", (), {"content": "4"}
                                )()
                            },
                        )()
                    ]
                },
            )()

    class FakeOpenAI:
        def __init__(self, *, api_key, base_url):
            calls["client"] = {"api_key": api_key, "base_url": base_url}
            self.chat = type(
                "Chat", (), {"completions": FakeCompletions()}
            )()

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

    monkeypatch.setenv("OPENROUTER_API_KEY", "test-key")
    monkeypatch.setattr(openrouter, "OpenAI", FakeOpenAI)

    assert connectivity_answer() == "4"
    assert calls["client"] == {"api_key": "test-key", "base_url": BASE_URL}
    assert calls["request"] == {
        "model": MODEL,
        "messages": [
            {"role": "user", "content": "What is 2 + 2? Reply with only the number."}
        ],
        "temperature": 0,
    }


def test_missing_api_key_is_reported(monkeypatch):
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)

    with pytest.raises(
        OpenRouterConfigurationError, match="OPENROUTER_API_KEY is not configured"
    ):
        connectivity_answer()


def test_provider_errors_are_reported_without_provider_details(monkeypatch):
    class FakeProviderError(APIError):
        def __init__(self):
            self.status_code = 402

        def __str__(self):
            return "provider response with sensitive details"

    class FakeCompletions:
        def create(self, **_):
            raise FakeProviderError()

    class FakeOpenAI:
        def __init__(self, **_):
            self.chat = type(
                "Chat", (), {"completions": FakeCompletions()}
            )()

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

    monkeypatch.setenv("OPENROUTER_API_KEY", "test-key")
    monkeypatch.setattr(openrouter, "OpenAI", FakeOpenAI)

    with pytest.raises(
        OpenRouterRequestError, match="OpenRouter request failed with HTTP 402"
    ) as error:
        connectivity_answer()

    assert "sensitive details" not in str(error.value)
