"""
FastAPI Main Application
Module 2: Automated Skill Extraction (CV Parsing)
"""

import asyncio
import logging
import re
import uuid
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import JSONResponse

from app.config.settings import settings
from app.config.logging_setup import configure_logging
from app.config.database import connect_to_mongo, close_mongo_connection
from app.routes.cv_routes import router as cv_router
from app.routes.internal_routes import router as internal_router
from app.routes.embedding_routes import router as embedding_router
from app.services.embeddings.descriptions import InvalidDescriptionFile, load_description_provider
from app.services.embeddings.model import get_embedder, get_manager
from app.services.embeddings.user_profiles import run_worker
from app.middleware.auth import register_auth_error_handler
from app.middleware.validation import register_validation_error_handler
from app.routes.internal_logs_routes import router as internal_logs_router
from app.routes.profession_routes import router as profession_router
from app.routes.taxonomy_routes import router as taxonomy_router
from app.routes.matching_routes import router as matching_router
from app.routes.learning_routes import router as learning_router
from app.routes.llm_routes import router as llm_router
from app.routes.quiz_routes import router as quiz_router
from app.services.taxonomy.heartbeat import run_heartbeat
from app.services.taxonomy.jobs import ensure_job_indexes
from app.services.taxonomy.publishing import ensure_restore_indexes, recover as recover_taxonomy_jobs, run_recovery
from app.services.taxonomy.snapshots import ensure_snapshot_indexes
from app.services.taxonomy.uploads import run_cleanup
from app.services.taxonomy.pipeline import ensure_diff_indexes
from app.services.matching.service import ensure_matching_indexes
from app.services.llm.client import ensure_llm_indexes, get_llm_client
from app.services.quiz.bank import ensure_quiz_indexes
from app.services.quiz.grading import ensure_grade_indexes
from app.config.database import get_database
from app.services.professions.imports import refresh_esco_descriptions
from app.services.professions.role_index import get_role_index
from app.services.professions.role_skills import professions_health
from app.services.professions.store import ensure_profession_indexes
from app.services.error_logger import is_db_connection_error, log_error, request_context

# Configure logging (PyMongo's command logging is kept quiet: it would write CV / profile data)
configure_logging(logging.INFO)
logger = logging.getLogger(__name__)


def warn_if_ai_limits_disabled() -> bool:
    """One startup warning when AI_LIMITS_ENABLED=false (no per-user daily quota, no local per-key daily counter)."""
    if settings.AI_LIMITS_ENABLED:
        return False
    logger.warning("AI limits disabled — development only (AI_LIMITS_ENABLED=false: no per-user daily quota and "
                   "no per-key daily counter; per-minute pacing still on)")
    return True


