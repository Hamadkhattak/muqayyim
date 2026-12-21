"""
InterviewService settings (Module 8, Mock Interview). Values come from the environment / InterviewService/.env
(untracked; variable names are listed in .env.example). Secrets (JWT_SECRET, INTERNAL_API_KEY,
GEMINI_API_KEY_INTERVIEW) are never logged.
"""

import os

from dotenv import load_dotenv
from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

load_dotenv()

from app.config.interview import MAX_INTERVIEWS_PER_DAY, worst_case_llm_calls  # noqa: E402 — no imports of its own

# The per-user daily AI quota for interview calls = interviews per day (admin setting, default MAX_INTERVIEWS_PER_DAY)
# × the worst case of one interview (92 calls): llm/limits.user_daily_quota(). This is the value with the defaults.
DEFAULT_USER_DAILY_QUOTA = MAX_INTERVIEWS_PER_DAY * worst_case_llm_calls()  # 3 × 92 = 276


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", case_sensitive=True, extra="ignore")

    API_TITLE: str = "MUQAYYIM - Interview Service"
    API_VERSION: str = "0.1.0"
    SERVICE_NAME: str = "interview"

    # Server (the API Gateway proxies /api/interview here)
    HOST: str = os.getenv("HOST", "127.0.0.1")
    PORT: int = int(os.getenv("PORT", "8100"))

    # Database-per-service: InterviewService owns interview_db only.
    MONGODB_URL: str = os.getenv("MONGODB_URL", "mongodb://localhost:27017")
    INTERVIEW_DB_NAME: str = os.getenv("INTERVIEW_DB_NAME", "interview_db")

    # CoreServices: user auth state (+ AI consent) via /internal/users/:id/auth-state with X-Internal-Key.
    CORE_URL: str = os.getenv("CORE_URL", "http://localhost:3000")
    INTERNAL_API_KEY: str = os.getenv("INTERNAL_API_KEY", "")
    # Module 8 Phase 6: error_logs retention (TTL index), as in AIServices
    LOG_RETENTION_DAYS: int = int(os.getenv("LOG_RETENTION_DAYS", "30"))
    # JWT issued by CoreServices (same secret and algorithm).
    JWT_SECRET: str = os.getenv("JWT_SECRET", "")
    ALGORITHM: str = os.getenv("JWT_ALGORITHM", "HS256")
    # How long a user's auth state from CoreServices is cached (seconds); suspensions, password changes and consent
    # withdrawal reach this service within this window.
    AUTH_CACHE_TTL_SECONDS: int = int(os.getenv("AUTH_CACHE_TTL_SECONDS", "30"))

    # LLM (copied stack from AIServices; app/services/llm). Own key, no fallback (key_profiles.py).
    LLM_ENABLED: bool = os.getenv("LLM_ENABLED", "true").lower() == "true"
    LLM_PROVIDER: str = os.getenv("LLM_PROVIDER", "gemini")  # gemini | fake
    LLM_MODEL: str = os.getenv("LLM_MODEL", "gemini-3.5-flash-lite")
    GEMINI_API_KEY_INTERVIEW: str = os.getenv("GEMINI_API_KEY_INTERVIEW", "")
    LLM_BASE_URL: str = os.getenv("LLM_BASE_URL", "https://generativelanguage.googleapis.com/v1beta")
    LLM_TIMEOUT_S: float = float(os.getenv("LLM_TIMEOUT_S", "15"))
    LLM_MAX_OUTPUT_TOKENS: int = int(os.getenv("LLM_MAX_OUTPUT_TOKENS", "1024"))
    LLM_MAX_RETRIES: int = int(os.getenv("LLM_MAX_RETRIES", "2"))
    # Provider limits for the interview key's project (same defaults as AIServices); the limiter allows
    # LLM_LIMIT_FRACTION of them.
    LLM_RPM: int = int(os.getenv("LLM_RPM", "5"))
    # Module 8: an optional second model tried ONCE when the primary one is overloaded (503) or times out (empty = off).
    LLM_FALLBACK_MODEL: str = os.getenv("LLM_FALLBACK_MODEL", "").strip()
    # Module 8: one interview turn request gives the LLM at most this long in total (retries included); after that the
    # room gets 503 INTERVIEWER_BUSY with a retry delay (the answer is saved first, so nothing is lost).
    TURN_LLM_BUDGET_S: float = float(os.getenv("TURN_LLM_BUDGET_S", "40"))
    LLM_TPM: int = int(os.getenv("LLM_TPM", "100000"))
    LLM_RPD: int = int(os.getenv("LLM_RPD", "100"))
    LLM_LIMIT_FRACTION: float = float(os.getenv("LLM_LIMIT_FRACTION", "0.8"))
    LLM_CACHE_TTL_DAYS: int = int(os.getenv("LLM_CACHE_TTL_DAYS", "7"))
    # Per-user daily LLM calls for mock interviews (Asia/Karachi day): no longer a variable (Module 10 batch 3) — it
    # follows the "interviews per day" admin setting × 92 (llm/limits.user_daily_quota). An old
    # INTERVIEW_USER_DAILY_QUOTA line in .env is ignored (startup warning).
    # Module 8: the daily limits (MAX_INTERVIEWS_PER_DAY per Asia/Karachi day and the per-user daily AI quota). On by
    # default (Phase 6); the one-in-progress rule and the per-minute / per-key limiter always apply.
    # INTERVIEW_LIMITS_ENABLED=false (development) also skips the local per-key DAILY counter (rpd); per-minute pacing
    # stays on. AI_LIMITS_ENABLED=false (the same variable as AIServices) is an alias: either one false turns them off.
    INTERVIEW_LIMITS_ENABLED: bool = os.getenv("INTERVIEW_LIMITS_ENABLED", "true").strip().lower() in ("1", "true", "yes")
    AI_LIMITS_ENABLED: bool = os.getenv("AI_LIMITS_ENABLED", "true").strip().lower() not in ("0", "false", "no", "off")

    @model_validator(mode="after")
    def _ai_limits_alias(self):
        if not self.AI_LIMITS_ENABLED:
            self.INTERVIEW_LIMITS_ENABLED = False
        return self
    # Module 8: block paste / drop in the interview answer box (default on). Copied onto each new session when it is
    # created (session.blockPaste), so a running interview never changes; sessions without it behave as false.
    INTERVIEW_BLOCK_PASTE: bool = os.getenv("INTERVIEW_BLOCK_PASTE", "true").strip().lower() in ("1", "true", "yes")


settings = Settings()
