import os
import sys

# Make `app` importable and give the internal key a test value before settings load.
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
os.environ.setdefault("INTERNAL_API_KEY", "test-internal-key")
os.environ.setdefault("CORE_SERVICE_URL", "http://core.test")
# Skill embeddings: never load or download the real model in unit tests.
os.environ.setdefault("EMBEDDING_AUTOLOAD", "false")
os.environ.setdefault("ROLE_INDEX_AUTOLOAD", "false")
os.environ.setdefault("SERVICE_HEARTBEAT_ENABLED", "false")

import hashlib  # noqa: E402
from pathlib import Path  # noqa: E402

import pytest  # noqa: E402

REAL_DATA_DIR = Path(__file__).resolve().parents[1] / "app" / "data"


@pytest.fixture(scope="session", autouse=True)
def real_data_files_are_never_written():
    """09c rule: tests use temporary copies of the data files. Fail the run if any
    real app/data/*.json file changed."""
    def digest():
        return {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(REAL_DATA_DIR.glob("*.json"))}

    before = digest()
    yield
    changed = [name for name, value in digest().items() if before.get(name) != value]
    assert not changed, f"Tests modified the real data files: {changed}"


@pytest.fixture(autouse=True)
def fake_embedder(request, monkeypatch):
    """Every test gets the deterministic fake embedder; loading the real model
    fails loudly unless the test is marked `slow` (run with `pytest -m slow`)."""
    from app.services.embeddings import model as model_module
    from app.services.embeddings.fake import FakeEmbedder

    if request.node.get_closest_marker("slow"):
        model_module.use_embedder(None)
        yield None
        return

    def forbidden(self):
        raise AssertionError("Unit tests must not load the real embedding model (mark the test `slow`).")

    monkeypatch.setattr(model_module.ModelManager, "load_sync", forbidden)
    fake = FakeEmbedder()
    model_module.use_embedder(fake)
    yield fake
    model_module.use_embedder(None)


@pytest.fixture(autouse=True)
def llm_never_calls_the_real_provider(request, monkeypatch):
    """12: no test may reach the real LLM API except the opt-in `llm_live` ones. Every other test
    starts with the LLM client reset (features see it disabled unless the test installs a client
    with the fake provider), and the Gemini adapter fails loudly if anything tries to use it."""
    from app.services.llm import client as llm_client
    from app.services.llm.providers import gemini

    if request.node.get_closest_marker("llm_live"):
        yield
        return

    real_generate = gemini.GeminiProvider.generate

    async def guarded(self, request_, timeout_s):
        # An adapter test injects an httpx client with a MockTransport (no network): allowed.
        if self._client is None or not isinstance(getattr(self._client, "_transport", None), __import__("httpx").MockTransport):
            raise AssertionError("Tests must not call the real LLM provider (use FakeProvider, or mark the test llm_live).")
        return await real_generate(self, request_, timeout_s)

    monkeypatch.setattr(gemini.GeminiProvider, "generate", guarded)
    llm_client.use_llm_client(llm_client.LLMClient(None))  # disabled unless a test installs its own
    yield
    llm_client.use_llm_client(None)


@pytest.fixture(autouse=True)
def ai_limits_on_by_default(monkeypatch):
    """Every test starts with the daily AI limits ON (the production default), whatever the developer's local .env says
    (AI_LIMITS_ENABLED=false is a development switch). A test about the flag sets it itself."""
    from app.config.settings import settings

    monkeypatch.setattr(settings, "AI_LIMITS_ENABLED", True)
    yield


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
