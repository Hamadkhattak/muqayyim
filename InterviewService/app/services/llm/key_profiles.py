# Adapted from AIServices/backend/app/services/llm/key_profiles.py (2026-12-04); keep in sync manually.
"""
API key profile of InterviewService: one profile, "interview", with its own key (GEMINI_API_KEY_INTERVIEW), so
the mock interview has its own Google project and provider limits. There is no fallback to any other key: a missing
key is the error INTERVIEW_KEY_MISSING (503). The global limits (llm_limits in interview_db) are counted for this
profile with the same limit values as AIServices; the per-user daily quota is limits.user_daily_quota(). Key values
are never logged or returned — only the variable name.
"""

from app.config.settings import settings

DEFAULT = "interview"

# profile → the name of the settings attribute that holds its key
PROFILE_KEYS = {DEFAULT: "GEMINI_API_KEY_INTERVIEW"}

# feature → profile (every feature of this service uses the interview profile)
FEATURE_PROFILES: dict = {}


def profile_for(feature: str) -> str:
    return FEATURE_PROFILES.get(feature, DEFAULT)


def profiles() -> list:
    return list(PROFILE_KEYS)


def key_setting(profile: str) -> str:
    """The NAME of the variable that holds the profile's key (safe to show)."""
    return PROFILE_KEYS[profile]


def api_key(profile: str) -> str:
    return getattr(settings, PROFILE_KEYS[profile], "") or ""


def key_missing(profile: str) -> bool:
    """True when the real provider is configured and enabled but this profile has no key."""
    return settings.LLM_ENABLED and settings.LLM_PROVIDER == "gemini" and not api_key(profile)


def limit_prefix(profile: str) -> str:
    """Prefix of the profile's global counters in llm_limits (the only profile keeps plain ids)."""
    return "" if profile == DEFAULT else f"{profile}:"
