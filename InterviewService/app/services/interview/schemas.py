"""
LLM output schemas of the mock interview (Module 8), validated in code; failed checks are reported by NAME only
(client.NAMED_CHECKS): url_found, too_long, plan_mismatch, points_count, duplicate_question, points_not_from_expected,
score_rules, reveals_points, followup_not_grounded, transition_reused, scaffold_reused, followup_repeated,
reply_too_long, strength_mentions_metrics, question_greeting. The client gives one corrective retry, then
LLMInvalidOutput — or, for evaluations, salvage=LooseTurnEvaluation: an unacceptable follow-up is dropped (the
interview moves on) and an unacceptable transition becomes "" (the caller uses a neutral line).

Understanding the candidate is the MODEL's job (answerType, follow-ups, rephrasing). Code only enforces hard output
guarantees: the schema, no URLs, length limits, expected points never quoted in a follow-up or transition, the
follow-up's "basedOn" quote really appears in the candidate's answers, and no transition used twice in an interview.
The one input rule in code: an answer with no letters at all (has_letters) is treated as empty (no AI call).
"""

import re
from typing import Any, List, Literal, LiteralString, Optional, cast

from pydantic import BaseModel, ConfigDict, Field, ValidationInfo, field_validator, model_validator
from pydantic_core import PydanticCustomError

from app.services.llm import text_checks

QUESTION_MIN, QUESTION_MAX = 20, 400
POINT_MAX, MIN_POINTS, MAX_POINTS = 200, 3, 5
FEEDBACK_MAX = 600
SUMMARY_MAX, ITEM_MAX, MIN_ITEMS, MAX_ITEMS = 800, 200, 3, 5
FOLLOWUP_MAX, TRANSITION_MAX, NOTE_MAX, TOPIC_MAX = 300, 120, 200, 80
QUOTE_MIN_WORDS, QUOTE_MAX_WORDS = 2, 12
ANSWER_TYPES = ("good", "partial", "off_topic", "dont_know", "clarify_request", "candidate_question", "non_answer")
REPLY_MAX_SENTENCES = 2  # the interviewer's brief reply to a candidate's question
STRENGTHS_MIN, STRENGTHS_MAX = 1, 4
_METRIC_WORDS = re.compile(r"\bscores?\b|%|\bmetrics?\b|\bpercent", re.I)
_GREETING = re.compile(r"^\W*(hi|hello|hey|welcome|good (morning|afternoon|evening)|thanks for (joining|coming)|"
                       r"thank you for (joining|coming)|nice to meet|great to (have|meet))\b|\bwelcome to\b", re.I)


def sentence_count(text: Optional[str]) -> int:
    return len([p for p in re.split(r"(?<=[.!?])\s+", (text or "").strip()) if p.strip()])


def is_greeting(text: Optional[str]) -> bool:
    """A question that starts with a greeting or welcome (the opening line comes from code)."""
    return bool(_GREETING.search(text or ""))
GROUNDED_TYPES = ("partial", "good")  # a probe / a curiosity follow-up refers to what the candidate said


def norm(text: str) -> str:
    """Comparison key for duplicates and point matching: lower-case, single spaces, no trailing punctuation."""
    return text_checks.key(text)


def has_letters(text: Optional[str]) -> bool:
    """False for input without a single letter (".......", ",", ";.;.;.") — treated as empty, no AI call."""
    return any(c.isalpha() for c in (text or ""))


def _squash(text: Optional[str]) -> str:
    """Case- and whitespace-insensitive form for the quote check (curly apostrophes as straight ones)."""
    return " ".join((text or "").lower().replace("\u2019", "'").split())


def quote_found(quote: Optional[str], answers_text: Optional[str]) -> bool:
    """The follow-up's basedOn: 2-12 words that appear exactly (case / whitespace aside) in the candidate's answers."""
    q = _squash(quote).strip(" .,;:!?\"'")
    return QUOTE_MIN_WORDS <= len(q.split()) <= QUOTE_MAX_WORDS and q in _squash(answers_text)


