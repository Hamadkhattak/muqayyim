# LLM client copy: AIServices ↔ InterviewService (audit 2026-12-05, duplication drift)

InterviewService carries a copy of the AIServices LLM client (`InterviewService/app/services/llm/`, from
`AIServices/backend/app/services/llm/`). Every copied file starts with "Copied from AIServices … keep in sync manually".

**Synced behaviour (as of batch 3, 2026-12-05).** Both services now:
- treat an unreadable / invalid 200 from Gemini as a retryable provider error (502), never an unhandled 500;
- log every LLM failure to the admin error log with feature, prompt version, code, provider status, attempts and the
  names of failed checks only (`report_failure`) — never prompts, answers or the user;
- try an optional `LLM_FALLBACK_MODEL` (empty by default) once after a timeout / 503;
- count per-user daily AI calls on the Asia/Karachi day and per-key daily calls on the US Pacific day, with reset
  times in Pakistan time in the messages;
- honour `AI_LIMITS_ENABLED=false` (InterviewService: also `INTERVIEW_LIMITS_ENABLED`) in development.

**Intended differences (do not "sync" these):**

| File | AIServices | InterviewService | Why |
|---|---|---|---|
| `client.py` | named checks of CV assist, learning paths and quizzes | the same plus interview checks (`category_counts`, `followup_not_grounded`, `reply_too_long`, …) and their corrective hints | interview-only validation rules |
| `client.py` | several key profiles (default, `assessment`); a fallback per profile (`fallbacks`) | one profile (`interview`); one `fallback`; a missing key is `INTERVIEW_KEY_MISSING` even for the default profile | InterviewService has its own single Gemini key |
| `key_profiles.py` | `LLM_API_KEY`, `GEMINI_API_KEY_ASSESSMENT` | `GEMINI_API_KEY_INTERVIEW` only | separate keys and quotas per service |
| `limits.py` | quota `LLM_USER_DAILY_QUOTA`, flag `AI_LIMITS_ENABLED` | quota = interviews per day × 92 (`limits.user_daily_quota`, 276 by default; Module 10 batch 3), flag `INTERVIEW_LIMITS_ENABLED` (alias `AI_LIMITS_ENABLED`) | per-service settings |
| `text_checks.py` | — | interview text checks | interview-only |
| prompts | AIServices prompts | interview prompts | different features |

**When changing the client:** make the change in AIServices first, copy it to InterviewService (keeping the rows
above), and run both test suites. A difference that is not in this table is drift.
