import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Mic } from 'lucide-react';
import Navbar from '../../components/Navbar.jsx';
import AiConsentCard from '../../components/ai/AiConsentCard.jsx';
import { aiService } from '../../services/aiService.js';

// Module 8: what the three mock interview pages share — the AI consent gate (same as Skill Verification: without
// consent the page shows the consent card instead of its content; a 403 AI_CONSENT_REQUIRED from any call shows it
// again) and a leave warning while an interview runs.

export function useAiConsent() {
  const [consent, setConsent] = useState({ kind: 'loading' });
  useEffect(() => {
    aiService.getConsent()
      .then((c) => setConsent({ kind: c?.granted ? 'granted' : 'missing' }))
      .catch(() => setConsent({ kind: 'error' }));
  }, []);
  const consentChanged = useCallback((c) => setConsent({ kind: c?.granted ? 'granted' : 'missing' }), []);
  const needConsent = useCallback(() => setConsent({ kind: 'missing' }), []);
  return { consent, consentChanged, needConsent };
}

export const isConsentError = (err) => err?.code === 'AI_CONSENT_REQUIRED';

export default function InterviewShell({ title, intro, back = false, consent, consentChanged, children }) {
  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar />
      <main className="max-w-4xl mx-auto px-4 py-8 space-y-5">
        {back && (
          <Link to="/interview" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
            <ArrowLeft className="w-4 h-4" aria-hidden="true" /> Back to interviews
          </Link>
        )}
        <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
          <Mic className="w-6 h-6 text-indigo-600" aria-hidden="true" /> {title}
        </h1>
        {intro && <p className="text-sm text-slate-600">{intro}</p>}

        {consent.kind === 'loading' && <p className="text-sm text-slate-500" role="status">Loading…</p>}
        {consent.kind === 'error' && (
          <div className="card p-6" role="alert">Could not load your AI settings. Please reload the page.</div>
        )}
        {consent.kind === 'missing' && (
          <div className="space-y-3" data-testid="consent-gate">
            <p className="text-sm text-slate-700">
              Mock interview questions are written and your answers evaluated with AI. Please read and accept the AI
              notice to continue.
            </p>
            <AiConsentCard onChange={consentChanged} />
          </div>
        )}
        {consent.kind === 'granted' && children}
      </main>
    </div>
  );
}

/**
 * While `active`: the browser asks before a reload / tab close (beforeunload), and clicks on in-app links (the menu,
 * "Back to interviews") ask for confirmation first. The app uses BrowserRouter, which has no navigation blocker, so
 * the browser's Back button and programmatic navigation are not intercepted; the interview can be resumed anyway.
 */
export function useLeaveWarning(active, message = 'Leave the interview? You can resume it later, but the timer keeps running.') {
  useEffect(() => {
    if (!active) return undefined;
    const warn = (event) => {
      event.preventDefault();
      event.returnValue = '';
      return '';
    };
    const click = (event) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target?.closest?.('a[href]');
      if (!link || link.target === '_blank') return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;
      if (!window.confirm(message)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener('beforeunload', warn);
    document.addEventListener('click', click, true);
    return () => {
      window.removeEventListener('beforeunload', warn);
      document.removeEventListener('click', click, true);
    };
  }, [active, message]);
}

export function ConfirmDialog({ title, children, confirmLabel, onConfirm, onCancel, busy = false, testId }) {
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4" role="dialog" aria-modal="true"
      aria-labelledby="confirm-title" data-testid={testId}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 space-y-4">
        <h2 id="confirm-title" className="text-lg font-semibold text-slate-900">{title}</h2>
        <div className="text-sm text-slate-700">{children}</div>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary text-sm" onClick={onCancel} autoFocus disabled={busy}>Cancel</button>
          <button type="button" className="btn-danger text-sm" onClick={onConfirm} disabled={busy}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}