_ACK = re.compile(r"^(?:(?:got it|okay|ok|sure|alright|all right|right|thanks|thank you|i see|understood|no problem|"
                  r"no worries|fair enough|great|good)\b[\s,.;:!—–-]*)+")


def prompt_key(text: Optional[str]) -> str:
    """A follow-up's comparison form: lower-case, punctuation removed, a leading acknowledgement ("Got it —") removed."""
    low = re.sub(r"[^\w\s]", " ", (text or "").lower().replace("\u2019", "'").replace("'", ""))
    low = " ".join(low.split())
    return _ACK.sub("", low).strip()


def reveals_points(text: Optional[str], expected) -> bool:
    """An expected point quoted verbatim (case / punctuation aside) in an interviewer line."""
    line = norm(text or "")
    return any(norm(p) and norm(p) in line for p in expected or [])


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


# ── questions ─────────────────────────────────────────────────────────────────
class NextQuestion(_Strict):
    """One main question: text + 3-5 expectedPoints (the first question, and every adaptive next question)."""
    text: str
    expectedPoints: List[str]

    @field_validator("text")
    @classmethod
    def _text(cls, value: str) -> str:
        value = text_checks.check_text(value, QUESTION_MAX, "a question")
        if len(value) < QUESTION_MIN:
            raise ValueError(f"a question must have at least {QUESTION_MIN} characters")
        return value

    @field_validator("expectedPoints")
    @classmethod
    def _points(cls, value: List[str]) -> List[str]:
        points = [text_checks.check_text(p, POINT_MAX, "an expected point") for p in value]
        points = [p for p in points if p]
        if not MIN_POINTS <= len(points) <= MAX_POINTS or len({norm(p) for p in points}) != len(points):
            raise PydanticCustomError("points_count", "each question needs 3 to 5 different expectedPoints")
        return points

    @model_validator(mode="after")
    def _new(self, info: ValidationInfo):
        if norm(self.text) in set((info.context or {}).get("avoid_keys") or ()):
            raise PydanticCustomError("duplicate_question", "every question must be new")
        return self


class GeneratedQuestion(NextQuestion):
    category: Literal["technical", "problem_solving", "behavioural"]


class PlanSlot(_Strict):
    category: Literal["technical", "problem_solving", "behavioural"]
    topic: str

    @field_validator("topic")
    @classmethod
    def _topic(cls, value: str) -> str:
        value = text_checks.check_text(value, TOPIC_MAX, "a topic")
        if not value:
            raise ValueError("a topic is empty")
        return value


class InterviewPlan(_Strict):
    """interview_questions: the plan of all slots (category + short topic, in ORDER) and question 1 in full."""
    plan: List[PlanSlot]
    question: NextQuestion

    @model_validator(mode="after")
    def _against_the_order(self, info: ValidationInfo):
        if is_greeting(self.question.text):
            raise PydanticCustomError("question_greeting", "question 1 must not greet or welcome the candidate")
        order = (info.context or {}).get("order")
        if order is not None and [s.category for s in self.plan] != list(order):
            raise PydanticCustomError("plan_mismatch", "the plan must have exactly the categories in ORDER")
        if len({norm(s.topic) for s in self.plan}) != len(self.plan):
            raise PydanticCustomError("plan_mismatch", "every topic must be different")
        return self


