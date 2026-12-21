"""
Mock interview scoring (Module 8) — pure functions only, no I/O. All scores are 0-100 integers (None = not measured).

Per answer
- Speech answers only: wpm = words ÷ (durationSec / 60), durationSec = the answer time from the first recognised word
  to submit (silences included; pauses are measured separately); not measured below 10 words or 10 s, and shown
  capped to 40-250; fillerCount = filler words / phrases from the config list.
- Sanity cap: the technical and problem-solving scores used are min(LLM value, 20 + 80 × covered / expected), and an
  answer under 15 words is capped at 20. Skipped or empty answers score 0 everywhere (no LLM call).

Categories
- Technical = average technical score of the technical questions.
- Problem-Solving = average problem-solving score of the problem_solving questions.
- Communication: per answer, speech = 60 % clarity + 40 % delivery, text = clarity; averaged over all questions.
  Delivery: 110-160 wpm = 100; below, 100 × wpm / 110; above, 100 × 160 / wpm; minus a filler penalty
  (5 points per filler per 100 words, at most 40).
- Confidence (video mode; None in text mode or with fewer than 2 answered main questions) = the average over the
  answered spoken main questions (skipped ones excluded) of: 40 % Delivery + 40 % Presence + 20 % Language; without
  Presence (no visual data) 65 % Delivery + 35 % Language (cfg.CONFIDENCE_WEIGHTS*):
  - Delivery (0-100) = 35 % pauses + 35 % silence + 20 % pace + 10 % fillers (curves in delivery() and
    app/config/interview.py — speech-to-text hides pauses, so they are measured from timing in the browser);
  - Presence (0-100): 35 % attention on screen + 25 % upright & centred + 20 % face present + 20 % head stability,
    only when at least PRESENCE_MIN_FRAMES frames were analysed (on the candidate's device);
  - Language: the model's judgement of decisive, committed wording vs hedging (its "confidence" field), capped at
    25 for answers classified dont_know / non_answer; clarification requests and questions to the interviewer are
    not part of Language or Delivery.
  The same parts are also computed per spoken question (confidence_parts) for the report.
- Overall total = average of the available categories. Everything rounded to integers.

Prompting penalty (per question, at completion): technical and problem-solving lose
PROMPTING_PENALTY_PER_PROBE per probing follow-up that was needed, at most PROMPTING_PENALTY_MAX (never below 0).
"""

import re
from typing import Iterable, List, Optional

from app.config import interview as cfg
from app.config.interview import FILLER_WORDS

SHORT_ANSWER_WORDS = 15
SHORT_ANSWER_CAP = 20
WPM_LOW, WPM_HIGH = 110, 160
FILLER_PENALTY_PER_100_WORDS = 5
FILLER_PENALTY_MAX = 40

_WORD = re.compile(r"[A-Za-z0-9][A-Za-z0-9'+#.-]*")
_FILLERS = [re.compile(r"(?<![A-Za-z0-9'])" + r"\s+".join(map(re.escape, f.split())) + r"(?![A-Za-z0-9'])", re.I)
            for f in FILLER_WORDS]


def word_count(text: Optional[str]) -> int:
    return len(_WORD.findall(text or ""))


def filler_count(text: Optional[str]) -> int:
    return sum(len(p.findall(text or "")) for p in _FILLERS)


MIN_PACE_WORDS, MIN_PACE_SEC = 10, 10  # shorter answers say nothing reliable about pace
WPM_DISPLAY = (40, 250)  # the shown wpm is kept in a sane range


def raw_wpm(text: Optional[str], duration_sec: Optional[float]) -> Optional[float]:
    """Words per minute over the answer time (first recognised word → submit, silences included; pauses are measured
    separately), or None for fewer than MIN_PACE_WORDS words or under MIN_PACE_SEC seconds."""
    words = word_count(text)
    if not duration_sec or duration_sec < MIN_PACE_SEC or words < MIN_PACE_WORDS:
        return None
    return words / (duration_sec / 60)


def wpm(text: Optional[str], duration_sec: Optional[float]) -> Optional[int]:
    """The displayed wpm: raw_wpm capped to WPM_DISPLAY (None when pace is not measurable)."""
    rate = raw_wpm(text, duration_sec)
    return None if rate is None else int(round(max(WPM_DISPLAY[0], min(WPM_DISPLAY[1], rate))))


