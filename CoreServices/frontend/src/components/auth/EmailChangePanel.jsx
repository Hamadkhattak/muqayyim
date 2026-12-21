import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { MailCheck, X } from 'lucide-react';
import { authService } from '../../services/authService.js';
import CodeInput from './CodeInput.jsx';
import ResendCode from './ResendCode.jsx';
import useCountdown from '../../hooks/useCountdown.js';
import { isCompleteCode, verifyErrorMessage, RESEND_COOLDOWN_SECONDS } from '../../auth/verification.js';

// Profile email change waiting for its code: the current email stays until the code sent to the new
// address is entered. Resend (60 s cooldown) and cancel.
export default function EmailChangePanel({ pendingEmail, initialCooldown = 0, onVerified, onCancelled }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(null); // 'verify' | 'resend' | 'cancel'
  const [secondsLeft, startCooldown] = useCountdown(initialCooldown);

  const handleVerify = async (e) => {
    e.preventDefault();
    if (!isCompleteCode(code)) return setError('Enter the 6-digit code from the email.');
    setBusy('verify');
    setError('');
    try {
      const data = await authService.verifyEmailChange(code);
      toast.success(`Your email is now ${data.user?.email || pendingEmail}`);
      onVerified?.(data.user);
    } catch (err) {
      const status = err?.response?.status;
      const data = err?.response?.data || {};
      // The address was taken meanwhile, or nothing is pending any more: the change is over.
      if (status === 409 || data.code === 'NO_PENDING_EMAIL') {
        toast.error(verifyErrorMessage(status, data));
        onCancelled?.();
        return;
      }
      setError(verifyErrorMessage(status, data));
    } finally {
      setBusy(null);
    }
  };

  const handleResend = async () => {
    setBusy('resend');
    setError('');
    try {
      await authService.resendEmailChange();
      startCooldown(RESEND_COOLDOWN_SECONDS);
      setCode('');
      toast.success(`A new code was sent to ${pendingEmail}`);
    } catch (err) {
      const data = err?.response?.data || {};
      if (err?.response?.status === 429) startCooldown(data.retryAfterSeconds || RESEND_COOLDOWN_SECONDS);
      setError(data.message || 'The code could not be sent. Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const handleCancel = async () => {
    setBusy('cancel');
    try {
      const data = await authService.cancelEmailChange();
      toast.success('Email change cancelled');
      onCancelled?.(data.user);
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not cancel the email change');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div data-testid="email-change-panel" className="mt-5 p-4 rounded-xl border border-indigo-100 bg-indigo-50/50">
      <div className="flex items-start gap-3 mb-4">
        <MailCheck className="w-5 h-5 text-indigo-600 flex-shrink-0 mt-0.5" />
        <div>
          <p className="text-sm font-semibold text-slate-800">
            We sent a code to <span data-testid="pending-email">{pendingEmail}</span>
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            Enter it to finish changing your email. Until then your current email stays in use.
          </p>
        </div>
      </div>

      <form onSubmit={handleVerify} noValidate className="space-y-3">
        <CodeInput id="email-change-code" value={code} onChange={(v) => { setCode(v); setError(''); }} error={error} />
        <div className="flex items-center gap-3">
          <button type="submit" disabled={busy !== null || !isCompleteCode(code)} className="btn-primary w-auto px-6">
            Verify new email
          </button>
          <button type="button" onClick={handleCancel} disabled={busy !== null} className="btn-secondary px-4" data-testid="cancel-email-change">
            <X className="w-4 h-4" />
            Cancel change
          </button>
        </div>
      </form>

      <div className="mt-4">
        <ResendCode secondsLeft={secondsLeft} onResend={handleResend} sending={busy === 'resend'} />
      </div>
    </div>
  );
}
