"""MongoDB connection of InterviewService (interview_db), mirroring AIServices/backend/app/config/database.py."""

import logging

from motor.motor_asyncio import AsyncIOMotorClient, AsyncIOMotorDatabase
from pymongo import ASCENDING, DESCENDING

from app.config.settings import settings

logger = logging.getLogger(__name__)

db_client = None
database = None


async def connect_to_mongo() -> None:
    """Connect and create the indexes (the first real round-trip: fails here if MongoDB is down)."""
    global db_client, database
    # tz_aware: datetimes come back as aware UTC, so every API datetime carries its offset (+00:00). A naive value
    # was sent without one and browsers read it as local time (Module 8: questions looked 5 hours old in Karachi).
    db_client = AsyncIOMotorClient(settings.MONGODB_URL, tz_aware=True)
    database = db_client[settings.INTERVIEW_DB_NAME]
    try:
        await create_indexes(database)
        logger.info("Connected to MongoDB (%s)", settings.INTERVIEW_DB_NAME)
    except Exception as exc:  # noqa: BLE001 — the API still starts; /health reports the database state
        logger.error("MongoDB connection/index setup failed: %s", type(exc).__name__)


async def close_mongo_connection() -> None:
    global db_client
    if db_client:
        db_client.close()


async def create_indexes(db) -> None:
    from app.services.llm.client import ensure_llm_indexes

    await ensure_llm_indexes(db)  # llm_limits / llm_cache / llm_usage
    from app.services.interview.sessions import ensure_indexes as ensure_session_indexes

    await ensure_session_indexes(db)  # interview_sessions
    await ensure_log_indexes(db)  # error_logs (Module 10 admin view)


# Copied from AIServices/backend/app/config/database.py (ensure_ttl_index, ensure_log_indexes; 2026-12-04).
TTL_INDEX = "timestamp_ttl"


async def ensure_ttl_index(db, collection: str, days: int | None = None) -> int:
    """Create (or update in place via collMod) the TTL index for log retention."""
    seconds = int(days if days is not None else settings.LOG_RETENTION_DAYS) * 24 * 60 * 60
    if collection not in await db.list_collection_names():
        await db.create_collection(collection)
    indexes = await db[collection].index_information()
    current = indexes.get(TTL_INDEX)
    if current is None:
        await db[collection].create_index([("timestamp", ASCENDING)], name=TTL_INDEX, expireAfterSeconds=seconds)
    elif current.get("expireAfterSeconds") != seconds:
        await db.command({"collMod": collection, "index": {"name": TTL_INDEX, "expireAfterSeconds": seconds}})
    return seconds


async def ensure_log_indexes(db) -> None:
    logs = db["error_logs"]
    await logs.create_index([("timestamp", DESCENDING)], name="timestamp_-1")
    await logs.create_index(
        [("service", ASCENDING), ("level", ASCENDING), ("timestamp", DESCENDING)],
        name="service_1_level_1_timestamp_-1",
    )
    await ensure_ttl_index(db, "error_logs")


def get_database() -> AsyncIOMotorDatabase | None:
    return database
