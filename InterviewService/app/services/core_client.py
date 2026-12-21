# Adapted from AIServices/backend/app/services/core_client.py (get_auth_state only; 2026-12-04); keep in sync manually.
"""
Internal client for CoreServices, with X-Internal-Key (never logged):
- get_auth_state: the user's current auth state (exists, isActive, role, passwordChangedAt, aiConsent) from
  GET {CORE_URL}/internal/users/:id/auth-state.
- get_interview_roles (Module 8): the user's selected careers still in their matches, from
  GET {CORE_URL}/internal/users/:id/interview-roles[?roleId=] → [{roleId, title, requirements}].
"""

import logging

import httpx

from app.config.settings import settings

logger = logging.getLogger(__name__)

AUTH_STATE_TIMEOUT_SECONDS = 2.0
ROLES_TIMEOUT_SECONDS = 40.0  # Core asks AIServices' career matching (up to 30 s) for the list and each role


class CoreUnavailable(Exception):
    """CoreServices could not be reached or returned an unexpected error (code: Core's reason code, if any)."""

    def __init__(self, message: str = "", code: str = "MATCHING_UNAVAILABLE"):
        super().__init__(message)
        self.code = code


async def get_auth_state(user_id: str) -> dict:
    """{exists, isActive, role, passwordChangedAt, aiConsent} or {"exists": False}.
    Raises CoreUnavailable on network errors, timeouts or 5xx responses."""
    url = f"{settings.CORE_URL.rstrip('/')}/internal/users/{user_id}/auth-state"
    headers = {"X-Internal-Key": settings.INTERNAL_API_KEY}
    try:
        async with httpx.AsyncClient(timeout=AUTH_STATE_TIMEOUT_SECONDS) as client:
            response = await client.get(url, headers=headers)
    except httpx.HTTPError as exc:
        logger.warning("Auth-state lookup at CoreServices failed: %s", type(exc).__name__)
        raise CoreUnavailable(type(exc).__name__) from exc
    if response.status_code == 404:
        return {"exists": False}
    if response.status_code != 200:
        logger.warning("Auth-state lookup at CoreServices failed: HTTP %s", response.status_code)
        raise CoreUnavailable(f"HTTP {response.status_code}")
    return response.json()


async def get_interview_roles(user_id: str, role_id: str | None = None) -> list:
    """[{roleId, title, requirements}] — the user's selected careers still in their matches (only `role_id` when given;
    empty when it is not allowed). Raises CoreUnavailable (with Core's code, e.g. EMBEDDINGS_PENDING) otherwise."""
    url = f"{settings.CORE_URL.rstrip('/')}/internal/users/{user_id}/interview-roles"
    headers = {"X-Internal-Key": settings.INTERNAL_API_KEY}
    try:
        async with httpx.AsyncClient(timeout=ROLES_TIMEOUT_SECONDS) as client:
            response = await client.get(url, headers=headers, params={"roleId": role_id} if role_id else None)
    except httpx.HTTPError as exc:
        logger.warning("Interview-roles lookup at CoreServices failed: %s", type(exc).__name__)
        raise CoreUnavailable(type(exc).__name__) from exc
    if response.status_code == 404:
        return []
    if response.status_code != 200:
        code = "MATCHING_UNAVAILABLE"
        try:
            code = response.json().get("code") or code
        except ValueError:
            pass
        logger.warning("Interview-roles lookup at CoreServices failed: HTTP %s code=%s", response.status_code, code)
        raise CoreUnavailable(f"HTTP {response.status_code}", code=code)
    return list(response.json().get("data") or [])


# Copied from AIServices/backend/app/services/core_client.py send_alert (2026-12-04); local change: service "interview".
async def send_alert(entry: dict) -> bool:
    """Ask CoreServices to email admins about a critical error. Never raises;
    failures go to the console only (no error-log entry, to avoid loops)."""
    url = f"{settings.CORE_URL.rstrip('/')}/internal/alerts"
    payload = {
        "service": "interview",
        "module": entry.get("module"),
        "errorType": entry.get("errorType"),
        "message": entry.get("message"),
        "requestId": entry.get("requestId"),
        "timestamp": entry["timestamp"].isoformat() if hasattr(entry.get("timestamp"), "isoformat") else None,
    }
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(2.0, connect=1.0)) as client:
            response = await client.post(url, json=payload, headers={"X-Internal-Key": settings.INTERNAL_API_KEY})
        if response.status_code >= 400:
            logger.error("CoreServices rejected critical alert (%s): HTTP %s", entry.get("errorType"), response.status_code)
            return False
        return True
    except httpx.HTTPError as exc:
        logger.error("Could not send critical alert to CoreServices (%s): %s", entry.get("errorType"), type(exc).__name__)
        return False