def capped(value: Optional[int], covered: int, expected: int, words: int) -> Optional[int]:
    """The sanity cap for the technical / problem-solving scores."""
    if value is None:
        return None
    limit = 20 + 80 * covered / expected if expected > 0 else 100
    result = min(value, limit)
    if words < SHORT_ANSWER_WORDS:
        result = min(result, SHORT_ANSWER_CAP)
    return round(result)


def filler_penalty(fillers: int, words: int) -> float:
    if words <= 0:
        return 0.0
    return min(FILLER_PENALTY_MAX, FILLER_PENALTY_PER_100_WORDS * fillers * 100 / words)


def delivery_score(words_per_minute: Optional[int], fillers: int, words: int) -> Optional[float]:
    if words_per_minute is None:
        return None
    if WPM_LOW <= words_per_minute <= WPM_HIGH:
        pace = 100.0
    elif words_per_minute < WPM_LOW:
        pace = 100.0 * words_per_minute / WPM_LOW
    else:
        pace = 100.0 * WPM_HIGH / words_per_minute
    return max(0.0, pace - filler_penalty(fillers, words))


def _avg(values: Iterable[Optional[float]]) -> Optional[float]:
    vals = [v for v in values if v is not None]
    return sum(vals) / len(vals) if vals else None


def _round(value: Optional[float]) -> Optional[int]:
    return None if value is None else int(round(value))


def presence(metrics: Optional[dict], weights: Optional[dict] = None, min_frames: Optional[int] = None) -> Optional[float]:
    """One spoken answer's Presence (0-100) from its on-device indicators, or None without enough analysed frames."""
    weights = weights or cfg.PRESENCE_WEIGHTS
    min_frames = cfg.PRESENCE_MIN_FRAMES if min_frames is None else min_frames
    if not metrics or int(metrics.get("framesAnalysed") or 0) < min_frames:
        return None
    if any(metrics.get(k) is None for k in weights):
        return None  # never trust missing values
    return sum(w * float(metrics[k]) for k, w in weights.items())


PRESENCE_KEYS = ("attentionOnScreenPct", "uprightCenteredPct", "facePresentPct", "headStability")


def presence_summary(metrics_list: List[Optional[dict]]) -> Optional[dict]:
    """The averages over the spoken answers with enough frames (None without); calibrated = every one was calibrated."""
    valid = [m for m in metrics_list if presence(m) is not None]
    if not valid:
        return None
    avg = lambda key: int(round(sum(float(m.get(key) or 0) for m in valid) / len(valid)))  # noqa: E731
    return {**{k: avg(k) for k in PRESENCE_KEYS}, "blinkRatePerMin": avg("blinkRatePerMin"),
            "score": int(round(sum(presence(m) for m in valid) / len(valid))), "answers": len(valid),
            "calibrated": all(bool(m.get("calibrated")) for m in valid)}


def _piecewise(value: float, points: List[tuple]) -> float:
    """Linear interpolation through (x, score) points sorted by x; flat outside."""
    if value <= points[0][0]:
        return float(points[0][1])
    for (x0, y0), (x1, y1) in zip(points, points[1:]):
        if value <= x1:
            return y0 + (y1 - y0) * (value - x0) / (x1 - x0)
    return float(points[-1][1])


