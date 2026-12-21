"""
Quiz question generation (Module 7): one LLM call per blueprint batch, for the slots still needed only
(prompt quiz_questions, feature quiz_generate → the "assessment" key profile).

Per question: type mcq | short, difficulty, subtopic, stem (≤300), explanation (≤300); mcq: exactly 4 distinct
options + correct_index (0-3, the one correct option); short: 2-5 key_points. Named checks (client.NAMED_CHECKS),
reported by name only: correct_option_invalid, options_not_distinct, subtopic_unknown, slot_mismatch (the answer covers
exactly the requested slots, once each, with their type / difficulty / sub-topic), url_found, too_long, duplicate_stem.
The client's one corrective retry applies; a second invalid answer is QUIZ_GENERATION_FAILED.
Only the skill name, its sub-topics, the slots and bank question texts (to avoid repeats) are sent: never user data.
"""

from typing import Dict, List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, ValidationInfo, field_validator, model_validator
from pydantic_core import PydanticCustomError

from app.services.llm.client import get_llm_client
from app.services.llm.errors import LLMError, LLMInvalidOutput
from app.services.llm.prompts import data_block
from app.services.quiz import text as qtext
from app.services.quiz.blueprint import MCQ, SHORT, Slot

FEATURE, PROMPT = "quiz_generate", "quiz_questions"
MAX_STEM, MAX_EXPLANATION, MAX_OPTION, MAX_KEY_POINT = 300, 300, 150, 150
MCQ_OPTIONS, MIN_KEY_POINTS, MAX_KEY_POINTS = 4, 2, 5
MAX_AVOID, AVOID_CHARS = 30, 160  # role batches: recent bank stems sent as "do not repeat" (bounded prompt size)
# Full / practice batches: per needed sub-topic, that sub-topic's existing stems (narrow skills repeat themselves).
AVOID_PER_SUBTOPIC, AVOID_SHORT_CHARS = 40, 120
MAX_OUTPUT_TOKENS = 6144


class QuizGenerationFailed(LLMError):
    status, code = 502, "QUIZ_GENERATION_FAILED"
    message = "Quiz questions could not be created right now. Please try again."


class GeneratedQuestion(BaseModel):
    model_config = ConfigDict(extra="forbid")
    slot: int
    type: Literal["mcq", "short"]
    difficulty: Literal["easy", "medium", "hard"]
    subtopic: str = Field(..., max_length=200)
    stem: str = Field(..., min_length=10)
    options: Optional[List[str]] = None
    correct_index: Optional[int] = None
    key_points: Optional[List[str]] = None
    explanation: str = Field(..., min_length=5)

    # info.data["slot"]: the slot number (validated first) goes into the error context, so the log can say where.
    @field_validator("stem")
    @classmethod
    def _stem(cls, value: str, info: ValidationInfo) -> str:
        return qtext.check_text(value, MAX_STEM, "a question", info.data.get("slot"))

    @field_validator("explanation")
    @classmethod
    def _explanation(cls, value: str, info: ValidationInfo) -> str:
        return qtext.check_text(value, MAX_EXPLANATION, "an explanation", info.data.get("slot"))

    @field_validator("options")
    @classmethod
    def _options(cls, value: Optional[List[str]], info: ValidationInfo) -> Optional[List[str]]:
        slot = info.data.get("slot")
        return None if value is None else [qtext.check_text(o, MAX_OPTION, "an option", slot) for o in value]

    @field_validator("key_points")
    @classmethod
    def _key_points(cls, value: Optional[List[str]], info: ValidationInfo) -> Optional[List[str]]:
        slot = info.data.get("slot")
        return None if value is None else [qtext.check_text(p, MAX_KEY_POINT, "a key point", slot) for p in value]

    @model_validator(mode="after")
    def _shape(self):
        if self.type == MCQ:
            options = self.options or []
            if len(options) != MCQ_OPTIONS or any(not o for o in options) \
                    or len({qtext.key(o) for o in options}) != MCQ_OPTIONS:
                raise PydanticCustomError("options_not_distinct", "a multiple-choice question needs exactly 4 different options",
                                          {"slot": self.slot})
            if not isinstance(self.correct_index, int) or not 0 <= self.correct_index < MCQ_OPTIONS:
                raise PydanticCustomError("correct_option_invalid", "correct_index must point to the one correct option (0-3)",
                                          {"slot": self.slot})
            self.key_points = None
        else:
            points = [p for p in (self.key_points or []) if p]
            if not MIN_KEY_POINTS <= len(points) <= MAX_KEY_POINTS:
                raise ValueError("a short-answer question needs 2 to 5 key points")
            self.key_points, self.options, self.correct_index = points, None, None
        return self


class QuestionBatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    questions: List[GeneratedQuestion] = Field(..., min_length=1, max_length=10)

    @model_validator(mode="before")
    @classmethod
    def _bare_list(cls, data):
        """quiz_generate only: a reply that is a bare JSON list of questions (seen live: schema:model_type) is taken as
        {"questions": [...]}. Other features' schemas are unchanged and still reject a bare list."""
        return {"questions": data} if isinstance(data, list) else data

    @model_validator(mode="after")
    def _against_the_slots(self, info: ValidationInfo):
        seen = {}
        for q in self.questions:
            k = qtext.key(q.stem)
            if k in seen:
                raise PydanticCustomError("duplicate_stem", "every question must be different", {"slot": q.slot})
            seen[k] = q.slot
        ctx = info.context or {}
        allowed = {qtext.key(s) for s in ctx.get("subtopics", [])}
        for q in self.questions:
            if allowed and qtext.key(q.subtopic) not in allowed:
                raise PydanticCustomError("subtopic_unknown", "use only sub-topics from SUBTOPICS", {"slot": q.slot})
        slots = ctx.get("slots")
        if slots is not None:
            for q in self.questions:
                spec = slots.get(q.slot)
                if spec is None or (q.type, q.difficulty, qtext.key(q.subtopic)) != (
                        spec["type"], spec["difficulty"], qtext.key(spec["subtopic"])):
                    raise PydanticCustomError("slot_mismatch", "answer exactly the slots in SLOTS, once each", {"slot": q.slot})
            got = sorted(q.slot for q in self.questions)
            if got != sorted(slots):  # a slot missing or answered twice (no single slot to name)
                raise PydanticCustomError("slot_mismatch", "answer exactly the slots in SLOTS, once each")
        return self


async def generate_batch(skill: str, subtopics: List[str], slots: List[Slot], *, user_id: Optional[str],
                         avoid_by_subtopic: Optional[Dict[str, List[str]]] = None) -> tuple:
    """(validated questions by slot number, prompt_ref, number of checks the first answer failed) for `slots` (one
    batch). The LLM cache is not used: a retry always gets a fresh answer. `avoid_by_subtopic`: {sub-topic: stems}
    already in the bank for the sub-topics this batch needs (at most AVOID_PER_SUBTOPIC each, shortened). Raises
    QuizGenerationFailed after the corrective retry, or the client's LLMError (disabled, key missing, rate limited…)."""
    avoid = {sub: [qtext.shorten(x, AVOID_SHORT_CHARS) for x in stems[:AVOID_PER_SUBTOPIC]]
             for sub, stems in (avoid_by_subtopic or {}).items() if stems}
    values = {
        "skill": data_block("skill", {"skill": skill}),
        "subtopics": data_block("subtopics", list(subtopics)),
        "slots": data_block("slots", [s.spec() for s in slots]),
        "avoid": data_block("avoid", avoid),
    }
    context = {"subtopics": list(subtopics), "slots": {s.slot: s.spec() for s in slots}}
    try:
        result = await get_llm_client().generate_json(FEATURE, PROMPT, QuestionBatch, user_id=user_id, values=values,
                                                      max_output_tokens=MAX_OUTPUT_TOKENS, temperature=0.5,
                                                      validation_context=context, use_cache=False)
    except LLMInvalidOutput:
        raise QuizGenerationFailed()
    return {q.slot: q for q in result.data.questions}, result.prompt_ref, len(result.reject_reason or [])
