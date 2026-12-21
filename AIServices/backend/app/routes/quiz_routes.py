"""
Internal quiz routes (Module 7), called only by CoreServices (X-Internal-Key; never proxied by the gateway). The user
is X-User-Id (from Core's verified JWT). Core checks AI consent before calling.

  POST /internal/quiz/assemble
       {skill, hint_subtopics?: [str], mode: "full" | "practice", weak_subtopics?: [str] (practice: 1-5)}
       → {success, data: {skill, skill_key, mode, subtopics, subtopics_source, blueprint, prompt_refs, reused,
          generated, questions: [{id, slot, batch, type, difficulty, weight, subtopic, stem, options?,
          correct_index?, key_points?, explanation, prompt_ref, source}]}}
       The answers are included (internal only: Core grades and must not forward them before submission).

  POST /internal/quiz/grade
       {attempt_id, automatic_retry?: bool, items: [{question_id, answer_text (≤ 1000)}] (1-4, short answers)}
       → {success, data: {attempt_id, prompt_ref, items: [{question_id, score (0-1), covered, total,
          covered_key_points, feedback}]}}
       Unknown / non-short-answer question id → 422 UNKNOWN_QUESTION; invalid model answer twice → 502
       QUIZ_GRADING_FAILED. automatic_retry (Core's background retry) does not count against the user's quota.

  POST /internal/quiz/assemble_role
       {skills: [str] (1-10)} → {success, data: {skills: [{skill, skill_key, subtopics_source, questions}], reused,
          generated, unfilled, prompt_refs, questions: [{id, slot, skill, skill_key, type: "mcq", difficulty, weight,
          subtopic, stem, options, correct_index, explanation, prompt_ref, source}]}}
       3 MCQ per skill (easy / medium / hard), unseen bank questions first, the rest in at most 2 batched LLM calls.

Errors: 400 INVALID_USER_ID, 422 VALIDATION_ERROR, 503 DATABASE_UNAVAILABLE / MODEL_LOADING,
502 QUIZ_GENERATION_FAILED, and the LLM errors (503 ASSESSMENT_KEY_MISSING / LLM_DISABLED / LLM_UNAVAILABLE,
429 LLM_RATE_LIMITED / LLM_QUOTA_EXCEEDED with Retry-After, 504 LLM_TIMEOUT).
"""

from typing import Annotated, List, Literal, Optional

from fastapi import APIRouter, Depends, Header
from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.config.database import get_database
from app.middleware.internal_auth import require_internal_key
from app.routes.llm_routes import USER_ID, _error, llm_error
from app.services.embeddings.model import ModelNotReady
from app.services.llm.errors import LLMError
from app.services.quiz import assemble as quiz_assemble
from app.services.quiz import grading as quiz_grading
from app.services.quiz import role as quiz_role
from app.services.quiz.blueprint import BlueprintError, MAX_WEAK_SUBTOPICS
from app.services.quiz.topics import InvalidSkill

router = APIRouter(prefix="/internal/quiz", tags=["Internal"], dependencies=[Depends(require_internal_key)])
Text = Annotated[str, Field(max_length=200)]


class AssembleRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    skill: str = Field(..., min_length=1, max_length=120)
    hint_subtopics: Optional[List[Text]] = Field(None, max_length=20)
    mode: Literal["full", "practice"] = "full"
    weak_subtopics: Optional[List[Text]] = Field(None, max_length=MAX_WEAK_SUBTOPICS)

    @model_validator(mode="after")
    def _practice_needs_weak(self):
        if self.mode == "practice" and not [w for w in (self.weak_subtopics or []) if w.strip()]:
            raise ValueError("practice mode needs weak_subtopics")
        return self


@router.post("/assemble")
async def assemble_route(body: AssembleRequest, user_id: Optional[str] = Header(default=None, alias="X-User-Id")):
    if not user_id or not USER_ID.match(user_id):
        return _error(400, "INVALID_USER_ID", "X-User-Id (set by CoreServices) is required")
    db = get_database()
    if db is None:
        return _error(503, "DATABASE_UNAVAILABLE", "Database not available")
    try:
        data = await quiz_assemble.assemble(skill=body.skill, user_id=user_id, mode=body.mode,
                                            hint_subtopics=body.hint_subtopics, weak_subtopics=body.weak_subtopics, db=db)
    except (InvalidSkill, BlueprintError) as exc:
        return _error(422, "VALIDATION_ERROR", str(exc))
    except ModelNotReady:
        return _error(503, "MODEL_LOADING", "The embedding model is still loading. Please try again shortly.")
    except LLMError as exc:
        return llm_error(exc)
    return {"success": True, "data": data}


@router.post("/grade")
async def grade_route(body: quiz_grading.GradeRequest, user_id: Optional[str] = Header(default=None, alias="X-User-Id")):
    if not user_id or not USER_ID.match(user_id):
        return _error(400, "INVALID_USER_ID", "X-User-Id (set by CoreServices) is required")
    db = get_database()
    if db is None:
        return _error(503, "DATABASE_UNAVAILABLE", "Database not available")
    try:
        data = await quiz_grading.grade(body, user_id, db)
    except quiz_grading.UnknownQuestion:
        return _error(422, "UNKNOWN_QUESTION", "A question to grade was not found.")
    except LLMError as exc:
        return llm_error(exc)
    return {"success": True, "data": data}


class AssembleRoleRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    skills: List[Text] = Field(..., min_length=1, max_length=quiz_role.MAX_SKILLS)


@router.post("/assemble_role")
async def assemble_role_route(body: AssembleRoleRequest, user_id: Optional[str] = Header(default=None, alias="X-User-Id")):
    if not user_id or not USER_ID.match(user_id):
        return _error(400, "INVALID_USER_ID", "X-User-Id (set by CoreServices) is required")
    db = get_database()
    if db is None:
        return _error(503, "DATABASE_UNAVAILABLE", "Database not available")
    try:
        data = await quiz_role.assemble_role(skills=body.skills, user_id=user_id, db=db)
    except BlueprintError as exc:
        return _error(422, "VALIDATION_ERROR", str(exc))
    except ModelNotReady:
        return _error(503, "MODEL_LOADING", "The embedding model is still loading. Please try again shortly.")
    except LLMError as exc:
        return llm_error(exc)
    return {"success": True, "data": data}
