import React, { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  CalendarCheck2,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  User,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { isSupabaseConfigured } from '../lib/supabase';
import { validatePasswordStrength } from '../utils/meetingUtils';

export type AuthMode = 'login' | 'register' | 'forgot' | 'reset';

interface AuthPageProps {
  initialMode?: AuthMode;
}

export function AuthPage({ initialMode = 'login' }: AuthPageProps) {
  const {
    user,
    passwordRecoveryActive,
    clearPasswordRecovery,
    signIn,
    signInDemo,
    signUp,
    resetPassword,
    updatePassword,
  } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const effectiveMode: AuthMode = passwordRecoveryActive ? 'reset' : mode;
  const passwordStrength = validatePasswordStrength(password);

  if (user && effectiveMode !== 'reset') {
    const from = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname;
    return <Navigate to={from && from !== '/login' ? from : '/dashboard'} replace />;
  }

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setNotice(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (effectiveMode === 'reset') {
      if (!passwordStrength.valid) {
        setError(passwordStrength.error || 'Password does not meet requirements.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
      setSubmitting(true);
      try {
        await updatePassword(password);
        clearPasswordRecovery();
        setPassword('');
        setConfirmPassword('');
        if (user) {
          navigate('/dashboard', { replace: true });
        } else {
          setNotice('Password updated. You can now sign in with your new password.');
          setMode('login');
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to update password.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!email.trim()) {
      setError('Email address is required.');
      return;
    }

    if (effectiveMode === 'forgot') {
      setSubmitting(true);
      try {
        await resetPassword(email);
        setNotice(
          'Password recovery instructions have been sent if an account exists for that email.'
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to send recovery email.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (effectiveMode === 'register') {
      if (!fullName.trim()) {
        setError('Full name is required.');
        return;
      }
      if (!passwordStrength.valid) {
        setError(passwordStrength.error || 'Password does not meet security requirements.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
      setSubmitting(true);
      try {
        const res = await signUp(email, password, fullName);
        if (res.needsEmailConfirmation) {
          setNotice(
            'Account created. Check your inbox to confirm your email before signing in.'
          );
          setMode('login');
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to create account.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!password) {
      setError('Password is required.');
      return;
    }

    setSubmitting(true);
    try {
      await signIn(email, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoSignIn = async () => {
    setError(null);
    setSubmitting(true);
    try {
      await signInDemo();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open workspace.');
    } finally {
      setSubmitting(false);
    }
  };

  const showPasswordRules = effectiveMode === 'register' || effectiveMode === 'reset';

  return (
    <div className="flex min-h-screen flex-col justify-between bg-slate-50 px-4 py-10 sm:px-6 lg:px-8">
      <div aria-hidden="true" className="hidden sm:block" />

      <div className="mx-auto w-full max-w-md">
        <div className="mb-7 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white shadow-xs">
              <CalendarCheck2 className="h-4 w-4" />
            </div>
            <span className="font-display text-lg font-bold tracking-tight text-slate-900">
              PrimeMeet
            </span>
          </div>
          <span className="text-xs font-medium text-slate-500">KOASTA Technologies</span>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
          <div className="mb-6">
            <h1 className="font-display text-xl font-semibold tracking-tight text-slate-900">
              {effectiveMode === 'login' && 'Sign in to your workspace'}
              {effectiveMode === 'register' && 'Create your personal account'}
              {effectiveMode === 'forgot' && 'Reset your password'}
              {effectiveMode === 'reset' && 'Set a new password'}
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
              {effectiveMode === 'login' &&
                'Organize presales discovery calls, product demos, and POC reviews.'}
              {effectiveMode === 'register' &&
                'Set up your personal PrimeMeet calendar and reminders.'}
              {effectiveMode === 'forgot' &&
                'Enter your account email to receive a password reset link.'}
              {effectiveMode === 'reset' &&
                'Choose a strong password to complete your account recovery.'}
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div
              role="status"
              className="mb-5 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <span>{notice}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {effectiveMode === 'register' && (
              <div>
                <label htmlFor="auth-fullname" className="block text-xs font-medium text-slate-700">
                  Full name
                </label>
                <div className="relative mt-1.5">
                  <User className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="auth-fullname"
                    type="text"
                    autoComplete="name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Elena Vance"
                    className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
                  />
                </div>
              </div>
            )}

            {effectiveMode !== 'reset' && (
              <div>
                <label htmlFor="auth-email" className="block text-xs font-medium text-slate-700">
                  Email address
                </label>
                <div className="relative mt-1.5">
                  <Mail className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="auth-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="elena.vance@primemeet.app"
                    className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
                  />
                </div>
              </div>
            )}

            {effectiveMode !== 'forgot' && (
              <div>
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="auth-password"
                    className="block text-xs font-medium text-slate-700"
                  >
                    {effectiveMode === 'reset' ? 'New password' : 'Password'}
                  </label>
                  {effectiveMode === 'login' && (
                    <button
                      type="button"
                      onClick={() => switchMode('forgot')}
                      className="text-xs font-medium text-indigo-600 hover:text-indigo-700"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative mt-1.5">
                  <Lock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={effectiveMode === 'login' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pr-10 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>

                {showPasswordRules && password.length > 0 && (
                  <ul className="mt-2 grid grid-cols-2 gap-1 text-[11px] text-slate-500">
                    {[
                      { ok: passwordStrength.checks.minLength, label: '8+ characters' },
                      { ok: passwordStrength.checks.hasUpper, label: 'Uppercase letter' },
                      { ok: passwordStrength.checks.hasLower, label: 'Lowercase letter' },
                      { ok: passwordStrength.checks.hasNumber, label: 'At least 1 number' },
                    ].map((rule) => (
                      <li
                        key={rule.label}
                        className={`flex items-center gap-1 ${
                          rule.ok ? 'text-emerald-700' : 'text-slate-500'
                        }`}
                      >
                        <Check className={`h-3 w-3 ${rule.ok ? 'opacity-100' : 'opacity-30'}`} />
                        <span>{rule.label}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {(effectiveMode === 'register' || effectiveMode === 'reset') && (
              <div>
                <label
                  htmlFor="auth-confirm-password"
                  className="block text-xs font-medium text-slate-700"
                >
                  Confirm password
                </label>
                <div className="relative mt-1.5">
                  <Lock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="auth-confirm-password"
                    type="password"
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-50"
            >
              <span>
                {submitting
                  ? 'Please wait...'
                  : effectiveMode === 'login'
                    ? 'Sign in'
                    : effectiveMode === 'register'
                      ? 'Create account'
                      : effectiveMode === 'reset'
                        ? 'Update password'
                        : 'Send reset link'}
              </span>
              {!submitting && <ArrowRight className="h-4 w-4" />}
            </button>
          </form>

          {!isSupabaseConfigured && effectiveMode === 'login' && (
            <div className="mt-5 border-t border-slate-100 pt-5">
              <button
                type="button"
                onClick={handleDemoSignIn}
                disabled={submitting}
                className="flex w-full items-center justify-center rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-100"
              >
                Continue to Personal Workspace
              </button>
              <p className="mt-2 text-center text-xs text-slate-500">
                Sample account: elena.vance@primemeet.app · Password123!
              </p>
            </div>
          )}

          <div className="mt-6 border-t border-slate-100 pt-4 text-center text-xs text-slate-600">
            {effectiveMode === 'login' && (
              <>
                Need an account?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="font-medium text-slate-900 underline-offset-4 hover:underline"
                >
                  Create account
                </button>
              </>
            )}
            {effectiveMode === 'register' && (
              <>
                Already registered?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="font-medium text-slate-900 underline-offset-4 hover:underline"
                >
                  Sign in
                </button>
              </>
            )}
            {(effectiveMode === 'forgot' || effectiveMode === 'reset') && (
              <>
                Remembered your password?{' '}
                <button
                  type="button"
                  onClick={() => {
                    clearPasswordRecovery();
                    switchMode('login');
                  }}
                  className="font-medium text-slate-900 underline-offset-4 hover:underline"
                >
                  Back to sign in
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      <footer className="mx-auto mt-8 w-full max-w-md text-center text-xs text-slate-500">
        <p>A product of KOASTA Technologies.</p>
        <p className="mt-1 text-slate-400">© 2026 KOASTA Technologies. All rights reserved.</p>
      </footer>
    </div>
  );
}
