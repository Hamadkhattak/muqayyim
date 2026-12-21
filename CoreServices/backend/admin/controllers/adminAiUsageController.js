import { aiLlmStatus, aiLlmUsage, interviewLlmStatus, interviewLlmUsage } from '../services/adminServiceClient.js';
import { handleServerError } from '../../utils/serverError.js';

// @route   GET /api/admin/ai-usage[?days=7]
// @desc    Module 10: AI usage per key profile (AIServices: default, assessment; InterviewService: interview) — today's
//          requests vs the daily limit, this minute vs the per-minute limit, user-quota refusals today, the limits
//          flags (AI_LIMITS_ENABLED / INTERVIEW_LIMITS_ENABLED) and per-feature usage. Read-only (no AdminLog).
//          Built from a WHITELIST of fields: no API key (nor any part or name of one) is ever returned.
// @access  Admin

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

const profilesOf = (service, status) => {
  const keyProfiles = status?.key_profiles || {};
  const limits = status?.limits || {};
  return Object.keys(status?.today_by_profile || keyProfiles).map((profile) => ({
    service,
    profile,
    enabled: Boolean(keyProfiles[profile]?.enabled),
    keySet: Boolean(keyProfiles[profile]?.api_key_set),
    model: typeof status?.model === 'string' ? status.model : null,
    today: { requests: num(status?.today_by_profile?.[profile]?.requests), limit: num(limits.effective?.rpd) },
    minute: { requests: num(status?.minute_by_profile?.[profile]?.requests), limit: num(limits.effective?.rpm) },
  }));
};

const usageRows = (rows) => (Array.isArray(rows) ? rows : []).map((r) => ({
  feature: String(r.feature || ''), calls: num(r.calls), providerAttempts: num(r.provider_attempts), cached: num(r.cached),
  errors: num(r.errors), inputTokens: num(r.input_tokens), outputTokens: num(r.output_tokens), meanLatencyMs: num(r.mean_latency_ms),
}));

const serviceView = (service, status, usage) => ({
  available: status.ok,
  dailyLimitsEnabled: status.ok ? status.data?.limits?.daily_limits_enabled !== false : null,
  userDailyQuota: status.ok ? num(status.data?.limits?.user_daily_quota) : null,
  userQuotaHitsToday: status.ok ? num(status.data?.user_quota_hits_today) : null,
  profiles: status.ok ? profilesOf(service, status.data) : [],
  usage: usage.ok ? usageRows(usage.data) : [],
});

export const getAiUsage = async (req, res) => {
  try {
    const days = Math.min(365, Math.max(1, Number(req.query.days) || 7));
    const [aiStatus, aiUsage, ivStatus, ivUsage] = await Promise.all([aiLlmStatus(), aiLlmUsage(days),
      interviewLlmStatus(), interviewLlmUsage(days)]);
    return res.json({ success: true, data: { days, ai: serviceView('ai', aiStatus, aiUsage),
      interview: serviceView('interview', ivStatus, ivUsage) } });
  } catch (error) {
    return handleServerError(res, req, error, { module: 'admin', message: 'Failed to load AI usage' });
  }
};