# Lifespan context manager
@asynccontextmanager
async def lifespan(app: FastAPI):
    """
    FastAPI lifespan context manager
    Handles startup and shutdown events
    """
    # Startup
    logger.info("🚀 Starting up MUQAYYIM CV Parsing Module...")
    warn_if_ai_limits_disabled()
    await connect_to_mongo()

    # Skill descriptions (embedding text) are validated now: a broken curated
    # file stops startup with a clear error instead of silently embedding names.
    try:
        load_description_provider()
    except InvalidDescriptionFile as exc:
        logger.critical("Invalid skill description file: %s", exc)
        raise

    # Skill embeddings: the model loads in the background (the API does not
    # wait); the worker completes pending embeddings once it is ready.
    embedding_tasks = []
    if settings.EMBEDDING_AUTOLOAD:
        manager = get_manager()
        embedding_tasks = [
            asyncio.create_task(manager.load_forever()),
            asyncio.create_task(run_worker(manager.ready_event, settings.EMBEDDING_WORKER_INTERVAL_SECONDS)),
        ]

    # LLM (12): report the state once; the key is never logged.
    llm = get_llm_client().status()  # never logs the key
    if llm["enabled"]:
        logger.info("LLM enabled: provider=%s model=%s", llm["provider"], llm["model"])
    elif settings.LLM_ENABLED:
        logger.warning("LLM_ENABLED is true but no API key is set for provider %s; AI features are off", settings.LLM_PROVIDER)
    else:
        logger.info("LLM disabled (LLM_ENABLED=false); AI features degrade gracefully")
    for profile, state in llm.get("key_profiles", {}).items():  # Module 7: variable names only, never values
        if settings.LLM_ENABLED and not state["api_key_set"] and profile != "default":
            logger.warning("LLM key profile %s has no key (%s is not set); its features return %s_KEY_MISSING",
                           profile, state["key_variable"], profile.upper())

    # Professions (09b): indexes, optional ESCO descriptions, then the role-skill
    # FAISS index — loaded from disk if still valid, else rebuilt in the background.
    db = get_database()
    if db is not None:
        try:
            await ensure_profession_indexes(db)
            await refresh_esco_descriptions(db)
            if settings.SEED_CURATED_PROFESSIONS:
                from app.services.professions.curated import parse_curated
                from app.services.professions.imports import default_data_dir
                from app.services.professions.store import PROFESSIONS, upsert_professions

                if await db[PROFESSIONS].count_documents({"source": "curated"}) == 0:
                    parsed = parse_curated(default_data_dir("curated"))
                    counts = await upsert_professions(parsed["docs"], db=db)
                    logger.info("Auto-seeded %d curated professions (%s)", len(parsed["docs"]), counts)
        except Exception as exc:  # noqa: BLE001 — the API still starts
            logger.error("Profession setup failed: %s", type(exc).__name__)
        if settings.ROLE_INDEX_AUTOLOAD:
            embedding_tasks.append(asyncio.create_task(get_role_index().load_or_build(db)))
        try:
            await ensure_matching_indexes(db)  # Module 5: one cached career-match list per user
        except Exception as exc:  # noqa: BLE001 — the API still starts
            logger.error("Career matching setup failed: %s", type(exc).__name__)
        try:
            await ensure_llm_indexes(db)  # 12: llm_limits / llm_cache / llm_usage
        except Exception as exc:  # noqa: BLE001 — the API still starts
            logger.error("LLM setup failed: %s", type(exc).__name__)
        try:
            await ensure_quiz_indexes(db)  # Module 7: skill_topics / quiz_questions / quiz_seen
            await ensure_grade_indexes(db)  # Module 7: quiz_grades (short-answer grading cache, TTL)
        except Exception as exc:  # noqa: BLE001 — the API still starts
            logger.error("Quiz setup failed: %s", type(exc).__name__)
        # Admin taxonomy jobs (09c): no job step can still be running in a new process.
        try:
            await ensure_job_indexes(db)
            await ensure_diff_indexes(db)
            await ensure_snapshot_indexes(db)
            await ensure_restore_indexes(db)
            # Jobs interrupted by a restart; a crashed publish is restored from its snapshot.
            recovered = await recover_taxonomy_jobs(db, at_startup=True)
            if any(recovered.values()):
                logger.warning("Taxonomy jobs interrupted by a restart: %s", recovered)
        except Exception as exc:  # noqa: BLE001 — the API still starts
            logger.error("Taxonomy job recovery failed: %s", type(exc).__name__)
        if settings.SERVICE_HEARTBEAT_ENABLED:
            embedding_tasks.append(asyncio.create_task(run_heartbeat(db)))
        # Staging cleanup at startup and then every TAXONOMY_CLEANUP_INTERVAL_SECONDS.
        embedding_tasks.append(asyncio.create_task(run_cleanup(db)))
        # A publish whose lock was still held at startup is recovered once its lock expires.
        embedding_tasks.append(asyncio.create_task(run_recovery(db)))
    logger.info("✓ Application started successfully")
    
    yield

    for task in embedding_tasks:
        task.cancel()
    
    # Shutdown
    logger.info("🛑 Shutting down application...")
    await close_mongo_connection()
    logger.info("✓ Application shut down successfully")


# Create FastAPI application
app = FastAPI(
    title=settings.API_TITLE,
    version=settings.API_VERSION,
    description="Module 2: Automated Skill Extraction (CV Parsing) for MUQAYYIM",
    docs_url="/docs",
    openapi_url="/openapi.json",
    lifespan=lifespan
)

# Add CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Add trusted host middleware
app.add_middleware(
    TrustedHostMiddleware,
    allowed_hosts=["localhost", "127.0.0.1", "*.example.com"]
)


# Request correlation id: the API Gateway sets X-Request-Id; a valid incoming
# id is kept, otherwise one is generated. Available as request.state.request_id
# and echoed on every response.
_VALID_REQUEST_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9-]{7,63}$")


@app.middleware("http")
async def request_id_middleware(request: Request, call_next):
    incoming = request.headers.get("x-request-id")
    request_id = incoming if incoming and _VALID_REQUEST_ID.match(incoming) else str(uuid.uuid4())
    request.state.request_id = request_id
    # Context for error-log entries written while handling this request.
    request_context.set({"request_id": request_id, "method": request.method, "path": request.url.path})
    response = await call_next(request)
    response.headers["X-Request-Id"] = request_id
    return response


