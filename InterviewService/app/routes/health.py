"""GET /health — service and database state (no secrets, no auth)."""

from fastapi import APIRouter

from app.config import database as database_module
from app.config.settings import settings
from app.services.llm import key_profiles

router = APIRouter(tags=["Health"])


@router.get("/health")
async def health():
    db = database_module.get_database()
    db_ok = False
    if db is not None:
        try:
            await db.command("ping")
            db_ok = True
        except Exception:  # noqa: BLE001 — reported as not connected
            db_ok = False
    return {
        "status": "ok" if db_ok else "degraded",
        "service": settings.SERVICE_NAME,
        "version": settings.API_VERSION,
        "database": "connected" if db_ok else "unavailable",
        "llm": {"enabled": settings.LLM_ENABLED, "provider": settings.LLM_PROVIDER, "model": settings.LLM_MODEL,
                "key_variable": key_profiles.key_setting(key_profiles.DEFAULT),
                "api_key_set": bool(key_profiles.api_key(key_profiles.DEFAULT))},
    }
