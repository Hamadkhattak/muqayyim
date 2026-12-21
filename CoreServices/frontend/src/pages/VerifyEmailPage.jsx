import React, { useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { BrainCircuit, Mail, MailCheck, ArrowRight, Info } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { authService } from '../services/authService.js';
import CodeInput from '../components/auth/CodeInput.jsx';
import ResendCode from '../components/auth/ResendCode.jsx';
import useCountdown from '../hooks/useCountdown.js';
import { homeFor, isCompleteCode, verifyErrorMessage, RESEND_COOLDOWN_SECONDS } from '../auth/verification.js';

const REASONS = {
  login: "Your email isn't verified yet. Enter the code we sent you, or request a new one.",
  session: 'Please verify your email to continue. Enter the code we sent you, or request a new one.',
};

// /verify-email?email=… — after sign-up, or when login / an old session meets an unverified email.
// Router state: { reason: 'login' | 'session', cooldown: seconds until "Resend" is allowed }.
export default function VerifyEmailPage() {
  const { verifyEmail } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();

  const [email, setEmail] = useState(params.get('email') || '');
  const emailFromLink = Boolean(params.get('email'));
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [sending, setSending] = useState(false);
  const [secondsLeft, startCooldown] = useCountdown(location.state?.cooldown || 0);
  const reason = REASONS[location.state?.reason];

  const handleVerify = async (e) => {
    e.preventDefault();
    if (!email.trim()) return setError('Enter the email you signed up with.');
    if (!isCompleteCode(code)) return setError('Enter the 6-digit code from the email.');
    setVerifying(true);
    setError('');
    try {
      const data = await verifyEmail(email.trim().toLowerCase(), code);
      toast.success('Email verified. Welcome to MUQAYYIM!');
      navigate(homeFor(data.user), { replace: true });
    } catch (err) {
      setError(verifyErrorMessage(err?.response?.status, err?.response?.data));
    } finally {
      setVerifying(false);
    }
  };

  const handleResend = async () => {
    if (!email.trim()) return setError('Enter the email you signed up with.');
    setSending(true);
    setError('');
    try {
      const data = await authService.resendCode(email.trim().toLowerCase());
      startCooldown(data.cooldownSeconds || RESEND_COOLDOWN_SECONDS);
      setCode('');
      setInfo(data.message || 'If this email has an account waiting for verification, a new code has been sent.');
    } catch (err) {
      const data = err?.response?.data || {};
      if (err?.response?.status === 429) startCooldown(data.retryAfterSeconds || RESEND_COOLDOWN_SECONDS);
      setInfo('');
      setError(err?.response?.status === 429
        ? `You've asked for too many codes. ${data.message || 'Please try again later.'}`
        : data.message || 'The code could not be sent. Please try again.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-6 sm:p-10 bg-slate-50">
      <div className="w-full max-w-md animate-slide-up">
        <div className="flex items-center gap-2.5 mb-8">
          <div className="w-8 h-8 bg-indigo-600 rounded-lg flex items-center justify-center">
            <BrainCircuit className="w-5 h-5 text-white" />
          </div>
          <span className="text-lg font-bold text-slate-900">
            MU<span className="text-indigo-600">QAYYIM</span>
          </span>
        </div>

        <div className="card p-8">
          <div className="mb-6">
            <div className="w-11 h-11 bg-indigo-50 rounded-xl flex items-center justify-center mb-4">
              <MailCheck className="w-5 h-5 text-indigo-600" />
            </div>
            <h2 className="text-2xl font-bold text-slate-900">Verify your email</h2>
            <p className="text-slate-500 text-sm mt-1" data-testid="verify-intro">
              {emailFromLink
                ? <>We sent a 6-digit code to <span className="font-semibold text-slate-700">{email}</span>. It expires in 10 minutes.</>
                : 'Enter the email you signed up with and the 6-digit code we sent to it.'}
            </p>
          </div>

          {reason && (
            <div role="status" data-testid="verify-reason" className="flex items-start gap-3 p-3 mb-4 rounded-xl border border-amber-200 bg-amber-50">
              <Info className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
              <p className="text-sm text-amber-800">{reason}</p>
            </div>
          )}

          <form onSubmit={handleVerify} noValidate className="space-y-4">
            {!emailFromLink && (
              <div>
                <label htmlFor="verify-email" className="label">Email address</label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                  <input
                    id="verify-email"
                    type="email"
                    value={email}
                    onChange={(e) => { setEmail(e.target.value); setError(''); }}
                    placeholder="you@example.com"
                    className="input-field pl-10"
                    autoComplete="email"
                  />
                </div>
              </div>
            )}

            <CodeInput value={code} onChange={(v) => { setCode(v); setError(''); }} error={error} autoFocus={emailFromLink} />

            {info && !error && (
              <p role="status" data-testid="resend-info" className="text-xs text-emerald-700">{info}</p>
            )}

            <button type="submit" disabled={verifying || !isCompleteCode(code)} className="btn-primary">
              {verifying ? (
                <>
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  Verifying…
                </>
              ) : (
                <>
                  Verify
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          <div className="mt-6">
            <ResendCode secondsLeft={secondsLeft} onResend={handleResend} sending={sending} />
          </div>

          <p className="mt-6 text-center text-sm text-slate-500">
            Wrong address?{' '}
            <Link to="/register" className="font-semibold text-indigo-600 hover:text-indigo-700 transition-colors">
              Sign up again
            </Link>
            {' · '}
            <Link to="/login" className="font-semibold text-indigo-600 hover:text-indigo-700 transition-colors">
              Back to sign in
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
