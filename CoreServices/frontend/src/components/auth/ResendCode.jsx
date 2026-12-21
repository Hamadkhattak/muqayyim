import React from 'react';
import { RefreshCw } from 'lucide-react';
import { SENDS_PER_HOUR } from '../../auth/verification.js';

// "Resend code" with a visible countdown while the 60 s cooldown runs, and the hourly limit.
export default function ResendCode({ secondsLeft, onResend, sending }) {
  const waiting = secondsLeft > 0;
  return (
    <div className="text-center space-y-1">
      <button
        type="button"
        onClick={onResend}
        disabled={waiting || sending}
        data-testid="resend-code"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-600 hover:text-indigo-700 disabled:text-slate-400 disabled:cursor-not-allowed transition-colors"
      >
        <RefreshCw className={`w-3.5 h-3.5 ${sending ? 'animate-spin' : ''}`} />
        {waiting ? `Resend code in ${secondsLeft} s` : 'Resend code'}
      </button>
      <p className="text-xs text-slate-400">
        Check your spam folder too. You can ask for up to {SENDS_PER_HOUR} codes an hour.
      </p>
    </div>
  );
}
