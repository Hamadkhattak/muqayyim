"""
Quiz blueprint (Module 7), pure code, no LLM.

Full quiz: 20 questions = 16 MCQ + 4 short answer; difficulty 6 easy / 8 medium / 6 hard with weights 1 / 2 / 3
(40 points); every sub-topic gets at least 2 questions (so at most 10 sub-topics); two generation batches of 10, each
with 3 easy / 4 medium / 3 hard and 2 short answers, and each round-robining over the sub-topics.
Practice: 5 MCQ on the given weak sub-topics only (1 easy / 3 medium / 1 hard), one batch.
"""

from collections import Counter
from dataclasses import asdict, dataclass
from typing import List

EASY, MEDIUM, HARD = "easy", "medium", "hard"
MCQ, SHORT = "mcq", "short"
WEIGHTS = {EASY: 1, MEDIUM: 2, HARD: 3}

FULL_TOTAL, FULL_MCQ, FULL_SHORT = 20, 16, 4
FULL_DIFFICULTY = {EASY: 6, MEDIUM: 8, HARD: 6}
MIN_PER_SUBTOPIC = 2
MAX_SUBTOPICS = FULL_TOTAL // MIN_PER_SUBTOPIC  # 10
BATCHES, BATCH_SIZE = 2, 10
# Positions (in the easy → medium → hard order) of the short-answer slots: 2 medium + 2 hard, 2 per batch.
SHORT_POSITIONS = frozenset({10, 13, 16, 19})

PRACTICE_TOTAL = 5
PRACTICE_DIFFICULTIES = (EASY, MEDIUM, MEDIUM, MEDIUM, HARD)
MAX_WEAK_SUBTOPICS = PRACTICE_TOTAL


class BlueprintError(ValueError):
    pass


@dataclass(frozen=True)
class Slot:
    slot: int  # 1-based position in the quiz
    batch: int  # 1-based generation batch
    type: str
    difficulty: str
    subtopic: str
    weight: int

    def spec(self) -> dict:
        """What the model is asked for (no weight / batch)."""
        return {"slot": self.slot, "type": self.type, "difficulty": self.difficulty, "subtopic": self.subtopic}

    def as_dict(self) -> dict:
        return asdict(self)


def full(subtopics: List[str]) -> List[Slot]:
    if not 1 <= len(subtopics) <= MAX_SUBTOPICS:
        raise BlueprintError(f"a full quiz needs 1 to {MAX_SUBTOPICS} sub-topics")
    order = [d for d, n in FULL_DIFFICULTY.items() for _ in range(n)]
    slots = []
    for i, difficulty in enumerate(order):
        slots.append(Slot(slot=i + 1, batch=1 + i % BATCHES, type=SHORT if i in SHORT_POSITIONS else MCQ,
                          difficulty=difficulty, subtopic=subtopics[(i // BATCHES) % len(subtopics)],
                          weight=WEIGHTS[difficulty]))
    return slots


def practice(weak_subtopics: List[str]) -> List[Slot]:
    if not 1 <= len(weak_subtopics) <= MAX_WEAK_SUBTOPICS:
        raise BlueprintError(f"practice needs 1 to {MAX_WEAK_SUBTOPICS} weak sub-topics")
    return [Slot(slot=i + 1, batch=1, type=MCQ, difficulty=d, subtopic=weak_subtopics[i % len(weak_subtopics)],
                 weight=WEIGHTS[d]) for i, d in enumerate(PRACTICE_DIFFICULTIES)]


def by_batch(slots: List[Slot]) -> dict:
    batches: dict = {}
    for s in slots:
        batches.setdefault(s.batch, []).append(s)
    return dict(sorted(batches.items()))


def summary(slots: List[Slot]) -> dict:
    return {
        "total": len(slots),
        "types": dict(Counter(s.type for s in slots)),
        "difficulty": dict(Counter(s.difficulty for s in slots)),
        "subtopics": dict(Counter(s.subtopic for s in slots)),
        "batches": {b: len(v) for b, v in by_batch(slots).items()},
        "total_points": sum(s.weight for s in slots),
    }
