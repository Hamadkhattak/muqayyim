import axios from 'axios';

// Module 10 admin panel → AIServices and InterviewService internal routes (X-Internal-Key). Each call returns
// { ok: true, data } or { ok: false } (service down, slow or an error) so one service never breaks an admin page.
// Nothing here ever carries an API key: the services return booleans and variable NAMES only.

const client = axios.create({ timeout: Number(process.env.ADMIN_SERVICE_TIMEOUT_MS) || 5000 });
const aiUrl = () => process.env.AI_SERVICE_URL || 'http://localhost:8000';
const interviewUrl = () => process.env.INTERVIEW_SERVICE_URL || 'http://127.0.0.1:8100';
const headers = () => ({ 'X-Internal-Key': process.env.INTERNAL_API_KEY || '' });

const get = async (url, params) => {
  try {
    const res = await client.get(url, { headers: headers(), params });
    return res.data?.success ? { ok: true, data: res.data.data } : { ok: false };
  } catch {
    return { ok: false };
  }
};

// Module 10 batch 3: InterviewService admin routes. Unlike get(), keeps the service's own status and code (404, 409,
// 422) so the admin sees why an action was refused; { ok: false, status: 0 } when the service cannot be reached.
const call = async (method, url, params) => {
  try {
    const res = await client.request({ method, url, params, headers: headers(), validateStatus: () => true });
    if (res.status === 200 && res.data?.success) return { ok: true, status: 200, data: res.data.data };
    return { ok: false, status: res.status, code: res.data?.code, message: res.data?.message };
  } catch {
    return { ok: false, status: 0 };
  }
};
export const interviewAdminOverview = () => call('get', `${interviewUrl()}/internal/admin/interviews/overview`);
export const interviewAdminList = (params) => call('get', `${interviewUrl()}/internal/admin/interviews`, params);
export const interviewAdminDetail = (id) => call('get', `${interviewUrl()}/internal/admin/interviews/${encodeURIComponent(id)}`);
export const interviewAdminEnd = (id) => call('post', `${interviewUrl()}/internal/admin/interviews/${encodeURIComponent(id)}/end`);
export const interviewAdminResetLimit = (userId) =>
  call('post', `${interviewUrl()}/internal/admin/users/${encodeURIComponent(userId)}/interview-limit/reset`);

export const interviewStats = () => get(`${interviewUrl()}/internal/stats/interviews`);
export const aiLlmStatus = () => get(`${aiUrl()}/internal/llm/status`);
export const aiLlmUsage = (days = 7) => get(`${aiUrl()}/internal/llm/usage`, { days });
export const interviewLlmStatus = () => get(`${interviewUrl()}/internal/llm/status`);
export const interviewLlmUsage = (days = 7) => get(`${interviewUrl()}/internal/llm/usage`, { days });
