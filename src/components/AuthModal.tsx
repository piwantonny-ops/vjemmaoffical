import { useState } from 'react';
import { Eye, EyeOff, X } from 'lucide-react';
import type { UserProfile } from '../types';

interface AuthModalProps {
  initialMode?: 'login' | 'register';
  onClose: () => void;
  onSuccess: (token: string, user: UserProfile) => void;
}

export function AuthModal({ initialMode = 'login', onClose, onSuccess }: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('+256 ');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [marketingOptIn, setMarketingOptIn] = useState(false); // Always unchecked by default
  const [showPass, setShowPass] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (mode === 'register' && !termsAccepted) {
      setError('Please read and accept the Terms and Conditions and Privacy Policy to create your account.');
      return;
    }
    setBusy(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const body =
        mode === 'login'
          ? { identifier: identifier.trim(), password }
          : {
              name: name.trim(),
              phone: phone.trim(),
              email: email.trim(),
              password,
              termsAccepted,
              marketingOptIn,
            };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Authentication failed.');
      } else {
        onSuccess(data.token, data.user);
      }
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-2xl border border-[#A78BFA]/30 bg-[#160B2C] p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-[#E5C158]">VJ Emma Account</p>
            <h3 className="font-display text-xl font-bold text-white">
              {mode === 'login' ? 'Sign in to watch' : 'Create your account'}
            </h3>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-[#CBD5E1] hover:bg-white/10">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 flex gap-1 rounded-lg bg-[#0D061A] p-1">
          <button
            type="button"
            onClick={() => { setMode('login'); setError(null); }}
            className={`flex-1 rounded-md py-2 text-xs font-semibold transition-colors ${mode === 'login' ? 'bg-[#7C3AED] text-white' : 'text-[#C4B5FD] hover:text-white'}`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => { setMode('register'); setError(null); }}
            className={`flex-1 rounded-md py-2 text-xs font-semibold transition-colors ${mode === 'register' ? 'bg-[#7C3AED] text-white' : 'text-[#C4B5FD] hover:text-white'}`}
          >
            Create Account
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          {mode === 'register' ? (
            <>
              <div>
                <label className="mb-1 block text-xs text-[#C4B5FD]">Full Name</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Okello Daniel"
                  className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2.5 text-sm text-white focus:border-[#7C3AED] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#C4B5FD]">Phone Number (MTN / Airtel)</label>
                <input
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+256 770 000 000"
                  className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2.5 text-sm text-white focus:border-[#7C3AED] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#C4B5FD]">Email Address</label>
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2.5 text-sm text-white focus:border-[#7C3AED] focus:outline-none"
                />
              </div>
            </>
          ) : (
            <div>
              <label className="mb-1 block text-xs text-[#C4B5FD]">Email or Phone Number</label>
              <input
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="you@example.com or +256..."
                className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2.5 text-sm text-white focus:border-[#7C3AED] focus:outline-none"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs text-[#C4B5FD]">Password</label>
            <div className="relative">
              <input
                required
                type={showPass ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2.5 pr-10 text-sm text-white focus:border-[#7C3AED] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPass((p) => !p)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#A78BFA]"
              >
                {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {mode === 'register' && (
            <div className="space-y-2.5 rounded-xl border border-[#A78BFA]/20 bg-[#0D061A] p-3 text-xs text-[#DDD6FE]">
              <label className="flex cursor-pointer items-start gap-2.5 leading-snug">
                <input
                  type="checkbox"
                  required
                  checked={termsAccepted}
                  onChange={(e) => setTermsAccepted(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[#7C3AED]"
                />
                <span>
                  I have read and accept the{' '}
                  <a
                    href="/legal/terms-and-conditions"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-[#E5C158] underline hover:text-white"
                  >
                    Terms and Conditions
                  </a>{' '}
                  and{' '}
                  <a
                    href="/legal/privacy-policy"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-[#E5C158] underline hover:text-white"
                  >
                    Privacy Policy
                  </a>
                  .
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-2.5 border-t border-[#A78BFA]/15 pt-2.5 leading-snug text-[#C4B5FD]">
                <input
                  type="checkbox"
                  checked={marketingOptIn}
                  onChange={(e) => setMarketingOptIn(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[#7C3AED]"
                />
                <span>
                  Optional: Send me movie release updates and promotions (you can opt out anytime).
                </span>
              </label>
            </div>
          )}

          {error && <p className="rounded-lg bg-red-500/15 px-3 py-2 text-xs text-red-200">{error}</p>}

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-[#7C3AED] py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#6D28D9] disabled:opacity-60"
          >
            {busy ? 'Please wait...' : mode === 'login' ? 'Sign In' : 'Create Account'}
          </button>
        </form>
      </div>
    </div>
  );
}
