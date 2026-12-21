"""Audit 2026-12-05 H6: every datetime AIServices returns is timezone-aware UTC (an offset in the JSON), as in
InterviewService — the database client is tz_aware and new timestamps are written with timezone.utc."""

import inspect
from datetime import datetime, timezone

import httpx
import pytest
from fastapi import FastAPI

from app.config import database
from app.middleware.auth import get_current_user
from app.models.cv_model import CVParsedDataModel, ParsedDataModel
from app.routes import cv_routes
from tests.db_fixtures import real_db  # noqa: F401 — pytest fixture

USER = "507f1f77bcf86cd799439011"


def test_the_database_client_is_timezone_aware():
    assert "tz_aware=True" in inspect.getsource(database.connect_to_mongo)


def test_new_cv_records_are_stamped_in_utc():
    record = CVParsedDataModel(user_id=USER, file_name="x.pdf", file_path="x.pdf", parsed_data=ParsedDataModel())
    assert record.upload_date.tzinfo is not None and record.upload_date.utcoffset().total_seconds() == 0


async def test_the_cv_upload_date_is_returned_with_an_offset(real_db, monkeypatch):  # noqa: F811
    await real_db.cv_parsed_data.insert_one({"user_id": USER, "upload_date": datetime(2026, 12, 4, 4, 22, tzinfo=timezone.utc),
                                             "parsing_status": "parsed", "parsed_data": {}})
    monkeypatch.setattr(cv_routes, "get_database", lambda: real_db)
    app = FastAPI()
    app.include_router(cv_routes.router)
    app.dependency_overrides[get_current_user] = lambda: {"user_id": USER, "role": "JobSeeker"}
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as c:
        body = (await c.get("/api/cv/latest")).json()
    assert body["uploadDate"] in ("2026-12-04T04:22:00Z", "2026-12-04T04:22:00+00:00")
