import React, { useState } from 'react';
import { X, User, Phone, Mail, Lock, Loader2, Sparkles, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../utils/api';

export default function AuthModal({ isOpen, onClose, settings, promptMessage, onAuthSuccess }) {
  const [mode, setMode] = useState('login'); // 'login' | 'signup' | 'signup-otp' | 'forgot' | 'reset'
  const [form, setForm] = useState({
    name: '',
    phone: '',
    email: '',
    identifier: '',
    password: '',
    signupOtp: '',
    resetCode: '',
    newPassword: '',
  });
  const [maskedSignupEmail, setMaskedSignupEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  if (!isOpen) return null;

  const handleRequestSignupOtp = async () => {
    const digits = String(form.phone || '').replace(/\D/g, '').slice(-10);
    if (!/^[6-9]\d{9}$/.test(digits)) {
      throw new Error('Please enter a valid 10-digit Indian mobile number.');
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(form.email || '').trim())) {
      throw new Error('Please enter a valid email address to receive your OTP.');
    }
    if (String(form.password || '').trim().length < 8) {
      throw new Error('Password must be at least 8 characters long.');
    }
    const res = await apiFetch('/api/auth/signup/request-otp', {
      method: 'POST',
      body: JSON.stringify({
        name: form.name,
        phone: form.phone,
        email: form.email,
        password: form.password,
      }),
    });
    setMaskedSignupEmail(res.maskedEmail || form.email);
    setInfoMsg(`6-digit OTP sent to ${res.maskedEmail || form.email}. Check your inbox or spam folder.`);
    setMode('signup-otp');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');

    setLoading(true);
    try {
      if (mode === 'signup') {
        await handleRequestSignupOtp();
        return;
      }

      if (mode === 'signup-otp') {
        const res = await apiFetch('/api/auth/signup/verify-otp', {
          method: 'POST',
          body: JSON.stringify({
            email: form.email,
            code: form.signupOtp,
          }),
        });
        localStorage.setItem('spb_user_token', res.token);
        onAuthSuccess(res.user);
        onClose();
        return;
      }

      if (mode === 'forgot') {
        const res = await apiFetch('/api/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ identifier: form.identifier }),
        });
        setInfoMsg(
          res.maskedEmail
            ? `6-digit recovery code sent to ${res.maskedEmail}.`
            : res.message || 'If an account with a verified email exists, a 6-digit recovery code has been sent.'
        );
        setMode('reset');
        return;
      }

      if (mode === 'reset') {
        if (String(form.newPassword || '').trim().length < 8) {
          setError('New password must be at least 8 characters long.');
          return;
        }
        const res = await apiFetch('/api/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({
            identifier: form.identifier,
            code: form.resetCode,
            newPassword: form.newPassword,
          }),
        });
        localStorage.setItem('spb_user_token', res.token);
        onAuthSuccess(res.user);
        onClose();
        return;
      }

      const data = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          identifier: form.identifier,
          password: form.password,
        }),
      });

      localStorage.setItem('spb_user_token', data.token);
      onAuthSuccess(data.user);
      onClose();
    } catch (err) {
      setError(err.message || 'Authentication failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-md rounded-3xl bg-white p-6 sm:p-7 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          className="absolute right-4 top-4 rounded-full p-2 text-[#6B7280] hover:bg-[#FAF7F2]"
          aria-label="Close"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="inline-flex items-center gap-1.5 rounded-full bg-[#FAF7F2] px-3 py-1 text-[11px] font-bold text-[#D96B27]">
          <Sparkles className="h-3.5 w-3.5" />
          {settings?.shopName || 'Satish Pustak Bhandar'}
        </div>

        <h2 className="mt-3 font-display text-2xl font-bold text-[#1E3A5F]">
          {mode === 'login'
            ? 'Welcome Back'
            : mode === 'signup-otp'
              ? 'Verify Email OTP'
              : mode === 'forgot' || mode === 'reset'
                ? 'Reset Password'
                : 'Create Verified Account'}
        </h2>
        <p className="mt-1 text-xs text-[#6B7280]">
          {mode === 'login'
            ? 'Sign in to view your orders, saved wishlist, and faster checkout.'
            : mode === 'signup-otp'
              ? `Enter the 6-digit OTP sent to ${maskedSignupEmail || form.email} to activate your account.`
              : 'Sign up with email OTP verification for genuine, secure orders.'}
        </p>

        {promptMessage && (
          <div className="mt-3 rounded-xl border border-[#D96B27]/30 bg-[#D96B27]/10 px-3.5 py-2.5 text-xs font-semibold text-[#9A4211]">
            {promptMessage}
          </div>
        )}

        {/* Mode Switcher */}
        <div className="mt-5 grid grid-cols-2 rounded-full bg-[#FAF7F2] p-1 border border-[#EAE2D6]">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError('');
            }}
            className={`rounded-full py-2 text-xs font-bold transition ${
              mode === 'login' ? 'bg-[#1E3A5F] text-white shadow-xs' : 'text-[#6B7280]'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setError('');
            }}
            className={`rounded-full py-2 text-xs font-bold transition ${
              mode === 'signup' || mode === 'signup-otp' ? 'bg-[#1E3A5F] text-white shadow-xs' : 'text-[#6B7280]'
            }`}
          >
            Sign Up
          </button>
        </div>

        {error && (
          <div className="mt-3 rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          {mode === 'signup-otp' ? (
            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#374151]">
                  6-Digit Email OTP *
                </label>
                <div className="relative">
                  <ShieldCheck className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#1E3A5F]" />
                  <input
                    required
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={form.signupOtp}
                    onChange={(e) => setForm({ ...form, signupOtp: e.target.value.replace(/\D/g, '').slice(0, 6) })}
                    placeholder="Enter 6-digit OTP"
                    className="w-full rounded-xl border border-[#E2D9CB] py-2.5 pl-10 pr-3.5 font-mono text-sm tracking-widest focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setMode('signup');
                    setError('');
                    setInfoMsg('');
                  }}
                  className="font-semibold text-[#6B7280] hover:text-[#1E3A5F]"
                >
                  ← Edit details
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={async () => {
                    setError('');
                    setInfoMsg('');
                    setLoading(true);
                    try {
                      await handleRequestSignupOtp();
                    } catch (err) {
                      setError(err.message || 'Could not resend OTP.');
                    } finally {
                      setLoading(false);
                    }
                  }}
                  className="font-semibold text-[#D96B27] hover:underline disabled:opacity-50"
                >
                  Resend OTP
                </button>
              </div>
            </div>
          ) : mode === 'signup' ? (
            <>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#374151]">
                  Full Name *
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9A9185]" />
                  <input
                    required
                    type="text"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="e.g. Priya Sharma"
                    className="w-full rounded-xl border border-[#E2D9CB] py-2.5 pl-10 pr-3.5 text-sm focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#374151]">
                  10-Digit Mobile / WhatsApp Number *
                </label>
                <div className="relative">
                  <Phone className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9A9185]" />
                  <input
                    required
                    type="tel"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    placeholder="e.g. 9876543210"
                    className="w-full rounded-xl border border-[#E2D9CB] py-2.5 pl-10 pr-3.5 text-sm focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#374151]">
                  Email Address * (for Order Confirmation)
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9A9185]" />
                  <input
                    required
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    placeholder="you@example.com"
                    className="w-full rounded-xl border border-[#E2D9CB] py-2.5 pl-10 pr-3.5 text-sm focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>
              </div>
            </>
          ) : (
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#374151]">
                Phone Number or Email *
              </label>
              <div className="relative">
                <Phone className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9A9185]" />
                <input
                  required
                  type="text"
                  value={form.identifier}
                  onChange={(e) => setForm({ ...form, identifier: e.target.value })}
                  placeholder="10-digit phone or email"
                  className="w-full rounded-xl border border-[#E2D9CB] py-2.5 pl-10 pr-3.5 text-sm focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>
            </div>
          )}

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="block text-xs font-semibold text-[#374151]">
                {mode === 'reset' ? 'New Password *' : mode === 'forgot' ? '' : 'Password *'}
              </label>
              {mode === 'login' && (
                <button
                  type="button"
                  onClick={() => {
                    setMode('forgot');
                    setError('');
                    setInfoMsg('');
                  }}
                  className="text-xs font-semibold text-[#D96B27] hover:underline"
                >
                  Forgot password?
                </button>
              )}
            </div>

            {mode === 'forgot' || mode === 'signup-otp' ? null : mode === 'reset' ? (
              <div className="space-y-3">
                <input
                  required
                  type="text"
                  value={form.resetCode}
                  onChange={(e) => setForm({ ...form, resetCode: e.target.value })}
                  placeholder="6-digit recovery code"
                  className="w-full rounded-xl border border-[#E2D9CB] px-3.5 py-2.5 text-sm focus:border-[#1E3A5F] focus:outline-none"
                />
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9A9185]" />
                  <input
                    required
                    type="password"
                    minLength={8}
                    value={form.newPassword}
                    onChange={(e) => setForm({ ...form, newPassword: e.target.value })}
                    placeholder="New password (min 8 characters)"
                    className="w-full rounded-xl border border-[#E2D9CB] py-2.5 pl-10 pr-3.5 text-sm focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>
              </div>
            ) : (
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9A9185]" />
                <input
                  required
                  type="password"
                  minLength={mode === 'signup' ? 8 : 4}
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  placeholder={mode === 'signup' ? 'Min 8 characters' : 'Enter your password'}
                  className="w-full rounded-xl border border-[#E2D9CB] py-2.5 pl-10 pr-3.5 text-sm focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>
            )}
          </div>

          {infoMsg && (
            <div className="rounded-xl bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
              {infoMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-[#1E3A5F] py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#162C49] disabled:opacity-60"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            {mode === 'login'
              ? 'Sign In'
              : mode === 'signup'
                ? 'Send Verification OTP'
                : mode === 'signup-otp'
                  ? 'Verify OTP & Create Account'
                  : mode === 'forgot'
                    ? 'Send Recovery Code'
                    : 'Reset Password & Sign In'}
          </button>

          {(mode === 'forgot' || mode === 'reset') && (
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
                setInfoMsg('');
              }}
              className="w-full text-center text-xs font-semibold text-[#6B7280] hover:text-[#1E3A5F]"
            >
              Back to Sign In
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
