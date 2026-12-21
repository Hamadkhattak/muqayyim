"""
Mock interview configuration (Module 8). Plain constants, read by the services and routes; change them here.
"""

# Interviews are for the user's SELECTED careers (Profile.targetRoles still in their matches), read from CoreServices
# (GET /internal/users/:id/interview-roles): { roleId, title, requirements: up to 10 skill names }.
ROLE_ID_PATTERN = r"^(onet|esco|curated|manual):[A-Za-z0-9._-]{1,100}$"  # the same profession ids as Core
MODES = ["text", "video"]  # video: the browser transcribes speech (Web Speech API); answers always arrive as text

CATEGORIES = ["technical", "problem_solving", "behavioural"]
# The main questions, in interview order: a behavioural warm-up, technical questions of increasing depth, problem
# solving, a behavioural close.
STRUCTURE = ["behavioural", "technical", "technical", "technical", "problem_solving", "problem_solving", "behavioural"]
QUESTION_COUNT = len(STRUCTURE)
# Follow-ups: the MODEL decides when to stop probing (answer sufficient, the candidate can't go further, the next probe
# would repeat one, the topic time is used). Code only enforces the topic time budget (the candidate's answer time on
# the question, rephrase requests not counted) and a hidden safety cap — neither is shown to the candidate.
TOPIC_TIME_BUDGET_SEC = {"behavioural": 240, "technical": 360, "problem_solving": 360}
FOLLOWUP_SAFETY_CAP = 5  # follow-ups per question, never shown
# Prompting penalty: the technical / problem-solving score of a question loses this much per probing follow-up that
# was needed (partial / off-topic answers; not rephrases, clarifications, scaffolds or curiosity follow-ups).
PROMPTING_PENALTY_PER_PROBE = 5
PROMPTING_PENALTY_MAX = 15
MAX_REPHRASES = 2
# Confidence (video mode; text mode N/A) = CONFIDENCE_WEIGHTS of three measured parts — Delivery (timing and speech:
# long pauses, silence, fillers, pace, skips), Presence (on-device camera indicators) and Language (the model's
# judgement of decisive vs hedging wording). Without Presence (no visual data): CONFIDENCE_WEIGHTS_NO_PRESENCE.
CONFIDENCE_WEIGHTS = {"delivery": 0.40, "presence": 0.40, "language": 0.20}
CONFIDENCE_WEIGHTS_NO_PRESENCE = {"delivery": 0.65, "language": 0.35}
# Delivery (0-100) = the weighted components below (each 0-100); a component without data (pace below 10 words /
# 10 s, no timing from an older client) is left out and the weights of the others are rescaled:
#   pauses  = 100 at 0 long pauses (> 2 s) per minute, linear down to 0 at pausesZeroPerMin or more
#   silence = 100 up to silenceOk of the answer time silent, silenceMidScore at silenceMid, 0 at silenceZero or more
#             (piecewise linear)
#   pace    = 100 for 110-160 wpm; below 100 × wpm / 110; above 100 × 160 / wpm
#   fillers = 100 − fillerPenaltyPerMin × filler words per minute (low weight: browser speech-to-text drops most fillers)
# Skipped questions are not part of Delivery or Confidence (they score 0 in the other categories).
DELIVERY_WEIGHTS = {"pauses": 0.35, "silence": 0.35, "pace": 0.20, "fillers": 0.10}
DELIVERY_SCALES = {"pausesZeroPerMin": 4, "silenceOk": 0.20, "silenceMid": 0.50, "silenceMidScore": 30, "silenceZero": 0.70,
                   "fillerPenaltyPerMin": 20}
# Language confidence of an answer classified dont_know / non_answer is capped at this.
LANGUAGE_CAP_WEAK = 25
# The candidate asks the interviewer ("what does X mean?", "is that what you're asking?"): a brief reply, then the
# question again — at most this many replies per question (not scored, not a follow-up).
MAX_CANDIDATE_QUESTIONS = 2
# Presence (0-100) of a spoken answer = PRESENCE_WEIGHTS of its on-device indicators, only with at least
# PRESENCE_MIN_FRAMES analysed frames (else no Presence).
PRESENCE_WEIGHTS = {"attentionOnScreenPct": 0.35, "uprightCenteredPct": 0.25, "facePresentPct": 0.20, "headStability": 0.20}
PRESENCE_MIN_FRAMES = 10  # "could you rephrase?" → the same question in simpler words, twice; then the interviewer offers to move on

TIME_LIMIT_SEC = 120  # per main question
FOLLOWUP_TIME_LIMIT_SEC = 90  # per follow-up
MAX_TIME_LIMIT_SEC = 180
GRACE_SEC = 15  # accepted after the limit without being marked late
MAX_INTERVIEWS_PER_DAY = 3  # per user, Asia/Karachi day; a failed generation is not counted (only with INTERVIEW_LIMITS_ENABLED)


def worst_case_llm_calls() -> int:
    """LLM calls one interview can take at most (each counts once toward the per-user quota; corrective retries and the
    fallback model do not): 1 plan (also writes question 1) + per question 1 main answer + FOLLOWUP_SAFETY_CAP
    follow-ups (a scaffold excludes follow-ups) + MAX_REPHRASES rephrase requests + 1 answer to the move-on offer + 1
    answer to the non-answer clarification + MAX_CANDIDATE_QUESTIONS candidate questions; 1 interview_next_question
    fallback for questions 2-7; 1 report. = 1 + 7 × 12 + 6 + 1 = 92."""
    per_question = 1 + FOLLOWUP_SAFETY_CAP + MAX_REPHRASES + 1 + 1 + MAX_CANDIDATE_QUESTIONS
    return 1 + len(STRUCTURE) * per_question + (len(STRUCTURE) - 1) + 1
TIMEZONE_OFFSET_HOURS = 5  # Asia/Karachi (UTC+5, no daylight saving)
EXPIRY_HOURS = 2  # an in_progress interview older than this is expired (lazily, on the next read / create)

MAX_ANSWER_CHARS = 3000
AVOID_LAST = 15  # the user's last question texts for the same role, sent as "do not repeat"

# Filler words / phrases counted in spoken answers (whole words, case-insensitive).
FILLER_WORDS = ["um", "uh", "like", "you know", "basically", "actually", "so", "i mean"]


def category_plan() -> dict:
    """Main questions per category, from STRUCTURE: {technical: 3, problem_solving: 2, behavioural: 2}."""
    return {c: STRUCTURE.count(c) for c in CATEGORIES}


def arrange(items: list, category=lambda q: q.category) -> list:
    """Put generated questions in STRUCTURE order, keeping each category's own order (first behavioural = warm-up,
    technical in the order written = increasing depth)."""
    pools = {c: [q for q in items if category(q) == c] for c in CATEGORIES}
    return [pools[c].pop(0) for c in STRUCTURE]