# Auth failures → { success, code, message } (same codes as CoreServices)
register_auth_error_handler(app)

# Request validation → 422 { success, code: VALIDATION_ERROR, message, errors[] }
register_validation_error_handler(app)


# Every HTTPException (CV routes, internal routes, …) in the project's error shape (audit 2026-12-05 M7):
# { success: false, code, message } — `detail` kept for older clients. AuthError keeps its own handler.
from starlette.exceptions import HTTPException as StarletteHTTPException  # noqa: E402

HTTP_CODES = {400: "BAD_REQUEST", 401: "UNAUTHORIZED", 403: "FORBIDDEN", 404: "NOT_FOUND", 405: "METHOD_NOT_ALLOWED",
              409: "CONFLICT", 413: "PAYLOAD_TOO_LARGE", 415: "UNSUPPORTED_MEDIA_TYPE", 422: "VALIDATION_ERROR",
              429: "RATE_LIMITED", 500: "INTERNAL_ERROR", 502: "BAD_GATEWAY", 503: "SERVICE_UNAVAILABLE", 504: "TIMEOUT"}


@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(request: Request, exc: StarletteHTTPException):
    detail = exc.detail
    if isinstance(detail, dict):
        code, message = detail.get("code"), detail.get("message")
    else:
        code, message = None, str(detail) if detail is not None else None
    body = {"success": False, "code": code or HTTP_CODES.get(exc.status_code, f"HTTP_{exc.status_code}"),
            "message": message or "Request failed", "detail": detail}
    return JSONResponse(status_code=exc.status_code, content=body, headers=getattr(exc, "headers", None))


# Global exception handler: log, then a clean 500 with a reference request ID.
# Never sends the exception text or a traceback to the client.
@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    request_id = getattr(request.state, "request_id", None) or str(uuid.uuid4())
    logger.error("Unhandled exception (%s) rid=%s", type(exc).__name__, request_id)
    task = log_error(
        level="critical" if is_db_connection_error(exc) else "error",
        module="unhandled",
        exc=exc,
        status_code=500,
        request_id=request_id,
        method=request.method,
        path=request.url.path,
    )
    del task  # fire-and-forget
    return JSONResponse(
        status_code=500,
        content={
            "success": False,
            "code": "INTERNAL_ERROR",
            "message": f"Something went wrong. Reference: {request_id}",
            "requestId": request_id,
        },
        headers={"X-Request-Id": request_id},
    )


# Include routers
app.include_router(cv_router)
app.include_router(embedding_router)  # Module 2 FE-4/FE-5 — skill embeddings
app.include_router(internal_router)  # service-to-service, X-Internal-Key
app.include_router(internal_logs_router)  # admin log view, via CoreServices
app.include_router(profession_router)  # Module 10 FE-4 professions + role-skill index, via CoreServices
app.include_router(taxonomy_router)  # Module 10 FE-4 / FR12.5 admin taxonomy jobs, via CoreServices
app.include_router(matching_router)  # Module 5 career matching, via CoreServices
app.include_router(learning_router)  # Module 6 learning paths, via CoreServices
app.include_router(llm_router)  # 12: LLM status, usage, user-data deletion, via CoreServices
app.include_router(quiz_router)  # Module 7 skill quizzes (assemble), via CoreServices


# Root endpoint
@app.get("/")
async def root():
    """Root endpoint"""
    return {
        "message": "Welcome to MUQAYYIM CV Parsing Module",
        "version": settings.API_VERSION,
        "docs": "/docs"
    }


async def _professions_health() -> dict:
    try:
        return await professions_health()
    except Exception as exc:  # noqa: BLE001 — health must always answer
        return {"available": False, "error": type(exc).__name__}


# Health check
@app.get("/health")
async def health():
    """Health check endpoint"""
    return {
        "status": "healthy",
        "service": "CV Parsing Module",
        "version": settings.API_VERSION,
        "embeddings": get_embedder().health(),
        "professions": await _professions_health(),
        "roleSkillIndex": get_role_index().health(),
    }


# Startup event
@app.on_event("startup")
async def startup():
    """Application startup"""
    logger.info("Application startup event triggered")


# Shutdown event
@app.on_event("shutdown")
async def shutdown():
    """Application shutdown"""
    logger.info("Application shutdown event triggered")


if __name__ == "__main__":
    import uvicorn
    
    uvicorn.run(
        "app.main:app",
        host=settings.HOST,
        port=settings.PORT,
        reload=settings.DEBUG,
        log_level="info"
    )
