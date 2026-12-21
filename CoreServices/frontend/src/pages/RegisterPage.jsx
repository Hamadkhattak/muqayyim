import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import toast from 'react-hot-toast';
import { checkName } from '../validation/profileRules.js';
import {
  User,
  Mail,
  Lock,
  Eye,
  EyeOff,
  BrainCircuit,
  ArrowRight,
  CheckCircle2,
} from 'lucide-react';
import PasswordChecklist from '../components/PasswordChecklist.jsx';
import { isHandledGlobally } from '../services/apiErrors.js';
import { validatePassword } from '../constants/passwordPolicy.js';
import { emailCheckMessage, verifyPath, RESEND_COOLDOWN_SECONDS } from '../auth/verification.js';

// Maps an API error to inline field errors (400 field errors, 409 email).
const serverFieldErrors = (err) => {
  const data = err?.response?.data || {};
  if (err?.response?.status === 409) return { email: data.message || 'Email already in use' };
  // Email checks (format, disposable domain, no mail server) → a clear message under the email field.
  const emailMessage = emailCheckMessage(data);
  if (emailMessage) return { email: emailMessage };
  if (Array.isArray(data.errors) && data.errors.length) {
    return data.errors.reduce((acc, e) => ({ ...acc, [e.field]: acc[e.field] || e.message }), {});
  }
  if (data.field) return { [data.field]: data.message };
  return {};
};

