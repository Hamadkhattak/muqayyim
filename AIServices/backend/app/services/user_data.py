"""
Account deletion: every piece of a user's data in AIServices (ai_db + uploaded CV files). Called only by CoreServices
when an account is deleted (DELETE /internal/users/{user_id}/data, X-Internal-Key). Idempotent: running it again
deletes nothing more and still succeeds, so Core can retry a failed attempt.

Removed: the skill profile (user_skill_profiles), quiz seen-records (quiz_seen), the career-match cache
(career_matches), parsed CV data (cv_parsed_data), the upload records (cv_uploads) and the uploaded CV files they point
to, cached LLM outputs (llm_cache), LLM usage records (llm_usage) and the user's quota counters (llm_limits "user:…").
Kept: shared data (skill vectors, the quiz question bank, professions) and global counters (no user link).
Logs: counts only — never the user id, file names or contents.
"""

import logging
import os
from pathlib import Path
from typing import Iterable

from app.config.settings import settings
from app.services.embeddings.user_profiles import delete_user_skills
from app.services.llm import cache as llm_cache
from app.services.llm.limits import LIMITS
from app.services.llm.usage import USAGE
from app.services.matching.service import CAREER_MATCHES
from app.services.quiz.bank import delete_user_seen

logger = logging.getLogger(__name__)

CV_PARSED = "cv_parsed_data"
CV_UPLOADS = "cv_uploads"  # one record per uploaded file: {user_id, file_name, uploaded_at} (so files can be removed)


def _upload_dir() -> Path:
    return Path(settings.UPLOAD_DIRECTORY).resolve()


def _delete_upload(name: str) -> bool:
    """Delete one uploaded file by its stored path or name — only inside UPLOAD_DIRECTORY (never anything else)."""
    if not name:
        return False
    base = _upload_dir()
    candidate = Path(name)
    path = (candidate if candidate.is_absolute() else Path(os.getcwd()) / candidate).resolve()
    if path.parent != base:
        path = (base / candidate.name).resolve()
    if path.parent != base or not path.is_file():
        return False
    path.unlink()
    return True


def _names(values: Iterable) -> set:
    return {str(v) for v in values if v}


async def delete_user_data(db, user_id: str) -> dict:
    """→ counts of what was removed."""
    user = str(user_id)
    ref = llm_cache.user_ref(user)
    files = _names([d.get("file_path") async for d in db[CV_PARSED].find({"user_id": user}, {"file_path": 1})])
    files |= _names([d.get("file_name") async for d in db[CV_UPLOADS].find({"user_id": user}, {"file_name": 1})])
    files_deleted = sum(1 for f in files if _delete_upload(f))
    counts = {
        "skill_profile": int(await delete_user_skills(user, db)),
        "quiz_seen": await delete_user_seen(db, user),
        "career_matches": (await db[CAREER_MATCHES].delete_many({"user_id": user})).deleted_count,
        "cv_parsed_data": (await db[CV_PARSED].delete_many({"user_id": user})).deleted_count,
        "cv_uploads": (await db[CV_UPLOADS].delete_many({"user_id": user})).deleted_count,
        "cv_files": files_deleted,
        "llm_cache": await llm_cache.delete_user(db, ref),
        "llm_usage": (await db[USAGE].delete_many({"user_ref": ref})).deleted_count,
        "llm_limits": (await db[LIMITS].delete_many({"_id": {"$regex": f"^user:{ref}:"}})).deleted_count,
    }
    logger.info("account data deleted: %s", " ".join(f"{k}={v}" for k, v in counts.items()))
    return counts


async def record_upload(db, user_id: str, file_name: str, uploaded_at) -> None:
    """Remember which user uploaded which file (so account deletion can remove it)."""
    await db[CV_UPLOADS].insert_one({"user_id": str(user_id), "file_name": file_name, "uploaded_at": uploaded_at})
