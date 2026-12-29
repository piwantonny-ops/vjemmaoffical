import { useState } from 'react';
import { Crown, Laptop, LogOut, Send } from 'lucide-react';
import type {
  Movie,
  MovieRequest,
  NotificationItem,
  PaymentRecord,
  UserProfile,
  WatchProgressItem,
} from '../types';
import { formatKampalaDateTime, formatRemainingTime, formatUgx } from '../utils/kampala';
import { MoviePoster } from './MoviePoster';

interface AccountViewProps {
  user: UserProfile;
  token: string;
  movies: Movie[];
  watchlistIds: string[];
  payments: PaymentRecord[];
  requests: MovieRequest[];
  notifications: NotificationItem[];
  watchProgress: Record<string, WatchProgressItem>;
  sessions: { id: string; deviceLabel: string; ipAddress: string; createdAt: string }[];
  onRefreshAccount: () => void;
  onSelectMovie: (movie: Movie) => void;
  onOpenSubscribe: () => void;
  onLogout: () => void;
}

export function AccountView({
  user,
  token,
  movies,
  watchlistIds,
  payments,
  requests,
  notifications,
  watchProgress,
  sessions,
  onRefreshAccount,
  onSelectMovie,
  onOpenSubscribe,
  onLogout,
}: AccountViewProps) {
  const [reqTitle, setReqTitle] = useState('');
  const [reqYear, setReqYear] = useState('');
  const [reqNotes, setReqNotes] = useState('');
  const [reqFeedback, setReqFeedback] = useState('');

  const [currPass, setCurrPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [passMsg, setPassMsg] = useState('');

  const watchlistMovies = movies.filter((m) => watchlistIds.includes(m.id));
  const continueMovies = movies.filter((m) => (watchProgress[m.id]?.positionSeconds || 0) > 5);

  const submitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/requests', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ title: reqTitle, yearHint: reqYear, notes: reqNotes }),
    });
    if (res.ok) {
      setReqTitle('');
      setReqYear('');
      setReqNotes('');
      setReqFeedback('Movie request submitted. You can track its status below.');
      onRefreshAccount();
    }
  };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/auth/change-password', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ currentPassword: currPass, newPassword: newPass }),
    });
    const data = await res.json();
    if (res.ok) {
      setCurrPass('');
      setNewPass('');
      setPassMsg('Password updated successfully.');
    } else {
      setPassMsg(data.error || 'Could not update password.');
    }
  };

  const revokeSession = async (prefix: string) => {
    await fetch('/api/auth/sessions/revoke', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ sessionIdPrefix: prefix }),
    });
    onRefreshAccount();
  };

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6">
      {/* Header card */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#A78BFA]/25 bg-[#160B2C] p-6">
        <div>
          <p className="text-xs font-medium text-[#E5C158]">Customer Account</p>
          <h1 className="font-display text-2xl font-bold text-white">{user.name}</h1>
          <p className="mt-1 text-xs text-[#CBD5E1]">{user.email} · {user.phone}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={onOpenSubscribe}
            className="flex items-center gap-2 rounded-xl bg-[#7C3AED] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#6D28D9]"
          >
            <Crown className="h-4 w-4 text-[#E5C158]" />
            {user.subscription ? 'Renew / Upgrade Plan' : 'Buy Subscription'}
          </button>
          <button
            onClick={onLogout}
            className="flex items-center gap-2 rounded-xl border border-[#A78BFA]/30 px-4 py-2.5 text-xs font-medium text-[#DDD6FE] hover:bg-[#211142]"
          >
            <LogOut className="h-4 w-4" />
            Sign Out
          </button>
        </div>
      </div>

      {/* Subscription status */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-[#A78BFA]/20 bg-[#160B2C] p-5">
          <p className="text-xs text-[#C4B5FD]">Current Subscription</p>
          <p className="mt-1 font-display text-xl font-bold text-white">
            {user.subscription ? user.subscription.planName : 'No Active Plan'}
          </p>
          <p className="mt-1 text-xs font-medium text-[#E5C158]">
            {formatRemainingTime(user.subscription?.expiresAt)}
          </p>
        </div>
        <div className="rounded-xl border border-[#A78BFA]/20 bg-[#160B2C] p-5">
          <p className="text-xs text-[#C4B5FD]">Started (Uganda EAT)</p>
          <p className="mt-1 font-mono text-sm font-semibold text-white">
            {formatKampalaDateTime(user.subscription?.startsAt)}
          </p>
        </div>
        <div className="rounded-xl border border-[#A78BFA]/20 bg-[#160B2C] p-5">
          <p className="text-xs text-[#C4B5FD]">Expires (Uganda EAT)</p>
          <p className="mt-1 font-mono text-sm font-semibold text-white">
            {formatKampalaDateTime(user.subscription?.expiresAt)}
          </p>
        </div>
      </div>

      {/* Continue watching & watchlist */}
      {continueMovies.length > 0 && (
        <section>
          <h2 className="mb-4 font-display text-xl font-bold text-white">Continue Watching</h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {continueMovies.map((m) => (
              <button key={m.id} onClick={() => onSelectMovie(m)} className="group text-left">
                <MoviePoster movie={m} />
                <p className="mt-2 truncate text-sm font-semibold text-white">{m.title}</p>
                <p className="text-xs text-[#E5C158]">
                  Resume at {Math.floor((watchProgress[m.id]?.positionSeconds || 0) / 60)}m
                </p>
              </button>
            ))}
          </div>
        </section>
      )}

      <section>
        <h2 className="mb-4 font-display text-xl font-bold text-white">My Watchlist ({watchlistMovies.length})</h2>
        {watchlistMovies.length > 0 ? (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-5">
            {watchlistMovies.map((m) => (
              <button key={m.id} onClick={() => onSelectMovie(m)} className="group text-left">
                <MoviePoster movie={m} />
                <p className="mt-2 truncate text-sm font-semibold text-white">{m.title}</p>
              </button>
            ))}
          </div>
        ) : (
          <p className="text-sm text-[#94A3B8]">Save movies using the Watchlist button on any movie page.</p>
        )}
      </section>

      {/* Movie requests */}
      <section className="rounded-2xl border border-[#A78BFA]/20 bg-[#160B2C] p-6">
        <h2 className="font-display text-xl font-bold text-white">Request a Movie</h2>
        <p className="mt-1 text-xs text-[#CBD5E1]">Can't find a Luo-translated movie? Send a request and track its status here.</p>
        <form onSubmit={submitRequest} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-4">
          <input
            required
            value={reqTitle}
            onChange={(e) => setReqTitle(e.target.value)}
            placeholder="Movie or Series Title"
            className="rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-sm text-white sm:col-span-2"
          />
          <input
            value={reqYear}
            onChange={(e) => setReqYear(e.target.value)}
            placeholder="Year (optional)"
            className="rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-sm text-white"
          />
          <button
            type="submit"
            className="flex items-center justify-center gap-1.5 rounded-lg bg-[#7C3AED] px-4 py-2 text-sm font-semibold text-white hover:bg-[#6D28D9]"
          >
            <Send className="h-4 w-4" />
            Submit Request
          </button>
          <input
            value={reqNotes}
            onChange={(e) => setReqNotes(e.target.value)}
            placeholder="Optional notes (language, actor, season...)"
            className="rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-sm text-white sm:col-span-4"
          />
        </form>
        {reqFeedback && <p className="mt-2 text-xs text-[#86EFAC]">{reqFeedback}</p>}

        {requests.length > 0 && (
          <div className="mt-4 divide-y divide-[#A78BFA]/15">
            {requests.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-xs">
                <div>
                  <span className="font-semibold text-white">{r.title}</span>
                  {r.yearHint && <span className="ml-2 text-[#94A3B8]">({r.yearHint})</span>}
                  {r.adminNote && <p className="mt-0.5 text-[#C4B5FD]">Admin note: {r.adminNote}</p>}
                </div>
                <span className="capitalize font-medium text-[#E5C158]">{r.status.replace('_', ' ')}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Payment history */}
      <section className="rounded-2xl border border-[#A78BFA]/20 bg-[#160B2C] p-6">
        <h2 className="mb-4 font-display text-xl font-bold text-white">Payment History</h2>
        {payments.length === 0 ? (
          <p className="text-sm text-[#94A3B8]">No payments recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#A78BFA]/20 text-[#C4B5FD]">
                <tr>
                  <th className="py-2 pr-4">Reference</th>
                  <th className="py-2 pr-4">Plan</th>
                  <th className="py-2 pr-4">Gateway</th>
                  <th className="py-2 pr-4">Amount</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2">Date (EAT)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#A78BFA]/10 tabular-nums">
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2.5 pr-4 font-mono text-[#DDD6FE]">{p.providerRef}</td>
                    <td className="py-2.5 pr-4 text-white">{p.planName}</td>
                    <td className="py-2.5 pr-4 uppercase text-[#C4B5FD]">{p.gatewayKey}</td>
                    <td className="py-2.5 pr-4 font-mono text-[#E5C158]">{formatUgx(p.amountUgx)}</td>
                    <td className="py-2.5 pr-4 capitalize text-white">{p.status}</td>
                    <td className="py-2.5 text-[#94A3B8]">{formatKampalaDateTime(p.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Sessions, password, notifications */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <div className="rounded-2xl border border-[#A78BFA]/20 bg-[#160B2C] p-6">
          <h2 className="mb-3 font-display text-lg font-bold text-white">Active Devices &amp; Sessions</h2>
          <div className="space-y-2.5">
            {sessions.map((s) => (
              <div key={s.id} className="flex items-center justify-between gap-2 rounded-lg bg-[#0D061A] px-3 py-2.5 text-xs">
                <div className="flex items-center gap-2">
                  <Laptop className="h-4 w-4 text-[#A78BFA]" />
                  <div>
                    <p className="font-medium text-white">{s.deviceLabel}</p>
                    <p className="text-[#94A3B8]">{formatKampalaDateTime(s.createdAt)}</p>
                  </div>
                </div>
                <button onClick={() => revokeSession(s.id)} className="text-red-300 hover:underline">
                  Revoke
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-[#A78BFA]/20 bg-[#160B2C] p-6">
          <h2 className="mb-3 font-display text-lg font-bold text-white">Change Password</h2>
          <form onSubmit={changePassword} className="space-y-2.5">
            <input
              type="password"
              required
              value={currPass}
              onChange={(e) => setCurrPass(e.target.value)}
              placeholder="Current password"
              className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-xs text-white"
            />
            <input
              type="password"
              required
              value={newPass}
              onChange={(e) => setNewPass(e.target.value)}
              placeholder="New password (6+ chars)"
              className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-xs text-white"
            />
            <button type="submit" className="rounded-lg bg-[#7C3AED] px-4 py-2 text-xs font-semibold text-white hover:bg-[#6D28D9]">
              Update Password
            </button>
            {passMsg && <p className="text-xs text-[#E5C158]">{passMsg}</p>}
          </form>
        </div>
      </div>

      {notifications.length > 0 && (
        <section className="rounded-2xl border border-[#A78BFA]/20 bg-[#160B2C] p-6">
          <h2 className="mb-3 font-display text-lg font-bold text-white">Notifications</h2>
          <div className="space-y-2">
            {notifications.slice(0, 5).map((n) => (
              <div key={n.id} className="rounded-lg bg-[#0D061A] px-3.5 py-2.5 text-xs">
                <p className="font-semibold text-white">{n.title}</p>
                <p className="mt-0.5 text-[#CBD5E1]">{n.body}</p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
