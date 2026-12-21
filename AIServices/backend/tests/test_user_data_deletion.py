"""Account deletion in AIServices (audit 2026-12-05 C2, H2): DELETE /internal/users/{user_id}/data removes every piece
of the user's data — skill profile, quiz seen-records, career-match cache, parsed CV data, upload records and the
uploaded files, LLM cache / usage / quota counters — and nothing of another user. Idempotent; needs X-Internal-Key."""

from datetime import datetime, timezone

import httpx
import pytest
from fastapi import FastAPI

from app.config.settings import settings
from app.routes import internal_routes
from app.services import user_data
from app.services.llm import cache as llm_cache
from tests.db_fixtures import real_db  # noqa: F401 — pytest fixture

KEY = {"X-Internal-Key": "test-internal-key"}
ALICE = "507f1f77bcf86cd799439011"
BOB = "507f1f77bcf86cd799439022"


@pytest.fixture
async def db(real_db, monkeypatch, tmp_path):  # noqa: F811
    monkeypatch.setattr(settings, "UPLOAD_DIRECTORY", str(tmp_path))
    monkeypatch.setattr(internal_routes, "get_database", lambda: real_db)
    import app.services.embeddings.user_profiles as profiles
    monkeypatch.setattr(profiles, "get_database", lambda: real_db)
    return real_db


def client():
    app = FastAPI()
    app.include_router(internal_routes.router)
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")


async def seed(db, tmp_path, user):
    """One document in every per-user collection, two uploaded files (one parsed, one only uploaded)."""
    ref = llm_cache.user_ref(user)
    parsed, unparsed = tmp_path / f"{user}-parsed.pdf", tmp_path / f"{user}-unparsed.docx"
    parsed.write_bytes(b"%PDF cv")
    unparsed.write_bytes(b"docx cv")
    now = datetime.now(timezone.utc)
    await db.user_skill_profiles.insert_one({"user_id": user, "skills": [{"name": "Python", "key": "python"}]})
    await db.quiz_seen.insert_one({"user_id": user, "skill_key": "python", "question_ids": ["q1"]})
    await db.career_matches.insert_one({"user_id": user, "cache_key": "k", "results": []})
    await db.cv_parsed_data.insert_one({"user_id": user, "file_path": str(parsed), "parsed_data": {"skills": []}})
    await user_data.record_upload(db, user, str(unparsed), now)
    await user_data.record_upload(db, user, str(parsed), now)
    await db.llm_cache.insert_one({"user_ref": ref, "key": f"c-{user}", "value": "x"})
    await db.llm_usage.insert_one({"user_ref": ref, "feature": "cv_assist", "at": now})
    await db.llm_limits.insert_one({"_id": f"user:{ref}:2026-12-05", "count": 3})
    return parsed, unparsed


COLLECTIONS = ("user_skill_profiles", "quiz_seen", "career_matches", "cv_parsed_data", "cv_uploads")


async def count_for(db, user):
    ref = llm_cache.user_ref(user)
    counts = {c: await db[c].count_documents({"user_id": user}) for c in COLLECTIONS}
    counts["llm_cache"] = await db.llm_cache.count_documents({"user_ref": ref})
    counts["llm_usage"] = await db.llm_usage.count_documents({"user_ref": ref})
    counts["llm_limits"] = await db.llm_limits.count_documents({"_id": {"$regex": f"^user:{ref}:"}})
    return counts


async def test_deleting_a_user_removes_all_their_data_and_files_only(db, tmp_path):
    a_files = await seed(db, tmp_path, ALICE)
    b_files = await seed(db, tmp_path, BOB)
    await db.llm_limits.insert_one({"_id": "rpd:2026-12-05", "count": 40})  # a global counter (no user link)
    async with client() as c:
        res = await c.delete(f"/internal/users/{ALICE}/data", headers=KEY)
    assert res.status_code == 200
    data = res.json()["data"]
    assert data["cv_files"] == 2 and data["cv_uploads"] == 2 and data["career_matches"] == 1 and data["llm_limits"] == 1
    assert set((await count_for(db, ALICE)).values()) == {0}
    assert not any(f.exists() for f in a_files)
    # Another user is untouched; global counters stay.
    assert await count_for(db, BOB) == {"user_skill_profiles": 1, "quiz_seen": 1, "career_matches": 1, "cv_parsed_data": 1,
                                        "cv_uploads": 2, "llm_cache": 1, "llm_usage": 1, "llm_limits": 1}
    assert all(f.exists() for f in b_files)
    assert await db.llm_limits.count_documents({"_id": "rpd:2026-12-05"}) == 1


async def test_it_is_idempotent_needs_the_key_and_a_valid_id(db, tmp_path):
    await seed(db, tmp_path, ALICE)
    async with client() as c:
        assert (await c.delete(f"/internal/users/{ALICE}/data")).status_code == 401
        assert (await c.delete(f"/internal/users/{ALICE}/data", headers={"X-Internal-Key": "wrong"})).status_code == 403
        assert (await c.delete("/internal/users/not-an-id/data", headers=KEY)).json()["code"] == "INVALID_USER_ID"
        first = await c.delete(f"/internal/users/{ALICE}/data", headers=KEY)
        again = await c.delete(f"/internal/users/{ALICE}/data", headers=KEY)
    assert first.status_code == again.status_code == 200
    assert set(again.json()["data"].values()) == {0}


async def test_files_outside_the_upload_folder_are_never_deleted(db, tmp_path):
    outside = tmp_path.parent / "outside-cv.pdf"
    outside.write_bytes(b"not ours")
    try:
        await db.cv_uploads.insert_one({"user_id": ALICE, "file_name": str(outside)})
        await db.cv_uploads.insert_one({"user_id": ALICE, "file_name": "../../etc/passwd"})
        counts = await user_data.delete_user_data(db, ALICE)
        assert outside.exists() and counts["cv_files"] == 0 and counts["cv_uploads"] == 2
    finally:
        outside.unlink(missing_ok=True)
