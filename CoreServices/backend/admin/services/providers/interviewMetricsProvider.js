import { interviewStats } from '../adminServiceClient.js';

// Module 8 in the admin dashboard (FR12.1 "interviews conducted"): counts from InterviewService
// (GET /internal/stats/interviews). InterviewService down → the provider throws and the tile shows "unavailable".
export class InterviewMetricsProvider {
  async getMetrics() {
    const res = await interviewStats();
    if (!res.ok) throw new Error('InterviewService unavailable');
    return res.data; // { total, completed, inProgress, abandoned, expired }
  }
}
