"""
InterviewService (Module 8, Mock Interview) — FastAPI application. Phase 1: skeleton only (health, auth, consent,
the copied LLM client). Runs on HOST:PORT (default 127.0.0.1:8100) behind the API Gateway (/api/interview).
"""

import logging
import os
import re
import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app.config.database import close_mongo_connection, connect_to_mongo
from app.config.settings import settings
from app.middleware.auth import register_auth_error_handler
from app.routes.health import router as health_router
from app.routes.internal import router as internal_router
from app.routes.internal_admin import router as internal_admin_router
from app.routes.internal_logs import router as internal_logs_router
from app.routes.interview import router as interview_router
from app.services.error_logger import is_db_connection_error, log_error, set_request_context
from app.services.llm.client import get_llm_client

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger(__name__)


def warn_if_ai_limits_disabled() -> bool:
    """One startup warning when the daily limits are off (INTERVIEW_LIMITS_ENABLED=false or AI_LIMITS_ENABLED=false)."""
    if settings.INTERVIEW_LIMITS_ENABLED:
        return False
    logger.warning("AI limits disabled — development only (no daily interview limit, per-user AI quota or per-key "
                   "daily counter; per-minute pacing still on)")
    return True


def warn_if_old_quota_variable() -> bool:
    """Module 10 batch 3: INTERVIEW_USER_DAILY_QUOTA is ignored; the quota follows the interviews-per-day setting."""
    if os.getenv("INTERVIEW_USER_DAILY_QUOTA") is None:
        return False
    logger.warning("INTERVIEW_USER_DAILY_QUOTA is ignored: the per-user AI quota is interviews per day (admin "
                   "Configuration page) x 92 calls; remove the line from .env")
    return True


@asynccontextmanager
async def lifespan(app: FastAPI):
    warn_if_ai_limits_disabled()
    warn_if_old_quota_variable()
    await connect_to_mongo()  # also creates the indexes (llm_limits / llm_cache / llm_usage)
    llm = get_llm_client().status()  # never contains a key
    profile = llm["key_profiles"]["interview"]
    if not settings.LLM_ENABLED:
        logger.info("LLM disabled (LLM_ENABLED=false)")
    elif not profile["api_key_set"] and settings.LLM_PROVIDER == "gemini":
        logger.warning("%s is not set; AI features return INTERVIEW_KEY_MISSING", profile["key_variable"])
    else:
        logger.info("LLM enabled: provider=%s model=%s", llm["provider"], llm["model"])
    yield
    await close_mongo_connection()


app = FastAPI(title=settings.API_TITLE, version=settings.API_VERSION, lifespan=lifespan)

# Request correlation id: the API Gateway sets X-Request-Id; a valid incoming id is kept, otherwise one is generated.
_VALID_REQUEST_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9-]{7,63}$")


@app.middleware("http")
async def request_id_middleware(request: Request, call_next):
    incoming = request.headers.get("x-request-id")
    request_id = incoming if incoming and _VALID_REQUEST_ID.match(incoming) else str(uuid.uuid4())
    request.state.request_id = request_id
    set_request_context(request_id=request_id, method=request.method, path=request.url.path)  # for error-log entries
    response = await call_next(request)
    response.headers["X-Request-Id"] = request_id
    return response


register_auth_error_handler(app)


# Global exception handler: log the type only, then a clean 500 with a reference request id. The Admin Panel error log
# (Module 10) gets the type, the stack frames and the request id/method/path — never the exception text, the body or
# the user (an exception message could quote an answer).
@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    request_id = getattr(request.state, "request_id", None) or str(uuid.uuid4())
    logger.error("Unhandled exception (%s) rid=%s", type(exc).__name__, request_id)
    task = log_error(level="critical" if is_db_connection_error(exc) else "error", module="unhandled", exc=exc,
                     message=f"Unhandled exception ({type(exc).__name__})", status_code=500, request_id=request_id,
                     method=request.method, path=request.url.path)
    del task  # fire-and-forget
    return JSONResponse(status_code=500, headers={"X-Request-Id": request_id},
                        content={"success": False, "code": "INTERNAL_ERROR",
                                 "message": f"Something went wrong. Reference: {request_id}", "requestId": request_id})


app.include_router(health_router)
app.include_router(interview_router)
app.include_router(internal_router)  # X-Internal-Key; blocked at the gateway
app.include_router(internal_admin_router)  # /internal/stats, /internal/llm for the Core admin panel (X-Internal-Key)
app.include_router(internal_logs_router)  # /internal/logs for the Core admin log view (X-Internal-Key)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app.main:app", host=settings.HOST, port=settings.PORT, reload=False)
