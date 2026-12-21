import axios from 'axios';
import { logError } from './errorLogger.js';

// Module 8: CoreServices → InterviewService (internal, X-Internal-Key). Account deletion removes the user's mock
// interviews there; best effort: a failure is logged (status only, no details) and never blocks the deletion.

const client = axios.create();
const baseURL = () => process.env.INTERVIEW_SERVICE_URL || 'http://127.0.0.1:8100';
const pending = new Set();

export const deleteUserInterviews = (userId) => {
  const job = client.delete(`${baseURL()}/internal/users/${encodeURIComponent(String(userId))}/interviews`, {
    headers: { 'X-Internal-Key': process.env.INTERNAL_API_KEY || '' }, timeout: 5000, validateStatus: () => true,
  })
    .then((res) => {
      if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
    })
    .catch((err) => logError({ level: 'warning', module: 'internal-client', errorType: 'INTERVIEW_DELETE_FAILED',
      message: `Could not delete the user's mock interviews: ${/^HTTP \d+$/.test(err.message) ? err.message : 'unreachable'}` }))
    .finally(() => pending.delete(job));
  pending.add(job);
  return job;
};

// Tests: wait for the background deletions.
export const flushInterviewDeletes = async () => {
  while (pending.size) await Promise.allSettled([...pending]);
};

// ── Interview summary (Module 9 readiness dashboard) ─────────────────────────
// { completed, lastCompletedAt, latest, trend, byRole[], history[] } → { ok: true, data } or { ok: false } when
// InterviewService is unreachable, slow (5 s) or answers an error. Logs the status only.
const summaryClient = axios.create({ timeout: 5000 });

export const getInterviewSummary = async (userId, req) => {
  try {
    const { data } = await summaryClient.get(
      `${baseURL()}/internal/users/${encodeURIComponent(String(userId))}/interview-summary`,
      { headers: { 'X-Internal-Key': process.env.INTERNAL_API_KEY || '',
        ...(req?.requestId ? { 'X-Request-Id': req.requestId } : {}) } },
    );
    if (!data?.success || !data.data) throw new Error('unexpected body');
    return { ok: true, data: data.data };
  } catch (error) {
    logError({ level: 'warning', module: 'internal-client',
      errorType: error.response ? `INTERVIEW_HTTP_${error.response.status}` : error.code || 'INTERVIEW_UNAVAILABLE',
      message: `InterviewService interview summary failed: ${error.response?.status || error.code || 'unreachable'}`, req });
    return { ok: false };
  }
};

// ── Error-log endpoints (Module 10 admin log view; Module 8 Phase 6) ──────────
// InterviewService keeps its own error_logs (service "interview"); same contract as AIServices' /internal/logs.
// Each returns { ok: true, data } or { ok: false } when InterviewService is unreachable.
const logsClient = axios.create({ timeout: 5000 });
const internalHeaders = () => ({ 'X-Internal-Key': process.env.INTERNAL_API_KEY || '' });

const logsCall = async (operation, request, req) => {
  try {
    const { data } = await request();
    return { ok: true, data };
  } catch (error) {
    if (error.response?.status === 404) return { ok: true, data: null, notFound: true };
    logError({ level: 'warning', module: 'internal-client',
      errorType: error.response ? `INTERVIEW_HTTP_${error.response.status}` : error.code || 'INTERVIEW_UNAVAILABLE',
      message: `InterviewService ${operation} failed: ${error.response?.status || error.code || 'unreachable'}`, req });
    return { ok: false };
  }
};

export const listInterviewErrorLogs = (params, req) =>
  logsCall('error-log list', () => logsClient.get(`${baseURL()}/internal/logs/errors`, { params, headers: internalHeaders() }), req);

export const getInterviewErrorLog = (id, req) =>
  logsCall('error-log detail', () => logsClient.get(`${baseURL()}/internal/logs/errors/${encodeURIComponent(id)}`,
    { headers: internalHeaders() }), req);

export const acknowledgeInterviewErrorLog = (id, acknowledgedBy, req) =>
  logsCall('error-log acknowledge', () => logsClient.patch(
    `${baseURL()}/internal/logs/errors/${encodeURIComponent(id)}/acknowledge`, { acknowledgedBy }, { headers: internalHeaders() },
  ), req);

export const getInterviewLogSummary = (since, req) =>
  logsCall('error-log summary', () => logsClient.get(`${baseURL()}/internal/logs/summary`,
    { params: { since }, headers: internalHeaders() }), req);
