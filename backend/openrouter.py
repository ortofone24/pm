import os

from openai import APIError, APITimeoutError, OpenAI

MODEL = "openai/gpt-oss-120b"
BASE_URL = "https://openrouter.ai/api/v1"
TIMEOUT_SECONDS = 60
MAX_RETRIES = 1


class OpenRouterConfigurationError(RuntimeError):
    pass


class OpenRouterRequestError(RuntimeError):
    pass


class OpenRouterTimeoutError(OpenRouterRequestError):
    pass


def chat_completion(
    messages: list[dict[str, str]], *, response_format: dict[str, str] | None = None
) -> str:
    api_key = os.environ.get("OPENROUTER_API_KEY")
    if not api_key:
        raise OpenRouterConfigurationError("OPENROUTER_API_KEY is not configured.")

    try:
        with OpenAI(
            api_key=api_key,
            base_url=BASE_URL,
            timeout=TIMEOUT_SECONDS,
            max_retries=MAX_RETRIES,
        ) as client:
            response = client.chat.completions.create(
                model=MODEL,
                messages=messages,
                temperature=0,
                **(
                    {"response_format": response_format}
                    if response_format is not None
                    else {}
                ),
            )
    except APITimeoutError as exc:
        raise OpenRouterTimeoutError(
            f"OpenRouter did not respond within {TIMEOUT_SECONDS} seconds."
        ) from exc
    except APIError as exc:
        status_code = getattr(exc, "status_code", None)
        if isinstance(status_code, int):
            message = f"OpenRouter request failed with HTTP {status_code}."
        else:
            message = "OpenRouter request failed."
        raise OpenRouterRequestError(message) from exc

    if not response.choices or not response.choices[0].message.content:
        raise OpenRouterRequestError("OpenRouter returned no answer.")
    return response.choices[0].message.content.strip()