def delivery(answers: List[dict], weights: Optional[dict] = None, scales: Optional[dict] = None) -> dict:
    """Delivery (0-100) of spoken answers [{text, durationSec, speechMetrics?}] = 35 % pauses + 35 % silence + 20 % pace
    + 10 % fillers (cfg.DELIVERY_WEIGHTS / DELIVERY_SCALES); a component without data is left out and the others are
    rescaled. → {score, longPausesPerMin, silenceRatio, fillersPerMin, wpm}."""
    weights, scales = weights or cfg.DELIVERY_WEIGHTS, scales or cfg.DELIVERY_SCALES
    speaking = sum(a.get("durationSec") or 0 for a in answers)
    fillers = sum(filler_count(a.get("text")) for a in answers)
    timed = [a for a in answers if a.get("speechMetrics")]
    answer_sec = sum(a["speechMetrics"].get("answerSec") or 0 for a in timed)
    total_sec = answer_sec + sum(a.get("durationSec") or 0 for a in answers if not a.get("speechMetrics"))
    parts, details = {}, {"longPausesPerMin": None, "silenceRatio": None, "fillersPerMin": None, "wpm": None}
    if answer_sec > 0:
        pauses_per_min = sum(a["speechMetrics"].get("longPauseCount") or 0 for a in timed) / (answer_sec / 60)
        silence = sum((a["speechMetrics"].get("silenceRatio") or 0) * (a["speechMetrics"].get("answerSec") or 0)
                      for a in timed) / answer_sec
        parts["pauses"] = _piecewise(pauses_per_min, [(0, 100), (scales["pausesZeroPerMin"], 0)])
        parts["silence"] = _piecewise(silence, [(scales["silenceOk"], 100), (scales["silenceMid"], scales["silenceMidScore"]),
                                                (scales["silenceZero"], 0)])
        details.update(longPausesPerMin=round(pauses_per_min, 1), silenceRatio=round(silence, 2))
    if total_sec > 0 and answers:
        per_min = fillers / (total_sec / 60)
        parts["fillers"] = max(0.0, 100 - scales["fillerPenaltyPerMin"] * per_min)
        details["fillersPerMin"] = round(per_min, 1)
    text = " ".join(a.get("text") or "" for a in answers)
    rate = raw_wpm(text, speaking)  # None → pace is ignored
    if rate is not None:
        parts["pace"] = 100.0 if WPM_LOW <= rate <= WPM_HIGH else 100.0 * (rate / WPM_LOW if rate < WPM_LOW else WPM_HIGH / rate)
        details["wpm"] = wpm(text, speaking)
    used = {k: w for k, w in weights.items() if k in parts}
    score = sum(w * parts[k] for k, w in used.items()) / sum(used.values()) if used else None
    return {"score": _round(score), **details}


def combine_confidence(delivery_score: Optional[float], presence_score: Optional[float],
                       language: Optional[float]) -> Optional[int]:
    """Confidence = 40 % Delivery + 40 % Presence + 20 % Language; without Presence 65 % Delivery + 35 % Language
    (a part without a value is left out and the others rescaled)."""
    values = {"delivery": delivery_score, "presence": presence_score, "language": language}
    weights = cfg.CONFIDENCE_WEIGHTS if presence_score is not None else cfg.CONFIDENCE_WEIGHTS_NO_PRESENCE
    used = {k: w for k, w in weights.items() if values.get(k) is not None}
    if not used:
        return None
    return _round(sum(w * values[k] for k, w in used.items()) / sum(used.values()))


def confidence_parts(spoken_answers: List[dict], language: Optional[float], presence_score: Optional[float],
                     presence_details: Optional[dict] = None) -> dict:
    """{confidence, delivery {score + details}, presence {score + details} | None, language} — overall or per question."""
    d = delivery(spoken_answers)
    return {"confidence": combine_confidence(d["score"], presence_score, language), "delivery": d,
            "presence": ({"score": _round(presence_score), **(presence_details or {})} if presence_score is not None else None),
            "language": _round(language)}


def pace(answers: List[dict]) -> Optional[dict]:
    """The overall speaking pace over spoken answers [{text, durationSec}]: {wpm, fillerCount, words, seconds}."""
    words = sum(word_count(a.get("text")) for a in answers)
    seconds = sum(a.get("durationSec") or 0 for a in answers)
    if not answers or not words:
        return None
    return {"wpm": wpm(" ".join(a.get("text") or "" for a in answers), seconds), "words": words,
            "seconds": round(seconds, 1), "fillerCount": sum(filler_count(a.get("text")) for a in answers)}


def prompting_penalty(probes: int, per: int = 5, cap: int = 15) -> int:
    """Points taken off a question's technical / problem-solving score for the probing follow-ups it needed."""
    return min(cap, per * max(0, int(probes or 0)))


def penalised(scores: dict, penalty: int) -> dict:
    """The scores with the penalty applied to technical and problemSolving (None stays None, never below 0)."""
    out = dict(scores or {})
    for key in ("technical", "problemSolving"):
        if out.get(key) is not None:
            out[key] = max(0, out[key] - penalty)
    return out


def answer_communication(answer: dict) -> float:
    """Per-answer communication: speech = 60 % clarity + 40 % delivery; text (or no measurable pace) = clarity."""
    scores = answer.get("scores") or {}
    clarity = scores.get("clarity") or 0
    if answer.get("source") == "speech" and not answer.get("skipped"):
        delivery = delivery_score(answer.get("wpm"), answer.get("fillerCount") or 0, word_count(answer.get("text")))
        if delivery is not None:
            return 0.6 * clarity + 0.4 * delivery
    return float(clarity)


