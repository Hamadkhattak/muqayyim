import axios from 'axios';
import { installAuthInterceptor } from './apiErrors.js';

import { API_BASE_URL } from '../config/api.js';

export const adminAPI = axios.create({
  baseURL: `${API_BASE_URL}/api/admin`,
});

adminAPI.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});
installAuthInterceptor(adminAPI);

export const adminService = {
  // ── Dashboard ──────────────────────────────────────────────────────────────
  getSummary: () => adminAPI.get('/dashboard/summary').then((r) => r.data),
  getMetrics: () => adminAPI.get('/dashboard/metrics').then((r) => r.data),

  // ── System ─────────────────────────────────────────────────────────────────
  getSystemHealth: () => adminAPI.get('/system/health').then((r) => r.data),
  getLogs: (params) => adminAPI.get('/system/logs', { params }).then((r) => r.data),

  // ── Error logs & security events (all services) ────────────────────────────
  getErrorLogs: (params) => adminAPI.get('/logs/errors', { params }).then((r) => r.data),
  getErrorLog: (service, id) => adminAPI.get(`/logs/errors/${service}/${id}`).then((r) => r.data),
  acknowledgeErrorLog: (service, id) =>
    adminAPI.patch(`/logs/errors/${service}/${id}/acknowledge`).then((r) => r.data),
  getSecurityEvents: (params) => adminAPI.get('/logs/security', { params }).then((r) => r.data),
  getLogSummary: () => adminAPI.get('/logs/summary').then((r) => r.data),

  // ── Users ──────────────────────────────────────────────────────────────────
  getUsers: (params) => adminAPI.get('/users', { params }).then((r) => r.data),
  getUserById: (id) => adminAPI.get(`/users/${id}`).then((r) => r.data),
  // Module 10: AI usage per key profile (never a key)
  getAiUsage: (days = 7) => adminAPI.get('/ai-usage', { params: { days } }).then((r) => r.data.data),
  // Module 10 batch 3: Interviews page (data from InterviewService through Core)
  getInterviewOverview: () => adminAPI.get('/interviews/overview').then((r) => r.data.data),
  getInterviewSessions: (params) => adminAPI.get('/interviews', { params }).then((r) => r.data.data),
  getInterviewSession: (id) => adminAPI.get(`/interviews/${id}`).then((r) => r.data.data),
  endInterviewSession: (id) => adminAPI.post(`/interviews/${id}/end`).then((r) => r.data.data),
  resetInterviewLimit: (userId) => adminAPI.post(`/users/${userId}/interview-limit/reset`).then((r) => r.data.data),
  // Module 10 batch 2: Configuration page
  getSettings: () => adminAPI.get('/settings').then((r) => r.data.data),
  saveSettings: (changes, expectedVersion) => adminAPI.put('/settings', { changes, expectedVersion }).then((r) => r.data.data),
  revertSettings: (expectedVersion) => adminAPI.post('/settings/revert', { expectedVersion }).then((r) => r.data.data),
  resetSettings: (expectedVersion) => adminAPI.post('/settings/reset', { expectedVersion }).then((r) => r.data.data),
  updateUser: (id, data) => adminAPI.put(`/users/${id}`, data).then((r) => r.data),
  toggleUserStatus: (id, isActive) =>
    adminAPI.patch(`/users/${id}/status`, { isActive }).then((r) => r.data),
  updateUserRole: (id, role) =>
    adminAPI.patch(`/users/${id}/role`, { role }).then((r) => r.data),
  deleteUser: (id) => adminAPI.delete(`/users/${id}`).then((r) => r.data),
  unlockUser: (id) => adminAPI.post(`/users/${id}/unlock`).then((r) => r.data),
  // Email verification: resend the signup code / mark the email verified by hand (both AdminLog).
  resendVerification: (id) => adminAPI.post(`/users/${id}/verification/resend`).then((r) => r.data),
  verifyUserEmail: (id) => adminAPI.post(`/users/${id}/verify`).then((r) => r.data),
  // Account deletion follow-up: deleted users whose data in another service is still to be deleted, and a retry.
  getPendingDeletions: () => adminAPI.get('/users/deletions/pending').then((r) => r.data.data),
  retryPendingDeletions: () => adminAPI.post('/users/deletions/retry').then((r) => r.data.data),

  // ── Admin accounts ─────────────────────────────────────────────────────────
  createAdmin: (data) => adminAPI.post('/auth/create-admin', data).then((r) => r.data),
};
