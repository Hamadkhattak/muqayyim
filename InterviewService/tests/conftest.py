"""Test setup (mirrors AIServices/backend/tests/conftest.py): test values for the secrets before settings load, the real
Gemini adapter blocked for every test (FakeProvider only), the LLM client reset, the auth-state cache cleared."""

import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
os.environ["INTERNAL_API_KEY"] = "test-internal-key"
os.environ["JWT_SECRET"] = "test-jwt-secret"
os.environ["CORE_URL"] = "http://core.test"
os.environ["GEMINI_API_KEY_INTERVIEW"] = ""  # tests that need a key set it explicitly
os.environ["LLM_ENABLED"] = "true"
os.environ["LLM_PROVIDER"] = "gemini"

import pytest  # noqa: E402


@pytest.fixture(autouse=True)
def llm_never_calls_the_real_provider(request, monkeypatch):
    """No test may reach the real LLM API except opt-in `llm_live` ones; the client starts disabled."""
    from app.services.llm import client as llm_client
    from app.services.llm.providers import gemini

    if request.node.get_closest_marker("llm_live"):
        yield
        return

    real_generate = gemini.GeminiProvider.generate

    async def guarded(self, request_, timeout_s):
        if self._client is None or not isinstance(getattr(self._client, "_transport", None), __import__("httpx").MockTransport):
            raise AssertionError("Tests must not call the real LLM provider (use FakeProvider, or mark the test llm_live).")
        return await real_generate(self, request_, timeout_s)

    monkeypatch.setattr(gemini.GeminiProvider, "generate", guarded)
    llm_client.use_llm_client(llm_client.LLMClient(None))
    yield
    llm_client.use_llm_client(None)


@pytest.fixture(autouse=True)
def admin_settings_from_defaults(monkeypatch):
    """Module 10 batch 2: no test reads the admin settings from a real CoreServices (a local dev server may be running);
    every test starts with the defaults. A test about the settings patches admin_settings._fetch itself."""
    from app.services import admin_settings

    async def unreachable():
        return None

    admin_settings.clear_cache()
    monkeypatch.setattr(admin_settings, "_fetch", unreachable)
    yield
    admin_settings.clear_cache()


@pytest.fixture(autouse=True)
def fresh_auth_cache():
    from app.services.auth_state_cache import clear_auth_state_cache

    clear_auth_state_cache()
    yield
    clear_auth_state_cache()


@pytest.fixture(autouse=True)
def interview_limits_on_by_default(monkeypatch):
    """Every test starts with the daily limits ON (the production default), whatever the developer's local .env says
    (INTERVIEW_LIMITS_ENABLED=false / AI_LIMITS_ENABLED=false are development switches). Tests about the flags set them."""
    from app.config.settings import settings

    monkeypatch.setattr(settings, "AI_LIMITS_ENABLED", True)
    monkeypatch.setattr(settings, "INTERVIEW_LIMITS_ENABLED", True)
    monkeypatch.setattr(settings, "INTERVIEW_BLOCK_PASTE", True)  # the default (paste blocked); tests about it set it
    yield
