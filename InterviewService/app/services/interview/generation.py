"""
The LLM calls of the mock interview (Module 8), through the copied LLM client (interview key profile):

- plan(role, avoid, user_id)                      interview_questions@v8: the 7-slot plan (category + topic) and only
                                                  question 1 in full; no cache, temperature 0.6
- evaluate(ictx, question, answer_text, source, state, user_id)
                                                  interview_answer_eval@v11: answerType (good / partial / off_topic /
                                                  dont_know / clarify_request / non_answer), scores, the next
                                                  interviewer move (followUp + basedOn), transition, note,
                                                  nextQuestion; no cache, temperature 0.2
- evaluate_followup(ictx, question, answers, followups_asked, source, state, user_id)
                                                  interview_followup_eval@v10: ONE combined evaluation of all the real
                                                  answers to the question (same fields)

state (the conversation on this question): {followUpsAsked, rephrasesSoFar, clarificationAsked, scaffoldAsked,
curiosityAsked, topicTimeLeftSec, alreadyAddressed (points the candidate already covered), askedOnThisQuestion (the
follow-ups / rephrasings already asked — a repeat is rejected: followup_repeated)} — the model decides when to stop probing; code enforces the time budget and a hidden
safety cap. Every call counts toward the per-user daily quota only with INTERVIEW_LIMITS_ENABLED.
- next_question(ictx, previous, user_id)          interview_next_question@v5: the next slot's question when the
                                                  evaluation gave none (or none was made); temperature 0.5
- report(session, user_id)                        interview_report@v7 (an interviewer's debrief; strengths from what the candidate did)

One standard level (no difficulty choice): questions are pitched at a job-ready candidate for the career, built on
the role's skills (Core picks the candidate's own option where a requirement has alternatives).

ictx (the interview context, built by sessions): {role: {title, requirements}, plan: [{category, topic}],
next_slot: {slot, category, topic} | None, notes: [{question, note}], asked: [question texts], used_transitions, used_scaffolds} —
notes, never the candidate's earlier answers. All user text goes through prompts.data_block (minimised, delimited).

Evaluations are validated with TurnEvaluation (validation context: category, source, expected points, the
candidate's answers for the basedOn quote check, the transitions already used); after the corrective retry a
follow-up / transition that is still not acceptable is dropped / blanked (salvage LooseTurnEvaluation → partial=True). An answer that stays invalid
otherwise raises GenerationFailed (503, a code per call). Other LLM errors pass through as LLMError.
"""

from typing import List, Optional

from app.config import interview as cfg
from app.config.settings import settings
from app.services.llm.client import get_llm_client
from app.services.llm.errors import LLMError, LLMInvalidOutput
from app.services.llm.prompts import data_block
from app.services.interview import schemas

SOURCE_RULES = {
    "text": 'The answers were typed. "confidence" must be null.',
    "speech": ('The answers were spoken and transcribed by the browser: ignore missing punctuation and small transcription '
               'errors. The transcript hides pauses and hesitations; STATE.latestAnswerPauses gives the measured long pauses '
               '(over 2 s) and the share of silence of the latest answer. "confidence" (0-100) is LANGUAGE confidence only: '
               'decisive, committed wording ("I would…", "I chose…") vs hedging ("maybe", "I\'m not sure", "I guess", '
               'self-corrections, vague phrases). Pace, pauses and posture are measured elsewhere — do not guess them.'),
}


class GenerationFailed(LLMError):
    status = 503

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def _role_block(role: dict) -> str:
    return data_block("role", {"title": role.get("title") or "", "skills": list(role.get("requirements") or [])[:10]})


def _context_values(ictx: dict) -> dict:
    return {
        "role": _role_block(ictx["role"]),
        "plan": data_block("plan", list(ictx["plan"])),
        "next_slot": data_block("next_slot", ictx.get("next_slot")),
        "notes": data_block("notes", list(ictx.get("notes") or [])),
        "asked": data_block("asked", list(ictx.get("asked") or [])),
    }


def _avoid_keys(ictx: dict) -> List[str]:
    return [schemas.norm(t) for t in list(ictx.get("asked") or []) + list(ictx.get("avoid") or [])]


def _question_context(ictx: dict) -> dict:
    """Validation context of a next question: not a duplicate of an asked or avoided question."""
    return {"avoid_keys": _avoid_keys(ictx)}


def _quota() -> bool:
    """Count the call toward the per-user daily AI quota only when the daily limits are on."""
    return settings.INTERVIEW_LIMITS_ENABLED


async def plan(role: dict, avoid: List[str], user_id: str):
    """→ (plan [{category, topic}] in STRUCTURE order, question 1 (NextQuestion), prompt_ref)"""
    values = {
        "role": _role_block(role),
        "order": data_block("order", list(cfg.STRUCTURE)),
        "avoid": data_block("avoid", list(avoid)),
    }
    context = {"order": list(cfg.STRUCTURE), "avoid_keys": [schemas.norm(t) for t in avoid]}
    try:
        result = await get_llm_client().generate_json(
            "interview_questions", "interview_questions", schemas.InterviewPlan, user_id=user_id, values=values,
            max_output_tokens=2048, temperature=0.6, validation_context=context, count_user_quota=_quota(),
            use_cache=False)
    except LLMInvalidOutput:
        raise GenerationFailed("INTERVIEW_GENERATION_FAILED",
                               "We could not prepare your interview questions right now. Please try again.")
    return [s.model_dump() for s in result.data.plan], result.data.question, result.prompt_ref