def overall(questions: List[dict], answers: List[dict], mode: str) -> dict:
    """{technical, communication, problemSolving, confidence, total} for a finished interview."""
    by_idx = {a["qIdx"]: a for a in answers}
    tech, solving, comm = [], [], []
    for q in questions:
        a = by_idx.get(q["idx"]) or {"skipped": True, "scores": {}}
        scores = a.get("scores") or {}
        if q["category"] == "technical":
            tech.append(scores.get("technical") or 0)
        if q["category"] == "problem_solving":
            solving.append(scores.get("problemSolving") or 0)
        comm.append(answer_communication(a))

    confidence = None
    if mode != "text":
        confidence = confidence_breakdown(questions, answers)["confidence"]

    result = {
        "technical": _round(_avg(tech)),
        "communication": _round(_avg(comm)),
        "problemSolving": _round(_avg(solving)),
        "confidence": _round(confidence),
    }
    result["total"] = _round(_avg(result.values()))
    return result


WEAK_TYPES = ("dont_know", "non_answer")


def question_language(entry: dict) -> Optional[float]:
    """The question's Language: the model's language confidence, capped at LANGUAGE_CAP_WEAK when the answer was
    classified dont_know / non_answer (or ended as "I don't know" / no clear answer)."""
    value = (entry.get("scores") or {}).get("confidence")
    if value is None:
        return None
    weak = entry.get("answerType") in WEAK_TYPES or entry.get("dontKnow") or entry.get("noClearAnswer")
    return min(value, cfg.LANGUAGE_CAP_WEAK) if weak else value


MIN_ANSWERED_FOR_CONFIDENCE = 2


def answered(entry: dict) -> bool:
    """A main question the candidate really answered (not skipped, not a non-answer)."""
    return not entry.get("skipped") and entry.get("answerType") != "non_answer" and not entry.get("noClearAnswer")


def confidence_breakdown(questions: List[dict], answers: List[dict]) -> dict:
    """The interview's Confidence: the average of the per-question Confidence of the SPOKEN main questions only —
    skipped questions are excluded (they still score 0 in Technical, Problem-Solving and Communication) and typed
    answers are not part of it. With fewer than MIN_ANSWERED_FOR_CONFIDENCE answered questions (not skipped, not
    non_answer) Confidence is None ("not enough answers"). Entries: [{qIdx, skipped, scores, answerType, dontKnow,
    noClearAnswer, deliveryTurns (spoken answers without clarification requests / questions to the interviewer),
    presence, visuals}]. → {confidence, delivery, presence, language (aggregated over the spoken answers),
    answeredQuestions, perQuestion}."""
    by_idx = {a["qIdx"]: a for a in answers}
    per_question, values, spoken = {}, [], []
    for q in questions:
        e = by_idx.get(q["idx"]) or {"skipped": True}
        if e.get("skipped") or not e.get("deliveryTurns"):
            continue  # skipped, or typed in a video interview: not part of Confidence
        details = presence_summary(e.get("visuals") or [])
        parts = confidence_parts(e["deliveryTurns"], question_language(e), e.get("presence"),
                                 {k: details[k] for k in (*PRESENCE_KEYS, "calibrated")} if details else None)
        spoken.append(e)
        per_question[q["idx"]] = parts
        values.append(parts["confidence"] if parts["confidence"] is not None else 0)
    answered_count = sum(1 for e in spoken if answered(e))
    if not spoken:
        return {"confidence": None, "delivery": None, "presence": None, "language": None, "answeredQuestions": 0,
                "perQuestion": {}}
    details = presence_summary([m for e in spoken for m in e.get("visuals") or []])
    aggregated = confidence_parts([t for e in spoken for t in e["deliveryTurns"]], _avg(question_language(e) for e in spoken),
                                  _avg(e.get("presence") for e in spoken),
                                  {k: details[k] for k in (*PRESENCE_KEYS, "calibrated")} if details else None)
    confidence = _round(_avg(values)) if answered_count >= MIN_ANSWERED_FOR_CONFIDENCE else None
    return {**aggregated, "confidence": confidence, "answeredQuestions": answered_count, "perQuestion": per_question}
