import QuizAttempt from '../../../models/QuizAttempt.js';
import { VERIFIED_LEVELS } from '../../../services/quizScoring.js';

// Module 7 in the admin dashboard: graded skill quizzes (full), how many verified the skill, and role assessments.
export class QuizMetricsProvider {
  async getMetrics() {
    const [taken, passed, practice, roleAssessments] = await Promise.all([
      QuizAttempt.countDocuments({ mode: 'full', status: 'graded' }),
      QuizAttempt.countDocuments({ mode: 'full', status: 'graded', 'result.level': { $in: VERIFIED_LEVELS } }),
      QuizAttempt.countDocuments({ mode: 'practice', status: 'graded' }),
      QuizAttempt.countDocuments({ mode: 'role', status: 'graded' }),
    ]);
    return { taken, passed, practice, roleAssessments };
  }
}
