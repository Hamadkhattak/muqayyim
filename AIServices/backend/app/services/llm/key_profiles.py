"""
API key profiles (Module 7). Each feature group can use its own provider key (its own Google project, so its own
provider limits); the global rate limits (llm_limits) are counted per profile with the same limit values. The
per-user daily quota is shared by all profiles.

  default     LLM_API_KEY                  every feature not listed in FEATURE_PROFILES (unchanged behaviour)
  assessment  GEMINI_API_KEY_ASSESSMENT    quiz_topics, quiz_generate, quiz_grade (Module 7)

A profile other than "default" NEVER falls back to the default key: a missing key is the error
<PROFILE>_KEY_MISSING (e.g. ASSESSMENT_KEY_MISSING). To add a profile (e.g. "interview"): add a setting for its key,
one line to PROFILE_KEYS and its features to FEATURE_PROFILES. Key values are never logged or returned.
"""

from app.config.settings import settings

DEFAULT = "default"

# profile → the name of the settings attribute that holds its key
PROFILE_KEYS = {
    DEFAULT: "LLM_API_KEY",
    "assessment": "GEMINI_API_KEY_ASSESSMENT",
}

# feature → profile (features not listed use DEFAULT)
FEATURE_PROFILES = {
    "quiz_topics": "assessment",
    "quiz_generate": "assessment",
    "quiz_grade": "assessment",
}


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
    """True when a real provider is configured and enabled but this profile has no key."""
    return settings.LLM_ENABLED and settings.LLM_PROVIDER == "gemini" and not api_key(profile)


def limit_prefix(profile: str) -> str:
    """Prefix of the profile's global counters in llm_limits (the default profile keeps its existing ids)."""
    return "" if profile == DEFAULT else f"{profile}:"