# ── answer evaluation ─────────────────────────────────────────────────────────
class AnswerEvaluation(_Strict):
    technicalAccuracy: int = Field(..., ge=0, le=100)
    problemSolving: Optional[int] = Field(None, ge=0, le=100)
    clarity: int = Field(..., ge=0, le=100)
    confidence: Optional[int] = Field(None, ge=0, le=100)
    coveredPoints: List[str] = Field(default_factory=list)
    missedPoints: List[str] = Field(default_factory=list)
    feedback: str

    @field_validator("feedback")
    @classmethod
    def _feedback(cls, value: str) -> str:
        return text_checks.check_text(value, FEEDBACK_MAX, "feedback")

    @field_validator("coveredPoints", "missedPoints")
    @classmethod
    def _points(cls, value: List[str]) -> List[str]:
        return [text_checks.check_text(p, POINT_MAX, "a point") for p in value]

    @model_validator(mode="after")
    def _rules(self, info: ValidationInfo):
        ctx = info.context or {}
        category, source = ctx.get("category"), ctx.get("source")
        if category is not None and (self.problemSolving is None) != (category != "problem_solving"):
            raise PydanticCustomError("score_rules", "problemSolving only for problem_solving questions")
        if source is not None and (self.confidence is None) != (source == "text"):
            raise PydanticCustomError("score_rules", "confidence null for typed answers, a number for spoken ones")
        expected = {norm(p): p for p in ctx.get("expected") or []}
        if expected:
            covered = [norm(p) for p in self.coveredPoints]
            missed = [norm(p) for p in self.missedPoints]
            if any(k not in expected for k in covered + missed) or set(covered) & set(missed) \
                    or len(set(covered)) != len(covered) or len(set(missed)) != len(missed):
                raise PydanticCustomError("points_not_from_expected", "covered / missed points must come from EXPECTED_POINTS")
            # Store the expected points' own spelling.
            self.coveredPoints = [expected[k] for k in covered]
            self.missedPoints = [expected[k] for k in missed]
        return self


def follow_up_problem(follow_up: str, based_on: Optional[str], answer_type: str, ctx: dict) -> Optional[str]:
    """The named check an interviewer follow-up fails, or None: it never quotes an expected point; a probe or a
    curiosity follow-up (partial / good) gives basedOn, a 2-12 word quote that appears in the candidate's answers
    (any other follow-up that gives basedOn must quote correctly too)."""
    if reveals_points(follow_up, ctx.get("expected")):
        return "reveals_points"
    if (answer_type in GROUNDED_TYPES or based_on) and not quote_found(based_on, ctx.get("answers_text")):
        return "followup_not_grounded"
    if answer_type == "dont_know" and norm(follow_up) in set(ctx.get("used_scaffolds") or ()):
        return "scaffold_reused"
    if prompt_key(follow_up) in {prompt_key(p) for p in ctx.get("asked_on_question") or ()}:
        return "followup_repeated"
    if answer_type == "candidate_question" and sentence_count(follow_up) > REPLY_MAX_SENTENCES:
        return "reply_too_long"
    return None


def transition_problem(transition: Optional[str], ctx: dict) -> Optional[str]:
    if not transition:
        return None
    if reveals_points(transition, ctx.get("expected")):
        return "reveals_points"
    if norm(transition) in set(ctx.get("used_transitions") or ()):
        return "transition_reused"
    return None


