"""Audit 2026-12-05 M7: AIServices answers every HTTPException in the project's error shape
{success: false, code, message} (detail kept for older clients), like Core, Gateway and InterviewService."""

import httpx

from app.main import app


async def test_http_exceptions_use_the_shared_error_shape():
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://localhost") as c:
        no_key = await c.get("/internal/cv/507f1f77bcf86cd799439011/latest")
        missing = await c.get("/no-such-route")
    assert no_key.status_code == 401
    assert no_key.json() == {"success": False, "code": "UNAUTHORIZED", "message": "Missing internal API key",
                             "detail": "Missing internal API key"}
    assert missing.status_code == 404
    assert missing.json()["success"] is False and missing.json()["code"] == "NOT_FOUND" and missing.json()["message"]
