import React, { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Moon,
  Sun,
  User,
} from 'lucide-react';
import { PrimeMeetLogo } from '../components/brand/PrimeMeetLogo';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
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
  const { resolvedTheme, toggleLightDark } = useTheme();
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
    <div className="flex min-h-screen flex-col justify-between px-4 py-10 sm:px-6 lg:px-8">
      <div className="mx-auto flex w-full max-w-md justify-end">
        <button
          type="button"
          onClick={toggleLightDark}
          aria-label={resolvedTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          className="glass-panel flex h-10 w-10 items-center justify-center rounded-xl text-slate-600 transition-colors hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
        >
          {resolvedTheme === 'dark' ? (
            <Sun className="h-4 w-4 text-amber-400" />
          ) : (
            <Moon className="h-4 w-4" />
          )}
        </button>
      </div>

      <div className="pm-animate-in mx-auto w-full max-w-md">
        <div className="mb-7 flex items-center justify-between">
          <PrimeMeetLogo variant="full" size="md" showAttribution />
        </div>

        <div className="glass-panel rounded-2xl p-6 sm:p-8">
          <div className="mb-6">
            <h1 className="font-display text-xl font-semibold tracking-tight text-slate-900 dark:text-white">
              {effectiveMode === 'login' && 'Sign in to your workspace'}
              {effectiveMode === 'register' && 'Create your personal account'}
              {effectiveMode === 'forgot' && 'Reset your password'}
              {effectiveMode === 'reset' && 'Set a new password'}
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              {effectiveMode === 'login' &&
                'Organize client discovery calls, product demos, and native reminders.'}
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
              className="mb-5 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50/90 px-3.5 py-2.5 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-950/50 dark:text-red-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div
              role="status"
              className="mb-5 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50/90 px-3.5 py-2.5 text-sm text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950/50 dark:text-emerald-300"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>{notice}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {effectiveMode === 'register' && (
              <div>
                <label
                  htmlFor="auth-fullname"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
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
                    className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white/85 py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900/80 dark:text-white dark:placeholder:text-slate-500"
                  />
                </div>
              </div>
            )}

            {effectiveMode !== 'reset' && (
              <div>
                <label
                  htmlFor="auth-email"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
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
                    className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white/85 py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900/80 dark:text-white dark:placeholder:text-slate-500"
                  />
                </div>
              </div>
            )}

            {effectiveMode !== 'forgot' && (
              <div>
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="auth-password"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    {effectiveMode === 'reset' ? 'New password' : 'Password'}
                  </label>
                  {effectiveMode === 'login' && (
                    <button
                      type="button"
                      onClick={() => switchMode('forgot')}
                      className="text-xs font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 dark:hover:text-indigo-300"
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
                    className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white/85 py-2.5 pr-10 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900/80 dark:text-white dark:placeholder:text-slate-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>

                {showPasswordRules && password.length > 0 && (
                  <ul className="mt-2 grid grid-cols-2 gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                    {[
                      { ok: passwordStrength.checks.minLength, label: '8+ characters' },
                      { ok: passwordStrength.checks.hasUpper, label: 'Uppercase letter' },
                      { ok: passwordStrength.checks.hasLower, label: 'Lowercase letter' },
                      { ok: passwordStrength.checks.hasNumber, label: 'At least 1 number' },
                    ].map((rule) => (
                      <li
                        key={rule.label}
                        className={`flex items-center gap-1 ${
                          rule.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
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
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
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
                    className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white/85 py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900/80 dark:text-white dark:placeholder:text-slate-500"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-50 dark:bg-indigo-600 dark:hover:bg-indigo-500"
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
            <div className="mt-5 border-t border-slate-200/70 pt-5 dark:border-slate-700/70">
              <button
                type="button"
                onClick={handleDemoSignIn}
                disabled={submitting}
                className="flex min-h-[44px] w-full items-center justify-center rounded-xl border border-slate-200 bg-slate-50/90 px-4 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:hover:bg-slate-800"
              >
                Continue to Personal Workspace
              </button>
              <p className="mt-2 text-center text-xs text-slate-500 dark:text-slate-400">
                Sample account: elena.vance@primemeet.app · Password123!
              </p>
            </div>
          )}

          <div className="mt-6 border-t border-slate-200/70 pt-4 text-center text-xs text-slate-600 dark:border-slate-700/70 dark:text-slate-400">
            {effectiveMode === 'login' && (
              <>
                Need an account?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="font-semibold text-slate-900 underline-offset-4 hover:underline dark:text-white"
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
                  className="font-semibold text-slate-900 underline-offset-4 hover:underline dark:text-white"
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
                  className="font-semibold text-slate-900 underline-offset-4 hover:underline dark:text-white"
                >
                  Back to sign in
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      <footer className="mx-auto mt-8 w-full max-w-md text-center text-xs text-slate-500 dark:text-slate-400">
        <p>A product of KOASTA Technologies.</p>
        <p className="mt-1 text-slate-400 dark:text-slate-500">© 2026 KOASTA Technologies. All rights reserved.</p>
      </footer>
    </div>
  );
}
