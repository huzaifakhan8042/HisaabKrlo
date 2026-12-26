import React, { useState } from 'react';
import { BookOpen, Eye, EyeOff, KeyRound, Loader2, Mail, ShieldCheck } from 'lucide-react';
import { api, ApiError, setStoredToken } from '../lib/api.ts';
import type { User } from '../../shared/types.ts';

interface Props {
  onAuthenticated: (user: User) => void;
}

export const LoginScreen: React.FC<Props> = ({ onAuthenticated }) => {
  const [mode, setMode] = useState<'signin' | 'signup' | 'reset'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [resetRequested, setResetRequested] = useState(false);
  const [demoCodeHint, setDemoCodeHint] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);

    try {
      if (mode === 'signin') {
        const res = await api.signin({ email, password });
        setStoredToken(res.token);
        onAuthenticated(res.user);
      } else if (mode === 'signup') {
        const res = await api.signup({
          email,
          password,
          business_name: businessName || 'My Business Khata',
        });
        setStoredToken(res.token);
        onAuthenticated(res.user);
      } else if (mode === 'reset') {
        if (!resetRequested) {
          const res = await api.resetRequest(email);
          setResetRequested(true);
          setInfo(res.message);
          if (res.demo_reset_code) {
            setDemoCodeHint(res.demo_reset_code);
          }
        } else {
          const res = await api.resetConfirm({
            email,
            code: resetCode,
            new_password: newPassword,
          });
          setInfo(res.message);
          setMode('signin');
          setResetRequested(false);
          setResetCode('');
          setNewPassword('');
        }
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await api.googleSignIn('zeeshan@khata.pk');
      setStoredToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Google sign-in failed');
    } finally {
      setLoading(false);
    }
  };

  const handleDemoFill = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await api.signin({
        email: 'zeeshan@khata.pk',
        password: 'Khata1234!',
      });
      setStoredToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Demo login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F8FA] flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-14 h-14 rounded-2xl bg-teal-700 text-white flex items-center justify-center shadow-md mb-3">
            <BookOpen className="w-7 h-7" />
          </div>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">
            Digital Khata
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Business Ledger & Reminders ·{' '}
            <span className="font-urdu text-teal-800" dir="rtl">
              ڈیجیٹل کھاتہ
            </span>
          </p>
        </div>

        <div className="khata-card p-6">
          <div className="flex rounded-lg bg-slate-100 p-1 mb-5">
            <button
              type="button"
              onClick={() => {
                setMode('signin');
                setError(null);
                setInfo(null);
              }}
              className={`flex-1 touch-target rounded-md text-sm font-semibold transition ${
                mode === 'signin'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setError(null);
                setInfo(null);
              }}
              className={`flex-1 touch-target rounded-md text-sm font-semibold transition ${
                mode === 'signup'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600'
              }`}
            >
              Create Account
            </button>
          </div>

          {error && (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
              {error}
            </div>
          )}
          {info && (
            <div className="mb-4 rounded-lg border border-teal-200 bg-teal-50 px-3.5 py-2.5 text-sm text-teal-800">
              {info}
              {demoCodeHint && (
                <div className="mt-1 font-mono text-xs font-bold">
                  Local dev reset code: {demoCodeHint}
                </div>
              )}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'signup' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Business Name (2–60 chars)
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={60}
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  placeholder="e.g. Zeeshan Traders"
                  className="w-full h-12 rounded-lg border border-slate-300 px-3.5 text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-4" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="owner@business.pk"
                  className="w-full h-12 rounded-lg border border-slate-300 pl-10 pr-3.5 text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>
            </div>

            {mode !== 'reset' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Password (8+ characters)
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-4" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="w-full h-12 rounded-lg border border-slate-300 pl-10 pr-12 text-sm focus:border-teal-600 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label="Toggle password visibility"
                    className="absolute right-1 top-0 h-12 w-11 flex items-center justify-center text-slate-500"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            {mode === 'reset' && resetRequested && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    6-Digit Reset Code
                  </label>
                  <input
                    type="text"
                    required
                    value={resetCode}
                    onChange={(e) => setResetCode(e.target.value)}
                    placeholder="Enter 6-digit code"
                    className="w-full h-12 rounded-lg border border-slate-300 px-3.5 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    New Password (8+ characters)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="New password"
                    className="w-full h-12 rounded-lg border border-slate-300 px-3.5 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full touch-target rounded-xl bg-teal-700 text-white font-bold text-sm hover:bg-teal-800 disabled:opacity-60 flex items-center justify-center gap-2 transition"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              {mode === 'signin'
                ? 'Sign In'
                : mode === 'signup'
                ? 'Create Owner Account'
                : resetRequested
                ? 'Update Password'
                : 'Send Reset Code'}
            </button>
          </form>

          <div className="mt-3 flex items-center justify-between text-xs">
            {mode !== 'reset' ? (
              <button
                type="button"
                onClick={() => {
                  setMode('reset');
                  setResetRequested(false);
                  setError(null);
                  setInfo(null);
                }}
                className="text-teal-700 font-semibold py-2"
              >
                Forgot password?
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setError(null);
                  setInfo(null);
                }}
                className="text-teal-700 font-semibold py-2"
              >
                Back to Sign In
              </button>
            )}
          </div>

          <div className="relative my-4">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-slate-200" />
            </div>
            <div className="relative flex justify-center text-xs uppercase">
              <span className="bg-white px-2 text-slate-400">or</span>
            </div>
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              disabled={loading}
              onClick={handleGoogle}
              className="w-full touch-target rounded-xl border border-slate-300 bg-white text-slate-800 font-semibold text-sm hover:bg-slate-50 flex items-center justify-center gap-2 transition"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.91 6.72-4.91Z"
                />
              </svg>
              Continue with Google
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={handleDemoFill}
              className="w-full touch-target rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold text-sm hover:bg-emerald-100 flex items-center justify-center gap-2 transition"
            >
              <ShieldCheck className="w-4 h-4" />
              Try Demo Business (Zeeshan Traders)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
