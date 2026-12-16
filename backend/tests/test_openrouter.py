from types import SimpleNamespace

import httpx2
import pytest
from openai import APIError, APITimeoutError

import openrouter
from openrouter import (
    BASE_URL,
    MAX_RETRIES,
    MODEL,
    TIMEOUT_SECONDS,
    OpenRouterConfigurationError,
    OpenRouterRequestError,
    OpenRouterTimeoutError,
    chat_completion,
)


def test_chat_completion_uses_openrouter_and_selected_model(monkeypatch):
    calls = {}

    class FakeCompletions:
        def create(self, **kwargs):
            calls["request"] = kwargs
            return SimpleNamespace(
                choices=[SimpleNamespace(message=SimpleNamespace(content='{"ok":true}'))]
            )

    class FakeOpenAI:
        def __init__(self, *, api_key, base_url, timeout, max_retries):
            calls["client"] = {
                "api_key": api_key,
                "base_url": base_url,
                "timeout": timeout,
                "max_retries": max_retries,
            }
            self.chat = SimpleNamespace(completions=FakeCompletions())

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

    monkeypatch.setenv("OPENROUTER_API_KEY", "test-key")
    monkeypatch.setattr(openrouter, "OpenAI", FakeOpenAI)
    messages = [{"role": "user", "content": "Respond as JSON."}]
    response_format = {"type": "json_object"}

    assert chat_completion(messages, response_format=response_format) == '{"ok":true}'
    assert calls["client"] == {
        "api_key": "test-key",
        "base_url": BASE_URL,
        "timeout": TIMEOUT_SECONDS,
        "max_retries": MAX_RETRIES,
    }
    assert calls["request"] == {
        "model": MODEL,
        "messages": messages,
        "temperature": 0,
        "response_format": response_format,
    }


def test_missing_api_key_is_reported(monkeypatch):
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)

    with pytest.raises(
        OpenRouterConfigurationError, match="OPENROUTER_API_KEY is not configured"
    ):
        chat_completion([])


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
            self.chat = SimpleNamespace(completions=FakeCompletions())

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

    monkeypatch.setenv("OPENROUTER_API_KEY", "test-key")
    monkeypatch.setattr(openrouter, "OpenAI", FakeOpenAI)

    with pytest.raises(
        OpenRouterRequestError, match="OpenRouter request failed with HTTP 402"
    ) as error:
        chat_completion([])

    assert "sensitive details" not in str(error.value)


def test_timeouts_are_reported_clearly(monkeypatch):
    class FakeCompletions:
        def create(self, **_):
            raise APITimeoutError(request=httpx2.Request("POST", BASE_URL))

    class FakeOpenAI:
        def __init__(self, **_):
            self.chat = SimpleNamespace(completions=FakeCompletions())

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

    monkeypatch.setenv("OPENROUTER_API_KEY", "test-key")
    monkeypatch.setattr(openrouter, "OpenAI", FakeOpenAI)

    with pytest.raises(OpenRouterTimeoutError, match="did not respond within 60 seconds"):
        chat_completion([])