export default function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();

  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    passwordConfirm: '',
  });
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState({});

  const fieldErrors = (f) => {
    const e = {};
    if (!f.name.trim()) e.name = 'Full name is required';
    else if (checkName(f.name).error) e.name = checkName(f.name).error;
    if (!f.email.trim()) e.email = 'Email is required';
    else if (!/\S+@\S+\.\S+/.test(f.email.trim())) e.email = 'Enter a valid email';
    if (!f.password) e.password = 'Password is required';
    else {
      const check = validatePassword(f.password);
      if (!check.valid) e.password = check.errors[0];
    }
    if (!f.passwordConfirm) e.passwordConfirm = 'Please confirm your password';
    else if (f.password !== f.passwordConfirm) e.passwordConfirm = 'Passwords do not match';
    return e;
  };
  const formValid = Object.keys(fieldErrors(form)).length === 0;

  const validate = () => {
    const e = fieldErrors(form);
    setErrors(e);
    return !Object.keys(e).length;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validate()) return;
    setLoading(true);
    try {
      const email = form.email.trim().toLowerCase();
      const data = await register(form.name.trim(), email, form.password, form.passwordConfirm);
      if (data.verificationRequired) {
        // No token yet: the account waits for the 6-digit code sent to the email.
        toast.success(data.codeSent === false ? 'Account saved. Request a new code to verify your email.' : 'Account created! Check your email for the code.');
        navigate(verifyPath(data.email || email), {
          state: { cooldown: data.codeSent === false ? data.retryAfterSeconds || 0 : RESEND_COOLDOWN_SECONDS },
        });
        return;
      }
      toast.success('Account created! Welcome to MUQAYYIM.');
      navigate('/dashboard');
    } catch (err) {
      const msg = err?.response?.data?.message || 'Registration failed';
      const inline = serverFieldErrors(err);
      if (Object.keys(inline).length) setErrors(inline);
      else if (!isHandledGlobally(err)) toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const set = (field) => (e) => {
    setForm((f) => ({ ...f, [field]: e.target.value }));
    setErrors((er) => ({ ...er, [field]: '' }));
  };

  return (
    <div className="min-h-screen flex">
      {/* Left Panel */}
      <div className="hidden lg:flex lg:w-5/12 xl:w-2/5 relative bg-gradient-to-br from-violet-700 via-indigo-600 to-indigo-700 flex-col justify-between p-12 overflow-hidden">
        <div className="absolute top-0 right-0 w-72 h-72 bg-white/5 rounded-full -translate-y-1/2 translate-x-1/3" />
        <div className="absolute bottom-0 left-0 w-56 h-56 bg-white/5 rounded-full translate-y-1/3 -translate-x-1/4" />

        <div className="relative flex items-center gap-3">
          <div className="w-10 h-10 bg-white/20 rounded-xl flex items-center justify-center">
            <BrainCircuit className="w-6 h-6 text-white" />
          </div>
          <span className="text-2xl font-bold text-white">MUQAYYIM</span>
        </div>

        <div className="relative">
          <h1 className="text-4xl font-bold text-white leading-tight mb-4">
            Start Your<br />AI Journey<br />Today
          </h1>
          <p className="text-indigo-200 text-base leading-relaxed mb-10">
            AI-Powered Career Guidance &amp; Skill Assessment: from your CV to career matches, a learning
            path, verified skills, mock interviews and a career readiness score.
          </p>

          <div className="space-y-3">
            {['Your CV turned into a skills profile', 'Career matches and a personalised learning path', 'Skill quizzes and AI mock interviews'].map(
              (item) => (
                <div key={item} className="flex items-center gap-3">
                  <CheckCircle2 className="w-5 h-5 text-emerald-400 flex-shrink-0" />
                  <span className="text-sm text-indigo-100">{item}</span>
                </div>
              )
            )}
          </div>
        </div>

        <p className="relative text-xs text-indigo-300">
          © {new Date().getFullYear()} MUQAYYIM · FYP Project
        </p>
      </div>

      {/* Right Panel */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-10 bg-slate-50">
        <div className="w-full max-w-md animate-slide-up">
          <div className="flex items-center gap-2.5 mb-8 lg:hidden">
            <div className="w-8 h-8 bg-indigo-600 rounded-lg flex items-center justify-center">
              <BrainCircuit className="w-5 h-5 text-white" />
            </div>
            <span className="text-lg font-bold text-slate-900">
              MU<span className="text-indigo-600">QAYYIM</span>
            </span>
          </div>

          <div className="card p-8">
            <div className="mb-7">
              <h2 className="text-2xl font-bold text-slate-900">Create your account</h2>
              <p className="text-slate-500 text-sm mt-1">Get started — it's free</p>
            </div>

            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              {/* Name */}
              <div>
                <label className="label">Full name</label>
                <div className="relative">
                  <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                  <input
                    type="text"
                    value={form.name}
                    onChange={set('name')}
                    placeholder="Ahmed Ali"
                    className={`input-field pl-10 ${errors.name ? 'error' : ''}`}
                    autoComplete="name"
                  />
                </div>
                {errors.name && <p className="mt-1 text-xs text-red-500">{errors.name}</p>}
              </div>

              {/* Email */}
              <div>
                <label className="label">Email address</label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                  <input
                    type="email"
                    value={form.email}
                    onChange={set('email')}
                    placeholder="you@example.com"
                    className={`input-field pl-10 ${errors.email ? 'error' : ''}`}
                    autoComplete="email"
                  />
                </div>
                {errors.email && <p className="mt-1 text-xs text-red-500">{errors.email}</p>}
              </div>

              {/* Password */}
              <div>
                <label className="label">Password</label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={form.password}
                    onChange={set('password')}
                    placeholder="••••••••"
                    className={`input-field pl-10 pr-10 ${errors.password ? 'error' : ''}`}
                    autoComplete="new-password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {errors.password && (
                  <p className="mt-1 text-xs text-red-500">{errors.password}</p>
                )}
                {/* Password strength checklist (same rules as the server) */}
                <PasswordChecklist password={form.password} />
              </div>

              {/* Confirm Password */}
              <div>
                <label className="label">Confirm password</label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                  <input
                    type={showConfirm ? 'text' : 'password'}
                    value={form.passwordConfirm}
                    onChange={set('passwordConfirm')}
                    placeholder="••••••••"
                    className={`input-field pl-10 pr-10 ${errors.passwordConfirm ? 'error' : ''}`}
                    autoComplete="new-password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirm(!showConfirm)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors"
                  >
                    {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {errors.passwordConfirm && (
                  <p className="mt-1 text-xs text-red-500">{errors.passwordConfirm}</p>
                )}
              </div>

              <button type="submit" disabled={loading || !formValid} className="btn-primary mt-2">
                {loading ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    Creating account…
                  </>
                ) : (
                  <>
                    Create account
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>

            <p className="mt-6 text-center text-sm text-slate-500">
              Already have an account?{' '}
              <Link
                to="/login"
                className="font-semibold text-indigo-600 hover:text-indigo-700 transition-colors"
              >
                Sign in
              </Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
