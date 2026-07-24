"""Unit tests for the NVIDIA NIM -> OpenRouter fallback model chain.

These construct real ChatOpenAI client objects but never call out to the
network — LangChain's chat model classes don't validate API keys until a
request is actually made, so this is safe to run without real credentials.
"""

import warnings

import pytest

from deep_agent.graph import _build_fallback_model, _resolve_model


def _clear_model_env(monkeypatch: pytest.MonkeyPatch) -> None:
    for var in ("NVIDIA_API_KEY", "OPENROUTER_API_KEY", "DEEP_AGENT_MODEL"):
        monkeypatch.delenv(var, raising=False)


def test_nim_primary_openrouter_fallback(monkeypatch: pytest.MonkeyPatch) -> None:
    _clear_model_env(monkeypatch)
    monkeypatch.setenv("NVIDIA_API_KEY", "nvapi-test")
    monkeypatch.setenv("OPENROUTER_API_KEY", "sk-or-test")

    model = _build_fallback_model()

    # primary model + one fallback configured via .with_fallbacks(...)
    assert hasattr(model, "runnable")
    assert len(model.fallbacks) == 1
    assert model.runnable.model_name == "meta/llama-3.3-70b-instruct"
    assert model.fallbacks[0].model_name == "meta-llama/llama-3.3-70b-instruct"


def test_nim_only_no_fallback(monkeypatch: pytest.MonkeyPatch) -> None:
    _clear_model_env(monkeypatch)
    monkeypatch.setenv("NVIDIA_API_KEY", "nvapi-test")

    model = _build_fallback_model()

    # No OpenRouter key -> single model, not wrapped in a fallback runnable.
    assert not hasattr(model, "fallbacks")
    assert model.model_name == "meta/llama-3.3-70b-instruct"


def test_openrouter_only(monkeypatch: pytest.MonkeyPatch) -> None:
    _clear_model_env(monkeypatch)
    monkeypatch.setenv("OPENROUTER_API_KEY", "sk-or-test")

    model = _build_fallback_model()

    assert not hasattr(model, "fallbacks")
    assert model.model_name == "meta-llama/llama-3.3-70b-instruct"


def test_custom_model_names_from_env(monkeypatch: pytest.MonkeyPatch) -> None:
    _clear_model_env(monkeypatch)
    monkeypatch.setenv("NVIDIA_API_KEY", "nvapi-test")
    monkeypatch.setenv("NVIDIA_MODEL", "meta/llama-3.1-8b-instruct")

    model = _build_fallback_model()

    assert model.model_name == "meta/llama-3.1-8b-instruct"


def test_no_keys_warns_but_still_builds(monkeypatch: pytest.MonkeyPatch) -> None:
    _clear_model_env(monkeypatch)

    with pytest.warns(RuntimeWarning, match="Neither NVIDIA_API_KEY nor OPENROUTER_API_KEY"):
        model = _build_fallback_model()

    assert not hasattr(model, "fallbacks")
    assert model.model_name == "meta-llama/llama-3.3-70b-instruct"


def test_deep_agent_model_override_wins(monkeypatch: pytest.MonkeyPatch) -> None:
    _clear_model_env(monkeypatch)
    monkeypatch.setenv("DEEP_AGENT_MODEL", "anthropic:claude-sonnet-4-6")
    monkeypatch.setenv("NVIDIA_API_KEY", "nvapi-test")

    with warnings.catch_warnings():
        warnings.simplefilter("error")
        result = _resolve_model()

    assert result == "anthropic:claude-sonnet-4-6"
