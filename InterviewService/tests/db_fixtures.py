"""A real, throwaway MongoDB database (interview_db_test) bound to the test's event loop."""

import pytest
from motor.motor_asyncio import AsyncIOMotorClient

from app.config import database as database_module
from app.config.settings import settings

TEST_DB = "interview_db_test"


@pytest.fixture
async def real_db(monkeypatch):
    client = AsyncIOMotorClient(settings.MONGODB_URL, serverSelectionTimeoutMS=3000, tz_aware=True)
    db = client[TEST_DB]
    await client.drop_database(TEST_DB)
    monkeypatch.setattr(database_module, "database", db)
    yield db
    await client.drop_database(TEST_DB)
    client.close()