async def _evaluate(prompt: str, values: dict, question: dict, source: str, answers_text: str, ictx: dict, state: dict,
                    user_id: str):
    context = {"category": question["category"], "source": source, "expected": question["expectedPoints"],
               "asked_on_question": list(state.get("askedOnThisQuestion") or []),
               "answers_text": answers_text, "used_transitions": [schemas.norm(t) for t in ictx.get("used_transitions") or []],
               "used_scaffolds": [schemas.norm(t) for t in ictx.get("used_scaffolds") or []]}
    try:
        result = await get_llm_client().generate_json(
            prompt, prompt, schemas.TurnEvaluation, user_id=user_id, values=values, max_output_tokens=1536,
            temperature=0.2, validation_context=context, salvage=schemas.LooseTurnEvaluation,
            count_user_quota=_quota(), use_cache=False)
    except LLMInvalidOutput:
        raise GenerationFailed("INTERVIEW_EVALUATION_FAILED", "We could not evaluate this answer right now. Please try again.")
    # result.partial: after the corrective retry the loose schema dropped an unacceptable follow-up / transition
    return result.data, result.prompt_ref, result.partial


def _question_values(ictx: dict, question: dict, source: str, state: dict) -> dict:
    return {
        **_context_values(ictx),
        "source_rule": SOURCE_RULES[source],
        "question": data_block("question", {"text": question["text"], "category": question["category"]}),
        "expected": data_block("expected_points", list(question["expectedPoints"])),
        "state": data_block("state", state),
        "used_transitions": data_block("used_transitions", list(ictx.get("used_transitions") or [])),
        "used_scaffolds": data_block("used_scaffolds", list(ictx.get("used_scaffolds") or [])),
    }


async def evaluate(ictx: dict, question: dict, answer_text: str, source: str, state: dict, user_id: str):
    """The main answer → (TurnEvaluation, prompt_ref, salvaged)."""
    values = {**_question_values(ictx, question, source, state), "answer": data_block("answer", {"text": answer_text})}
    return await _evaluate("interview_answer_eval", values, question, source, answer_text, ictx, state, user_id)


async def evaluate_followup(ictx: dict, question: dict, answers: List[str], followups_asked: List[str], source: str,
                            state: dict, user_id: str):
    """All answers so far (main + follow-ups) → ONE combined (TurnEvaluation, prompt_ref, salvaged)."""
    values = {
        **_question_values(ictx, question, source, state),
        "followups_asked": data_block("followups_asked", list(followups_asked)),
        "answers": "\n".join(data_block(f"answer_{i + 1}", {"text": a}) for i, a in enumerate(answers)),
    }
    return await _evaluate("interview_followup_eval", values, question, source, " ".join(answers), ictx, state, user_id)


def valid_next(raw, ictx: dict) -> Optional[schemas.NextQuestion]:
    """The evaluation's nextQuestion when it passes the question checks (length, 3-5 points, no URL, new), else None."""
    if not isinstance(raw, dict):
        return None
    try:
        return schemas.NextQuestion.model_validate(raw, context=_question_context(ictx))
    except Exception:  # noqa: BLE001 — any invalid shape → the separate next-question call
        return None


async def next_question(ictx: dict, previous: dict, user_id: str):
    """previous: {answerType, skipped} of the question before → (NextQuestion, prompt_ref)."""
    values = {**_context_values(ictx), "previous": data_block("previous", previous)}
    try:
        result = await get_llm_client().generate_json(
            "interview_next_question", "interview_next_question", schemas.NextQuestion, user_id=user_id, values=values,
            max_output_tokens=1024, temperature=0.5, validation_context=_question_context(ictx),
            count_user_quota=_quota(), use_cache=False)
    except LLMInvalidOutput:
        raise GenerationFailed("INTERVIEW_GENERATION_FAILED", "We could not prepare the next question right now. Please try again.")
    return result.data, result.prompt_ref


async def report(session: dict, user_id: str):
    results = []
    for q in session["questions"]:
        ev = q.get("evaluation") or {}
        results.append({"question": q["idx"] + 1, "category": q["category"], "skipped": bool(ev.get("skipped")),
                        "answerType": ev.get("answerType"), "noClearAnswer": bool(ev.get("noClearAnswer")),
                        "offTopic": bool(q.get("offTopic")), "followUpsAsked": int(ev.get("followUpsAsked") or 0),
                        "scores": ev.get("scores") or {}, "feedback": ev.get("feedback") or "", "note": q.get("note")})
    values = {
        "interview": data_block("interview", {"role": session.get("roleTitle") or session.get("domain"),
                                              "mode": session["mode"],
                                              "overall": session.get("overall") or {}}),
        "results": data_block("results", results),
    }
    try:
        result = await get_llm_client().generate_json(
            "interview_report", "interview_report", schemas.InterviewReport, user_id=user_id, values=values,
            max_output_tokens=1024, temperature=0.3, count_user_quota=_quota())
    except LLMInvalidOutput:
        raise GenerationFailed("INTERVIEW_REPORT_FAILED", "We could not write your interview report right now. Please try again.")
    return result.data, result.prompt_ref
