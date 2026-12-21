# Same pattern as AIServices/backend/app/services/admin_settings.py (Module 10 batch 2); keep in sync manually.
"""
Admin settings from CoreServices (Module 10 batch 2, Configuration page).

Core is the source of truth (systemconfigs); InterviewService reads the values in use from
GET {CORE_URL}/internal/settings (X-Internal-Key, never logged), caches them for CACHE_SECONDS and
uses the DEFAULTS (app/config/interview.py) when Core is unreachable or a value is missing or invalid.
No restart needed. Changes apply to NEW interviews only: create() copies the topic minutes and the
camera-presence switch onto the session, so a running interview never changes.

  interview.topicMinutes.standard  behavioural topics, 2-10 min (default 4 = TOPIC_TIME_BUDGET_SEC 240 s)
  interview.topicMinutes.deep      technical / problem-solving topics, 2-10 min (default 6 = 360 s)
  interview.maxPerDay              interviews per user per Asia/Karachi day, 1-10 (default MAX_INTERVIEWS_PER_DAY 3)
  interview.voiceMode              voice (video) mode offered (default on)
  interview.cameraPresence         on-device camera indicators recorded for Presence (default on); off → the same
                                   path as a user who denies the camera (Confidence without Presence)
"""

import logging
import time
from typing import Optional

import httpx

from app.config import interview as cfg
from app.config.settings import settings

logger = logging.getLogger(__name__)

CACHE_SECONDS = 60.0
TIMEOUT = httpx.Timeout(2.0, connect=1.0)

STANDARD, DEEP = "interview.topicMinutes.standard", "interview.topicMinutes.deep"
MAX_PER_DAY, VOICE, CAMERA = "interview.maxPerDay", "interview.voiceMode", "interview.cameraPresence"
RANGES = {STANDARD: (2, 10), DEEP: (2, 10), MAX_PER_DAY: (1, 10)}
BOOLEANS = (VOICE, CAMERA)
# Which topic minutes each category uses.
CATEGORY_KIND = {"behavioural": STANDARD, "technical": DEEP, "problem_solving": DEEP}

_cache: dict = {"at": None, "values": None}


def defaults() -> dict:
    return {STANDARD: cfg.TOPIC_TIME_BUDGET_SEC["behavioural"] // 60, DEEP: cfg.TOPIC_TIME_BUDGET_SEC["technical"] // 60,
            MAX_PER_DAY: cfg.MAX_INTERVIEWS_PER_DAY, VOICE: True, CAMERA: True}


def clear_cache() -> None:
    _cache.update(at=None, values=None)


async def _fetch() -> Optional[dict]:
    """The values from Core, or None when Core cannot be reached or answers with an error."""
    url = f"{settings.CORE_URL.rstrip('/')}/internal/settings"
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
    if key in BOOLEANS:
        return isinstance(value, bool)
    low, high = RANGES[key]
    return isinstance(value, int) and not isinstance(value, bool) and low <= value <= high


def resolve(raw: Optional[dict]) -> dict:
    """Per key: Core's value when valid, else the default."""
    out = defaults()
    for key in out:
        value = (raw or {}).get(key)
        if value is not None and _valid(key, value):
            out[key] = value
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


def topic_budget_sec(values: dict) -> dict:
    """{category: seconds} for a new interview."""
    return {category: values[kind] * 60 for category, kind in CATEGORY_KIND.items()}


def modes(values: dict) -> list:
    return [m for m in cfg.MODES if m != "video" or values[VOICE]]
