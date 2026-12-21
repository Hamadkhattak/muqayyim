"""
Skill sub-topics for quizzes (Module 7).

get_or_create_topics(skill, hint_subtopics=None):
  - hint given (e.g. the learning-path module's sub-topics) → cleaned, de-duplicated, each cut to 60 characters,
    at most 8; used as they are (not cached: a hint belongs to one path);
  - else ai_db.skill_topics (keyed by the normalised skill) → reused for every user;
  - else the LLM (prompt skill_topics, feature quiz_topics → the "assessment" key profile): 4-8 sub-topics, each
    at most 60 characters, unique, no URLs; stored with the prompt reference and created_at.
Only the skill name goes to the model.
"""

from datetime import datetime, timezone
from typing import List, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator
from pydantic_core import PydanticCustomError
from pymongo.errors import DuplicateKeyError

from app.config.database import get_database
from app.services.embeddings.normalise import normalise_skill
from app.services.llm.client import get_llm_client
from app.services.llm.prompts import data_block
from app.services.quiz import text as qtext

FEATURE, PROMPT = "quiz_topics", "skill_topics"
TOPICS = "skill_topics"
MIN_TOPICS, MAX_TOPICS, MAX_TOPIC_CHARS = 4, 8, 60


class InvalidSkill(ValueError):
    pass


class SkillTopics(BaseModel):
    model_config = ConfigDict(extra="forbid")
    subtopics: List[str] = Field(..., min_length=MIN_TOPICS, max_length=MAX_TOPICS)

    @field_validator("subtopics")
    @classmethod
    def _topics(cls, value: List[str]) -> List[str]:
        out, seen = [], set()
        for item in value:
            item = qtext.check_text(item, MAX_TOPIC_CHARS, "a sub-topic")
            if len(item) < 2:
                raise ValueError("a sub-topic must have at least 2 characters")
            if qtext.key(item) in seen:
                raise PydanticCustomError("duplicate_subtopic", "every sub-topic must be different")
            seen.add(qtext.key(item))
            out.append(item)
        return out


def normalise_hints(hints: Optional[List[str]]) -> List[str]:
    out, seen = [], set()
    for raw in hints or []:
        item = qtext.shorten(raw, MAX_TOPIC_CHARS)
        if len(item) < 2 or qtext.has_url(item) or qtext.key(item) in seen:
            continue
        seen.add(qtext.key(item))
        out.append(item)
        if len(out) == MAX_TOPICS:
            break
    return out


def skill_identity(skill: str):
    key, name = normalise_skill(skill)
    if not key:
        raise InvalidSkill("skill name is empty")
    return key, name


async def get_or_create_topics(skill: str, hint_subtopics: Optional[List[str]] = None, *, user_id: Optional[str] = None,
                               db=None) -> dict:
    """{skill_key, skill, subtopics, source: hint | cache | llm, prompt_ref}."""
    key, name = skill_identity(skill)
    hints = normalise_hints(hint_subtopics)
    if hints:
        return {"skill_key": key, "skill": name, "subtopics": hints, "source": "hint", "prompt_ref": None}
    db = db if db is not None else get_database()
    doc = await db[TOPICS].find_one({"skill_key": key})
    if doc:
        return {"skill_key": key, "skill": doc.get("skill") or name, "subtopics": doc["subtopics"], "source": "cache",
                "prompt_ref": doc.get("prompt_ref")}
    result = await get_llm_client().generate_json(FEATURE, PROMPT, SkillTopics, user_id=user_id,
                                                  values={"skill": data_block("skill", {"skill": name})},
                                                  max_output_tokens=512)
    topics = list(result.data.subtopics)
    # $setOnInsert: a concurrent request that stored the topics first wins; both then use the stored list.
    try:
        await db[TOPICS].update_one({"skill_key": key}, {"$setOnInsert": {
            "skill_key": key, "skill": name, "subtopics": topics, "prompt_ref": result.prompt_ref,
            "created_at": datetime.now(timezone.utc)}}, upsert=True)
    except DuplicateKeyError:  # two first upserts raced on the unique index; the stored one is read below
        pass
    stored = await db[TOPICS].find_one({"skill_key": key}) or {"subtopics": topics, "prompt_ref": result.prompt_ref}
    return {"skill_key": key, "skill": name, "subtopics": stored["subtopics"], "source": "llm",
            "prompt_ref": stored.get("prompt_ref")}
