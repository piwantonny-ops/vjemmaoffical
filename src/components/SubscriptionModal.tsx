import { useState } from 'react';
import { CheckCircle2, Crown, ShieldCheck, Smartphone, X } from 'lucide-react';
import type { PaymentGatewayConfig, PaymentRecord, SubscriptionPlan, SubscriptionRecord } from '../types';
import { formatKampalaDateTime, formatUgx } from '../utils/kampala';

interface SubscriptionModalProps {
  plans: SubscriptionPlan[];
  gateways: PaymentGatewayConfig[];
  token: string | null;
  defaultPhone?: string;
  initialPlanId?: string;
  onRequireAuth: () => void;
  onActivated: (sub: SubscriptionRecord) => void;
  onClose: () => void;
}

export function SubscriptionModal({
  plans,
  gateways,
  token,
  defaultPhone = '+256 ',
  initialPlanId,
  onRequireAuth,
  onActivated,
  onClose,
}: SubscriptionModalProps) {
  const [selectedPlanId, setSelectedPlanId] = useState(initialPlanId || plans[3]?.id || plans[0]?.id || '');
  const [gatewayKey, setGatewayKey] = useState<string>(gateways[0]?.providerKey || 'intesapay');
  const [phone, setPhone] = useState(defaultPhone);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingPayment, setPendingPayment] = useState<PaymentRecord | null>(null);
  const [pendingMode, setPendingMode] = useState<'sandbox' | 'live' | 'unconfigured'>('sandbox');
  const [pendingNote, setPendingNote] = useState<string>('');
  const [endpointNote, setEndpointNote] = useState<string>('');
  const [verifiedSub, setVerifiedSub] = useState<SubscriptionRecord | null>(null);

  const selectedPlan = plans.find((p) => p.id === selectedPlanId);

  const initiate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) {
      onClose();
      onRequireAuth();
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/payments/initiate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ planId: selectedPlanId, gatewayKey, phone: phone.trim() }),
      });
      const data = await res.json();
      if (!res.ok || data.ok === false) {
        setError(data.message || data.error || 'Could not start payment.');
      } else {
        setPendingPayment(data.payment);
        setPendingMode(data.mode || 'sandbox');
        setPendingNote(data.message);
        setEndpointNote(data.endpointPreview || '');
      }
    } catch {
      setError('Network error starting payment.');
    } finally {
      setBusy(false);
    }
  };

  const verifySandbox = async (outcome: 'successful' | 'failed') => {
    if (!pendingPayment || !token) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/payments/${pendingPayment.id}/sandbox-verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ outcome }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Verification failed.');
      } else if (outcome === 'successful' && data.subscription) {
        setVerifiedSub(data.subscription);
        onActivated(data.subscription);
      } else {
        setError(data.payment?.failureReason || 'Payment failed.');
        setPendingPayment(null);
      }
    } catch {
      setError('Verification request failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm overflow-y-auto">
      <div className="my-auto w-full max-w-2xl rounded-2xl border border-[#A78BFA]/30 bg-[#160B2C] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium text-[#E5C158]">
              <Crown className="h-4 w-4" />
              <span>Mobile Money &amp; Card Checkout · Africa/Kampala (EAT)</span>
            </div>
            <h3 className="mt-1 font-display text-2xl font-bold text-white">Choose Your Streaming Plan</h3>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-[#CBD5E1] hover:bg-white/10">
            <X className="h-5 w-5" />
          </button>
        </div>

        {verifiedSub ? (
          <div className="mt-6 space-y-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-6 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-400" />
            <h4 className="font-display text-xl font-bold text-white">Subscription Activated!</h4>
            <p className="text-sm text-[#DDD6FE]">
              {verifiedSub.planName} verified server-side. Active until{' '}
              <strong className="text-[#E5C158]">{formatKampalaDateTime(verifiedSub.expiresAt)}</strong>.
            </p>
            <button
              onClick={onClose}
              className="rounded-lg bg-[#7C3AED] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#6D28D9]"
            >
              Start Watching Now
            </button>
          </div>
        ) : pendingPayment ? (
          <div className="mt-5 space-y-4 rounded-xl border border-[#D4AF37]/30 bg-[#0D061A] p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#E5C158]">
                {pendingMode === 'live' ? 'Live Payment Initiated — Awaiting Verification' : 'Sandbox Preview — Pending Verification'}
              </span>
              <span className="font-mono text-xs text-[#C4B5FD]">{pendingPayment.providerRef}</span>
            </div>
            <p className="text-sm text-white">
              Amount: <strong className="font-mono text-[#E5C158]">{formatUgx(pendingPayment.amountUgx)}</strong> via{' '}
              <strong className="uppercase">{pendingPayment.gatewayKey}</strong> to <strong>{pendingPayment.phone}</strong>
            </p>
            <p className="text-xs leading-relaxed text-[#CBD5E1]">{pendingNote}</p>
            {endpointNote && (
              <p className="rounded-lg bg-[#160B2C] px-3 py-2 font-mono text-[11px] text-[#A78BFA]">
                API Adapter: {endpointNote}
              </p>
            )}
            {error && <p className="rounded-lg bg-red-500/15 px-3 py-2 text-xs text-red-200">{error}</p>}
            {pendingMode === 'live' ? (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-xs text-[#C4B5FD]">
                  Complete the mobile money PIN prompt on your phone. Access activates automatically once the server confirms payment.
                </span>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg bg-[#7C3AED] px-4 py-2 text-xs font-semibold text-white hover:bg-[#6D28D9]"
                >
                  Done
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  disabled={busy}
                  onClick={() => verifySandbox('successful')}
                  className="flex-1 rounded-lg bg-[#7C3AED] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#6D28D9] disabled:opacity-60"
                >
                  {busy ? 'Verifying...' : 'Simulate Approved PIN (Sandbox)'}
                </button>
                <button
                  disabled={busy}
                  onClick={() => verifySandbox('failed')}
                  className="rounded-lg border border-red-400/30 px-4 py-2.5 text-xs font-medium text-red-200 hover:bg-red-500/15 disabled:opacity-60"
                >
                  Simulate Failed Payment
                </button>
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={initiate} className="mt-5 space-y-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {plans.map((plan) => {
                const active = plan.id === selectedPlanId;
                return (
                  <button
                    key={plan.id}
                    type="button"
                    onClick={() => setSelectedPlanId(plan.id)}
                    className={`rounded-xl border p-4 text-left transition-colors ${
                      active
                        ? 'border-[#E5C158] bg-[#281450]'
                        : 'border-[#A78BFA]/20 bg-[#0D061A] hover:border-[#7C3AED]'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-display text-base font-bold text-white">{plan.name}</span>
                      <span className="font-mono text-sm font-semibold tabular-nums text-[#E5C158]">
                        {formatUgx(plan.priceUgx)}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#CBD5E1]">{plan.description}</p>
                    <p className="mt-2 text-[11px] text-[#C4B5FD]">
                      Up to {plan.maxQuality} · {plan.allowDownloads ? 'Downloads included' : 'Streaming only'}
                    </p>
                  </button>
                );
              })}
            </div>

            <div>
              <label className="mb-2 block text-xs font-medium text-[#C4B5FD]">Select Payment Gateway</label>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {gateways.map((gw) => (
                  <button
                    key={gw.id}
                    type="button"
                    onClick={() => setGatewayKey(gw.providerKey)}
                    className={`flex flex-col rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                      gatewayKey === gw.providerKey
                        ? 'border-[#7C3AED] bg-[#281450]'
                        : 'border-[#A78BFA]/20 bg-[#0D061A] hover:border-[#A78BFA]/45'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-white">{gw.displayName}</span>
                      <span className="text-[11px] text-[#E5C158]">{gw.mode === 'live' ? 'Live' : 'Sandbox'}</span>
                    </div>
                    <span className="mt-0.5 text-[11px] text-[#C4B5FD]">{gw.supportedMethods.join(' · ')}</span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-[#C4B5FD]">
                <Smartphone className="h-3.5 w-3.5" />
                MTN MoMo / Airtel Money Number
              </label>
              <input
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+256 770 000 000"
                className="w-full rounded-lg border border-[#A78BFA]/30 bg-[#0D061A] px-3.5 py-2.5 text-sm text-white focus:border-[#7C3AED] focus:outline-none"
              />
            </div>

            {error && <p className="rounded-lg bg-red-500/15 px-3 py-2 text-xs text-red-200">{error}</p>}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#A78BFA]/15 pt-4">
              <div className="flex items-center gap-2 text-xs text-[#C4B5FD]">
                <ShieldCheck className="h-4 w-4 text-[#E5C158]" />
                <span>Verified strictly server-side</span>
              </div>
              <button
                type="submit"
                disabled={busy || !selectedPlan}
                className="rounded-lg bg-[#7C3AED] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#6D28D9] disabled:opacity-60"
              >
                {busy
                  ? 'Sending prompt...'
                  : token
                  ? `Pay ${selectedPlan ? formatUgx(selectedPlan.priceUgx) : ''}`
                  : 'Sign In to Subscribe'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