class TurnEvaluation(AnswerEvaluation):
    """The evaluation of a whole question so far (all real answers to it) with the interviewer's next move:
    answerType (good / partial / off_topic / dont_know / clarify_request / non_answer), followUp (a probe, a redirect,
    a curiosity follow-up, a scaffold, a rephrased question — or null), basedOn (the quote a probe / curiosity
    follow-up builds on), a short transition, a private note and nextQuestion (validated separately by the caller)."""
    answerType: Literal["good", "partial", "off_topic", "dont_know", "clarify_request", "candidate_question", "non_answer"]
    followUp: Optional[str] = None
    containsAnswer: bool = False  # candidate_question: the reply also contained a (part) answer → evaluated too
    basedOn: Optional[str] = None
    transition: str = ""
    note: Optional[str] = None
    nextQuestion: Optional[Any] = None

    @field_validator("followUp")
    @classmethod
    def _follow_up(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        return text_checks.check_text(value, FOLLOWUP_MAX, "the follow-up question") or None

    @field_validator("basedOn")
    @classmethod
    def _based_on(cls, value: Optional[str]) -> Optional[str]:
        return text_checks.clean(value) or None if isinstance(value, str) else None

    @field_validator("transition")
    @classmethod
    def _transition(cls, value: str) -> str:
        return text_checks.check_text(value or "", TRANSITION_MAX, "the transition")

    @field_validator("note", mode="before")
    @classmethod
    def _note(cls, value) -> Optional[str]:
        """Lenient: a private note is cut to its limit and dropped when it holds a web address (never a retry)."""
        if not isinstance(value, str) or not value.strip():
            return None
        value = text_checks.shorten(value, NOTE_MAX)
        return None if text_checks.has_url(value) else value

    @model_validator(mode="after")
    def _interviewer_lines(self, info: ValidationInfo):
        ctx = info.context or {}
        if self.answerType == "non_answer":
            self.followUp = None
        if self.followUp:
            problem = follow_up_problem(self.followUp, self.basedOn, self.answerType, ctx)
            if problem:
                # the check name is one of the fixed names in follow_up_problem (cast for the type checker only)
                raise PydanticCustomError(cast(LiteralString, problem), "the follow-up question is not acceptable")
        problem = transition_problem(self.transition, ctx)
        if problem:
            raise PydanticCustomError(cast(LiteralString, problem), "the transition is not acceptable")
        return self


class LooseTurnEvaluation(TurnEvaluation):
    """Salvage (after the corrective retry): an unacceptable follow-up is dropped (the interview moves on), an
    unacceptable transition becomes "" (the caller uses a neutral line); every other rule still applies."""

    @field_validator("followUp")
    @classmethod
    def _follow_up(cls, value: Optional[str]) -> Optional[str]:
        if not isinstance(value, str) or text_checks.has_url(value) or len(value) > FOLLOWUP_MAX:
            return None
        return text_checks.clean(value) or None

    @field_validator("transition")
    @classmethod
    def _transition(cls, value: str) -> str:
        value = text_checks.clean(value or "")
        return "" if text_checks.has_url(value) or len(value) > TRANSITION_MAX else value

    @model_validator(mode="after")
    def _interviewer_lines(self, info: ValidationInfo):
        ctx = info.context or {}
        if self.answerType == "non_answer" or (self.followUp and follow_up_problem(self.followUp, self.basedOn,
                                                                                    self.answerType, ctx)):
            self.followUp = None
        if transition_problem(self.transition, ctx):
            self.transition = ""
        return self


# ── report ────────────────────────────────────────────────────────────────────
class InterviewReport(_Strict):
    summary: str
    strengths: List[str]
    improvements: List[str]

    @field_validator("summary")
    @classmethod
    def _summary(cls, value: str) -> str:
        value = text_checks.check_text(value, SUMMARY_MAX, "the summary")
        if not value:
            raise ValueError("the summary is empty")
        return value

    @field_validator("strengths")
    @classmethod
    def _strengths(cls, value: List[str]) -> List[str]:
        """1-4 strengths based on what the candidate said or did — never on system scores or metrics."""
        items = [x for x in (text_checks.check_text(i, ITEM_MAX, "an item") for i in value) if x]
        if not STRENGTHS_MIN <= len(items) <= STRENGTHS_MAX:
            raise ValueError("1 to 4 strengths")
        if any(_METRIC_WORDS.search(i) for i in items):
            raise PydanticCustomError("strength_mentions_metrics", "a strength must describe what the candidate did, not a score")
        return items

    @field_validator("improvements")
    @classmethod
    def _items(cls, value: List[str]) -> List[str]:
        items = [x for x in (text_checks.check_text(i, ITEM_MAX, "an item") for i in value) if x]
        if not MIN_ITEMS <= len(items) <= MAX_ITEMS:
            raise ValueError("3 to 5 items")
        return items
