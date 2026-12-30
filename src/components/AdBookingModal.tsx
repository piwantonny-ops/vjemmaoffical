import { useState } from 'react';
import { CheckCircle2, ImagePlus, Megaphone, X } from 'lucide-react';
import { formatUgx } from '../utils/kampala';

interface AdBookingModalProps {
  weeklyPriceUgx: number;
  supportPhone: string;
  secondarySupportPhone?: string;
  supportEmail: string;
  standalone?: boolean;
  onClose?: () => void;
  onOpenPolicy?: () => void;
}

export function AdBookingModal({
  weeklyPriceUgx,
  supportPhone,
  secondarySupportPhone,
  supportEmail,
  standalone = false,
  onClose,
  onOpenPolicy,
}: AdBookingModalProps) {
  const todayStr = new Date().toISOString().slice(0, 10);
  const [advertiserName, setAdvertiserName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [phone, setPhone] = useState('+256 ');
  const [email, setEmail] = useState('');
  const [destinationUrl, setDestinationUrl] = useState('');
  const [startDate, setStartDate] = useState(todayStr);
  const [durationWeeks, setDurationWeeks] = useState(1);
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const totalPrice = weeklyPriceUgx * Math.max(1, durationWeeks);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please select a PNG, JPG, or WebP image.');
      return;
    }
    if (file.size > 2.4 * 1024 * 1024) {
      setError('Image must be smaller than 2.4 MB. Resize/compress it slightly and try again.');
      return;
    }
    setError(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setImageUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/ads/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          advertiserName: advertiserName.trim(),
          businessName: businessName.trim(),
          phone: phone.trim(),
          email: email.trim(),
          imageUrl: imageUrl.trim(),
          destinationUrl: destinationUrl.trim(),
          startDate,
          durationWeeks: Number(durationWeeks),
          description: description.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || 'Could not submit your advertising enquiry.');
      } else {
        setSuccessMsg(json.message);
      }
    } catch {
      setError('Network error while submitting enquiry. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const content = (
    <div className={`w-full rounded-2xl border border-[#A78BFA]/30 bg-[#160B2C] p-6 shadow-2xl ${standalone ? 'mx-auto max-w-2xl' : 'max-w-2xl max-h-[90vh] overflow-y-auto'}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#2A1052] text-[#E5C158]">
            <Megaphone className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs font-semibold text-[#E5C158]">Homepage Banner Advertising</p>
            <h2 className="font-display text-xl font-bold text-white">
              Book Banner Space · {formatUgx(weeklyPriceUgx)} / week
            </h2>
          </div>
        </div>
        {!standalone && onClose && (
          <button onClick={onClose} aria-label="Close advertising booking" className="rounded-lg p-1.5 text-[#CBD5E1] hover:bg-white/10">
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {successMsg ? (
        <div className="mt-6 space-y-4 rounded-xl border border-emerald-400/35 bg-emerald-500/10 p-5 text-sm text-emerald-100">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" />
            <div>
              <p className="font-semibold text-white">Advertising Enquiry Submitted!</p>
              <p className="mt-1 text-xs leading-relaxed text-emerald-100/90">{successMsg}</p>
            </div>
          </div>
          <div className="rounded-lg bg-[#0D061A]/80 p-3 text-xs text-[#DDD6FE]">
            <p className="font-semibold text-[#E5C158]">Next Step — Manual Payment Confirmation</p>
            <p className="mt-1">
              Our administrator reviews every advert before approval and confirms payment directly. You can also follow up on WhatsApp:{' '}
              <strong className="text-white">{supportPhone}</strong>
              {secondarySupportPhone ? ` / ${secondarySupportPhone}` : ''} or email{' '}
              <strong className="text-white">{supportEmail}</strong>.
            </p>
          </div>
          {!standalone && onClose && (
            <button onClick={onClose} className="rounded-lg bg-[#7C3AED] px-4 py-2 text-xs font-semibold text-white">
              Done
            </button>
          )}
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="mt-5 space-y-3.5 text-xs">
          <p className="rounded-lg border border-[#E5C158]/25 bg-[#0D061A] p-3 leading-relaxed text-[#DDD6FE]">
            Price: <strong className="text-[#E5C158]">{formatUgx(weeklyPriceUgx)} per week</strong>. Uploaded adverts are shown in <strong>Fit Entire Image</strong> mode so logos and text are never cropped. Adverts are published <strong>only after admin approval and confirmed payment</strong> (no automatic charges).
          </p>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[#C4B5FD]">Your Name *</label>
              <input required value={advertiserName} onChange={(e) => setAdvertiserName(e.target.value)} placeholder="e.g. Okello Moses" className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white focus:border-[#7C3AED] focus:outline-none" />
            </div>
            <div>
              <label className="mb-1 block text-[#C4B5FD]">Business / Event Name *</label>
              <input required value={businessName} onChange={(e) => setBusinessName(e.target.value)} placeholder="e.g. True Light Boutique" className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white focus:border-[#7C3AED] focus:outline-none" />
            </div>
            <div>
              <label className="mb-1 block text-[#C4B5FD]">Phone / WhatsApp Number *</label>
              <input required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+256 770 000 000" className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white focus:border-[#7C3AED] focus:outline-none" />
            </div>
            <div>
              <label className="mb-1 block text-[#C4B5FD]">Email Address (optional)</label>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@business.com" className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white focus:border-[#7C3AED] focus:outline-none" />
            </div>
            <div>
              <label className="mb-1 block text-[#C4B5FD]">Preferred Start Date *</label>
              <input type="date" required value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white focus:border-[#7C3AED] focus:outline-none" />
            </div>
            <div>
              <label className="mb-1 block text-[#C4B5FD]">Duration (Weeks) *</label>
              <select
                value={durationWeeks}
                onChange={(e) => setDurationWeeks(Number(e.target.value))}
                className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white focus:border-[#7C3AED] focus:outline-none"
              >
                {[1, 2, 3, 4, 8, 12].map((w) => (
                  <option key={w} value={w}>
                    {w} week{w > 1 ? 's' : ''} — {formatUgx(weeklyPriceUgx * w)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[#C4B5FD]">Destination Link (Website, WhatsApp, or Social Page)</label>
            <input value={destinationUrl} onChange={(e) => setDestinationUrl(e.target.value)} placeholder="https://wa.me/256... or https://yourbusiness.com" className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white focus:border-[#7C3AED] focus:outline-none" />
          </div>

          <div className="space-y-2 rounded-lg border border-[#A78BFA]/20 bg-[#0D061A] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 font-semibold text-[#DDD6FE]">
                <ImagePlus className="h-4 w-4 text-[#E5C158]" />
                Advertising Banner Image (PNG / JPG / WebP)
              </label>
              <label className="cursor-pointer rounded-md bg-[#281450] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#7C3AED]">
                Choose Image File
                <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={handleFileChange} className="hidden" />
              </label>
            </div>
            <input
              value={imageUrl.startsWith('data:') ? '' : imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              placeholder={imageUrl.startsWith('data:') ? 'Image file attached (preview below)' : 'Or paste direct image URL (https://...)'}
              className="w-full rounded-lg border border-[#A78BFA]/20 bg-[#160B2C] px-3 py-2 text-white focus:border-[#7C3AED] focus:outline-none"
            />
            {imageUrl && (
              <div className="relative mt-2 h-40 w-full overflow-hidden rounded-lg border border-[#A78BFA]/25 bg-[#120726]">
                <img src={imageUrl} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full scale-110 object-cover opacity-35 blur-xl" />
                <img src={imageUrl} alt="Banner preview" className="relative z-10 h-full w-full object-contain" />
              </div>
            )}
          </div>

          <div>
            <label className="mb-1 block text-[#C4B5FD]">Advertising Description *</label>
            <textarea
              required
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Briefly describe what you are promoting, target audience, and any notes..."
              className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] p-3 text-white focus:border-[#7C3AED] focus:outline-none"
            />
          </div>

          {error && <p className="rounded-lg bg-red-500/15 px-3 py-2 text-red-200">{error}</p>}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#A78BFA]/15 pt-3">
            <div>
              <p className="text-[11px] text-[#94A3B8]">Estimated Total (pay only after review)</p>
              <p className="font-display text-lg font-extrabold text-[#E5C158]">{formatUgx(totalPrice)}</p>
            </div>
            <div className="flex items-center gap-3">
              {onOpenPolicy && (
                <button type="button" onClick={onOpenPolicy} className="text-[11px] text-[#C4B5FD] underline hover:text-white">
                  Read Ad Policy
                </button>
              )}
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#D4AF37] px-5 py-2.5 text-xs font-bold text-[#0D061A] transition hover:bg-[#E5C158] disabled:opacity-60"
              >
                {busy ? 'Submitting...' : 'Submit Booking Enquiry'}
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );

  if (standalone) {
    return <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6">{content}</div>;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Book Banner Advertising">
      {content}
    </div>
  );
}
