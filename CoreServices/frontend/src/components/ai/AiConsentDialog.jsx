import React from 'react';
import { ShieldCheck, Sparkles } from 'lucide-react';

// One consent for every AI feature (CV writing help, learning paths, skill quizzes; mock interviews later), asked
// once before the first AI feature sends anything to the provider. The notice text comes from the server, so the
// dialog always shows exactly what the user agrees to. "Not now" closes the dialog; every non-AI feature keeps working.
export default function AiConsentDialog({ consent, busy, error, onAgree, onNotNow }) {
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4" role="dialog" aria-modal="true"
      aria-labelledby="ai-consent-title" data-testid="ai-consent-dialog">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg p-6 space-y-4">
        <h2 id="ai-consent-title" className="text-lg font-semibold text-slate-900 flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-violet-500" aria-hidden="true" /> Use Muqayyim's AI features?
        </h2>
        <p className="text-sm text-slate-600">
          One agreement covers every AI feature: CV writing help, learning paths and skill quizzes (mock interviews
          coming soon). Everything else in Muqayyim works without it.
        </p>
        <p className="rounded-xl border border-violet-200 bg-violet-50 p-3 text-sm text-violet-900" data-testid="ai-consent-text">
          {consent?.text}
        </p>
        <ul className="text-xs text-slate-500 space-y-1">
          <li className="flex gap-2"><ShieldCheck className="w-4 h-4 flex-shrink-0 text-emerald-600" aria-hidden="true" />
            Only what each feature needs is sent, with a hashed reference instead of your account.</li>
          <li className="flex gap-2"><ShieldCheck className="w-4 h-4 flex-shrink-0 text-emerald-600" aria-hidden="true" />
            Your name, e-mail, phone number, address, links and photo are never sent.</li>
          <li className="flex gap-2"><ShieldCheck className="w-4 h-4 flex-shrink-0 text-emerald-600" aria-hidden="true" />
            You see every AI suggestion for your CV first and decide whether to use it.</li>
          <li className="flex gap-2"><ShieldCheck className="w-4 h-4 flex-shrink-0 text-emerald-600" aria-hidden="true" />
            You can withdraw this at any time on your Account page; saved AI outputs are then deleted.</li>
        </ul>
        {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn-secondary text-sm" onClick={onNotNow} disabled={busy}>Not now</button>
          <button type="button" className="btn-primary text-sm" onClick={onAgree} disabled={busy || !consent?.currentVersion}>
            {busy ? 'Saving…' : 'Agree'}
          </button>
        </div>
      </div>
    </div>
  );
}
