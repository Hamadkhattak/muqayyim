// LLM features (12): ONE consent for every AI feature, shown before any of them sends data to the provider. The text
// is served by GET /api/ai/consent, so the dialog always shows exactly this. Bump AI_CONSENT_VERSION whenever the text
// or the provider changes (users are asked again once; after that every AI feature works without further prompts).
// 2026-10-18: learning paths added. 2026-12-03: one notice for all AI features — quiz answers (Skill Verification)
// and mock interview answers (AI Mock Interview, coming soon) added, protections stated in plain words.

export const AI_CONSENT_VERSION = '2026-12-03';
export const AI_CONSENT_PROVIDER = 'Google Gemini';
export const AI_CONSENT_TEXT =
  'One agreement covers all of Muqayyim\'s AI features. To run them, we send Google Gemini: your CV and profile text, '
  + 'skills and learning preferences (CV writing help and learning paths); your written quiz answers, to grade them '
  + '(Skill Verification); and your mock interview answers, to give feedback (AI Mock Interview, coming soon). '
  + 'Only what each feature needs is sent. Your name and contact details are never sent, and our AI records use a '
  + 'hashed reference instead of your account. Every AI suggestion for your CV is shown to you first and used only '
  + 'if you accept it. You can withdraw this consent at any time on your Account page. On the free tier, Google may '
  + 'use this content to improve its products.';
