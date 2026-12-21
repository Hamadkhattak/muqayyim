"""
Admin settings from CoreServices (Module 10 batch 2, Configuration page).

Core is the source of truth (systemconfigs); AIServices reads the values in use from
GET {CORE_SERVICE_URL}/internal/settings (X-Internal-Key, never logged), caches them for
CACHE_SECONDS and uses the DEFAULTS when Core is unreachable or a value is missing or invalid,
so a bad value can never break matching. No restart needed: a change is picked up within
about a minute and applies to new calculations only (stored results stay as they are;
the threshold is part of the career-match cache key, so a cached result is not reused).

AIServices uses: matching.relatedThreshold (related-skill similarity threshold; default 0.73,
settings.EMBEDDING_RELATED_THRESHOLD; range 0.60-0.85).
"""

import logging
import time
from typing import Optional

import httpx

from app.config.settings import settings

logger = logging.getLogger(__name__)

CACHE_SECONDS = 60.0
TIMEOUT = httpx.Timeout(2.0, connect=1.0)
RELATED_THRESHOLD = "matching.relatedThreshold"
RANGES = {RELATED_THRESHOLD: (0.60, 0.85)}

_cache: dict = {"at": None, "values": None}


def defaults() -> dict:
    return {RELATED_THRESHOLD: settings.EMBEDDING_RELATED_THRESHOLD}


def clear_cache() -> None:
    _cache.update(at=None, values=None)


async def _fetch() -> Optional[dict]:
    """The values from Core, or None when Core cannot be reached or answers with an error."""
    url = f"{settings.CORE_SERVICE_URL.rstrip('/')}/internal/settings"
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT) as client:
            response = await client.get(url, headers={"X-Internal-Key": settings.INTERNAL_API_KEY})
        if response.status_code != 200:
            logger.warning("Admin settings from CoreServices: HTTP %s; using the defaults", response.status_code)
            return None
        values = (response.json().get("data") or {}).get("values")
        return values if isinstance(values, dict) else None
    except (httpx.HTTPError, ValueError) as exc:
        logger.warning("Admin settings from CoreServices unavailable (%s); using the defaults", type(exc).__name__)
        return None


def _valid(key: str, value) -> bool:
    low, high = RANGES[key]
    return isinstance(value, (int, float)) and not isinstance(value, bool) and low <= value <= high


def resolve(raw: Optional[dict]) -> dict:
    """Per key: Core's value when valid, else the default."""
    out = defaults()
    for key in out:
        value = (raw or {}).get(key)
        if value is not None and _valid(key, value):
            out[key] = float(value)
        elif value is not None:
            logger.warning("Admin setting %s from CoreServices is invalid; using the default", key)
    return out


async def get_settings() -> dict:
    now = time.monotonic()
    if _cache["values"] is not None and now - _cache["at"] < CACHE_SECONDS:
        return _cache["values"]
    values = resolve(await _fetch())  # Core down → defaults (cached too, so a down Core is asked once a minute)
    _cache.update(at=now, values=values)
    return values


async def related_threshold() -> float:
    return (await get_settings())[RELATED_THRESHOLD]
