// Gateway limits, sizes and timeouts — all env-driven with safe defaults.
// loadConfig() reads process.env when the app is created (restart the gateway
// after changing .env).

const positiveInt = (value, fallback) => {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

const minutes = (value, fallbackMinutes) => positiveInt(value, fallbackMinutes) * 60 * 1000;

export const loadConfig = (env = process.env) => ({
  rateLimitEnabled: env.RATE_LIMIT_ENABLED !== 'false',
  rateLimits: {
    global: {
      max: positiveInt(env.RATE_LIMIT_GLOBAL_MAX, 600),
      windowMs: minutes(env.RATE_LIMIT_GLOBAL_WINDOW_MINUTES, 15),
    },
    login: {
      max: positiveInt(env.RATE_LIMIT_LOGIN_MAX, 10),
      windowMs: minutes(env.RATE_LIMIT_LOGIN_WINDOW_MINUTES, 15),
    },
    register: {
      max: positiveInt(env.RATE_LIMIT_REGISTER_MAX, 10),
      windowMs: minutes(env.RATE_LIMIT_REGISTER_WINDOW_MINUTES, 60),
    },
    passwordReset: {
      max: positiveInt(env.RATE_LIMIT_PASSWORD_RESET_MAX, 5),
      windowMs: minutes(env.RATE_LIMIT_PASSWORD_RESET_WINDOW_MINUTES, 60),
    },
    // Email verification: verify-email, resend-code and the email-change verify / resend (one budget).
    verifyEmail: {
      max: positiveInt(env.RATE_LIMIT_VERIFY_MAX, 20),
      windowMs: minutes(env.RATE_LIMIT_VERIFY_WINDOW_MINUTES, 15),
    },
    cvUpload: {
      max: positiveInt(env.RATE_LIMIT_CV_UPLOAD_MAX, 20),
      windowMs: minutes(env.RATE_LIMIT_CV_UPLOAD_WINDOW_MINUTES, 60),
    },
    // Taxonomy publish + restore (one shared budget), per user when the token is valid.
    taxonomyPublish: {
      max: positiveInt(env.RATE_LIMIT_TAXONOMY_PUBLISH_MAX, 5),
      windowMs: minutes(env.RATE_LIMIT_TAXONOMY_PUBLISH_WINDOW_MINUTES, 15),
    },
  },
  maxBodyBytes: positiveInt(env.GATEWAY_MAX_BODY_BYTES, 1 * 1024 * 1024),
  maxUploadBytes: positiveInt(env.GATEWAY_MAX_UPLOAD_BYTES, 6 * 1024 * 1024),
  // Admin taxonomy dataset upload (09c): its own limit; every other route keeps maxBodyBytes.
  maxTaxonomyUploadBytes: positiveInt(env.GATEWAY_MAX_TAXONOMY_UPLOAD_BYTES, 100 * 1024 * 1024),
  taxonomyUploadTimeoutMs: positiveInt(env.GATEWAY_TAXONOMY_UPLOAD_TIMEOUT_MS, 5 * 60 * 1000),
  // Optional: lets the taxonomy publish/restore limit key by user id (verified HS256 token).
  // Without it that limit is keyed by client IP. Never logged.
  jwtSecret: env.JWT_SECRET || '',
  proxyTimeoutMs: positiveInt(env.GATEWAY_PROXY_TIMEOUT_MS, 30000),
  uploadTimeoutMs: positiveInt(env.GATEWAY_UPLOAD_TIMEOUT_MS, 60000),
  // Module 7: building a quiz (sub-topics + 2 LLM batches) or grading on submit can take longer than 30 s.
  aiLongTimeoutMs: positiveInt(env.GATEWAY_AI_TIMEOUT_MS, 120000),
  authServiceUrl: env.AUTH_SERVICE_URL || 'http://localhost:3000',
  cvServiceUrl: env.CV_SERVICE_URL || 'http://localhost:8000',
  // Module 8: InterviewService (mock interview), its own FastAPI service.
  interviewServiceUrl: env.INTERVIEW_SERVICE_URL || 'http://127.0.0.1:8100',
  // Used to report gateway errors to CoreServices (POST /internal/logs).
  internalApiKey: env.INTERNAL_API_KEY || '',
  spikeThreshold: positiveInt(env.RATE_LIMIT_SPIKE_THRESHOLD, 20),
  spikeWindowMs: minutes(env.RATE_LIMIT_SPIKE_WINDOW_MINUTES, 10),
});

export const CV_UPLOAD_PATH = '/api/cv/upload';
export const TAXONOMY_UPLOAD_PATH = '/api/admin/taxonomy/jobs';

// The admin taxonomy upload: POST /api/admin/taxonomy/jobs (exactly).
export const isTaxonomyUpload = (req) => req.method === 'POST' && pathOf(req).replace(/\/+$/, '') === TAXONOMY_UPLOAD_PATH;

// Path without query string, e.g. "/api/cv/upload".
export const pathOf = (req) => (req.originalUrl || req.url || '').split('?')[0];

// Module 7: POST /api/skill-verification/quizzes (build) and POST /api/skill-verification/quizzes/:id/submit (grade).
// Module 8: POST /api/interview/sessions and everything below it (interview turns call the LLM).
// Module 9: GET /api/readiness (Core waits for AIServices' career matches, which can be slow to compute).
export const isLongAiRequest = (req) => (req.method === 'POST'
  && (/^\/api\/skill-verification\/quizzes(\/[^/]+\/submit)?\/?$/.test(pathOf(req))
    || /^\/api\/interview\/sessions(\/.*)?$/.test(pathOf(req))))
  || (req.method === 'GET' && /^\/api\/readiness\/?$/.test(pathOf(req)));
