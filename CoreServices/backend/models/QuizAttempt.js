import mongoose from 'mongoose';

// Module 7: one skill-quiz attempt (full: 20 questions, or practice: 5 MCQ on weak sub-topics). The questions come
// from AIServices (/internal/quiz/assemble) WITH their answers; they stay on the server and are only shown with the
// answers once the attempt is graded. `order` is the option shuffle map of an MCQ: display position i shows
// options[order[i]], and a chosen display index is mapped back through it when scoring.

const { Schema } = mongoose;
const str = (max) => ({ type: String, default: '', maxlength: max });

export const STATUSES = ['in_progress', 'submitted', 'grading', 'graded', 'expired'];
export const MODES = ['full', 'practice', 'role']; // role: Module 7 Part 4b role assessment (skillKey "role:<professionId>")

const questionSchema = new Schema({
  id: { type: String, required: true, maxlength: 64 }, // the AI bank question id
  skill: { type: String, default: undefined, maxlength: 120 }, // role: the skill this question tests
  slot: Number,
  batch: Number,
  type: { type: String, enum: ['mcq', 'short'], required: true },
  difficulty: { type: String, enum: ['easy', 'medium', 'hard'], required: true },
  weight: { type: Number, required: true },
  subtopic: str(200),
  stem: str(400),
  options: { type: [String], default: undefined }, // original order (mcq)
  correctIndex: Number, // into `options` (original order)
  order: { type: [Number], default: undefined }, // shuffle map (mcq)
  keyPoints: { type: [String], default: undefined }, // short
  explanation: str(400),
  promptRef: str(60),
}, { _id: false });

const answerSchema = new Schema({
  questionId: { type: String, required: true, maxlength: 64 },
  choice: { type: Number, default: null }, // display index (mcq)
  text: { type: String, default: '', maxlength: 1000 }, // short
  savedAt: Date,
}, { _id: false });

const perQuestionSchema = new Schema({
  questionId: String,
  type: String,
  subtopic: String,
  earned: Number,
  max: Number,
  correct: Boolean, // mcq
  score: Number, // short: the AI score 0-1
  covered: Number,
  total: Number,
  coveredKeyPoints: { type: [Number], default: undefined },
  feedback: str(300),
}, { _id: false });

const quizAttemptSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  skill: { type: String, required: true, maxlength: 120 },
  skillKey: { type: String, required: true, maxlength: 120 }, // Core's key: lower-case, single spaces
  aiSkillKey: str(120), // AIServices' normalised key (aliases applied)
  mode: { type: String, enum: MODES, required: true },
  status: { type: String, enum: STATUSES, default: 'in_progress' },
  fromAttemptId: { type: Schema.Types.ObjectId, default: undefined }, // practice: the graded full attempt
  // role: the career match it assesses and the skills chosen from it (held = matched in the career match).
  professionId: { type: String, default: undefined, maxlength: 120 },
  roleTitle: { type: String, default: undefined, maxlength: 200 },
  skills: {
    type: [{ skill: String, skillKey: String, requirement: String, held: Boolean, matchStatus: String, _id: false }],
    default: undefined,
  },
  subtopics: { type: [String], default: [] },
  subtopicsSource: str(20),
  questions: { type: [questionSchema], default: [] },
  answers: { type: [answerSchema], default: [] },
  startedAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true },
  submittedAt: Date,
  gradedAt: Date,
  gradingRetries: { type: Number, default: 0 },
  // The background grading job that owns this attempt: claimed atomically (findOneAndUpdate) and renewed before each
  // try, so a restart, a GET and a second process never grade the same attempt twice. Expired lease = nobody owns it.
  gradingLease: { token: { type: String, default: undefined }, until: { type: Date, default: undefined } },
  gradingError: { code: str(60), message: str(300) },
  promptRefs: { topics: str(60), questions: { type: [String], default: [] }, grade: str(60) },
  result: {
    earned: Number,
    total: Number,
    percent: Number,
    level: { type: String, default: undefined },
    passMark: { type: Number, default: undefined }, // full quizzes: the pass mark in use when graded (Configuration page)
    bySubtopic: { type: [{ subtopic: String, earned: Number, total: Number, percent: Number, weak: Boolean, _id: false }],
      default: undefined },
    weakSubtopics: { type: [String], default: undefined },
    // role: readiness per skill (strong ≥ 70, partial 50-69, gap < 50) and held / missing from the career match
    bySkill: { type: [{ skill: String, held: Boolean, earned: Number, total: Number, percent: Number, label: String,
      questions: Number, partialCoverage: Boolean, _id: false }],
      default: undefined },
    perQuestion: { type: [perQuestionSchema], default: undefined },
  },
}, { timestamps: true, collection: 'quizattempts' });

quizAttemptSchema.index({ userId: 1, skillKey: 1, status: 1 });
quizAttemptSchema.index({ userId: 1, skillKey: 1, mode: 1, startedAt: -1 }); // daily counts
// At most one in-progress attempt per user and skill, even under concurrent requests.
quizAttemptSchema.index({ userId: 1, skillKey: 1 }, { unique: true, partialFilterExpression: { status: 'in_progress' },
  name: 'one_in_progress_per_skill' });

const QuizAttempt = mongoose.model('QuizAttempt', quizAttemptSchema);
export default QuizAttempt;
