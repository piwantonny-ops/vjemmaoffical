import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Eye,
  EyeOff,
  ImagePlus,
  Megaphone,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  AdBookingRequest,
  BannerBackgroundStyle,
  BannerCarouselSettings,
  BannerDisplayMode,
  BannerHeightPreset,
  BannerType,
  PromotionalBanner,
} from '../types';
import { formatKampalaDateTime, formatUgx } from '../utils/kampala';

interface BannerAdminSectionProps {
  adminToken: string;
  banners: PromotionalBanner[];
  bannerSettings: BannerCarouselSettings;
  adBookings: AdBookingRequest[];
  onRefresh: () => void;
  onToast: (msg: string) => void;
}

type BannerLifecycle = 'active' | 'scheduled' | 'expired' | 'inactive';

function getBannerLifecycle(banner: PromotionalBanner): BannerLifecycle {
  if (!banner.isActive) return 'inactive';
  const now = Date.now();
  if (banner.startsAt) {
    const startMs = new Date(banner.startsAt).getTime();
    if (Number.isFinite(startMs) && startMs > now) return 'scheduled';
  }
  if (banner.endsAt) {
    const endMs = new Date(banner.endsAt).getTime();
    if (Number.isFinite(endMs) && endMs < now) return 'expired';
  }
  return 'active';
}

const TYPE_LABELS: Record<BannerType, string> = {
  movie_promo: 'Movie Promo',
  business_promo: 'Business Promo',
  announcement: 'Announcement',
  paid_ad: 'Paid Customer Ad',
};

const EMPTY_DRAFT = {
  title: '',
  type: 'movie_promo' as BannerType,
  desktopImageUrl: '',
  mobileImageUrl: '',
  destinationUrl: '',
  displayMode: 'contain' as BannerDisplayMode,
  backgroundStyle: 'blur' as BannerBackgroundStyle,
  positionX: 50,
  positionY: 50,
  sortOrder: 1,
  durationSeconds: 6,
  startsAt: '',
  endsAt: '',
  isActive: true,
  advertiserName: '',
  businessName: '',
};

function toDateInput(iso?: string): string {
  if (!iso) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

export function BannerAdminSection({
  adminToken,
  banners,
  bannerSettings,
  adBookings,
  onRefresh,
  onToast,
}: BannerAdminSectionProps) {
  const [settingsDraft, setSettingsDraft] = useState<BannerCarouselSettings>(bannerSettings);
  const [savingSettings, setSavingSettings] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState({
    ...EMPTY_DRAFT,
    displayMode: bannerSettings.defaultDisplayMode || 'contain',
    backgroundStyle: bannerSettings.defaultBackgroundStyle || 'blur',
    durationSeconds: bannerSettings.slideIntervalSeconds || 6,
    sortOrder: banners.length + 1,
  });
  const [savingBanner, setSavingBanner] = useState(false);
  const [bannerFilter, setBannerFilter] = useState<'all' | BannerLifecycle>('all');
  const [bookingFilter, setBookingFilter] = useState<'all' | AdBookingRequest['status']>('all');
  const [bookingNotes, setBookingNotes] = useState<Record<string, { paymentRef: string; adminNote: string }>>({});

  const sortedBanners = useMemo(
    () => [...banners].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
    [banners]
  );

  const filteredBanners = useMemo(
    () => sortedBanners.filter((b) => bannerFilter === 'all' || getBannerLifecycle(b) === bannerFilter),
    [sortedBanners, bannerFilter]
  );

  const filteredBookings = useMemo(
    () =>
      [...adBookings]
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .filter((b) => bookingFilter === 'all' || b.status === bookingFilter),
    [adBookings, bookingFilter]
  );

  const counts = useMemo(() => {
    const res = { active: 0, scheduled: 0, expired: 0, inactive: 0 };
    for (const b of banners) res[getBannerLifecycle(b)] += 1;
    return res;
  }, [banners]);

  const readImageFile = (file: File | undefined, field: 'desktopImageUrl' | 'mobileImageUrl') => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onToast('Please select a PNG, JPG, WebP, or GIF image.');
      return;
    }
    if (file.size > 2.4 * 1024 * 1024) {
      onToast('Image must be smaller than 2.4 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setDraft((prev) => ({ ...prev, [field]: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  };

  const resetForm = () => {
    setEditingId(null);
    setDraft({
      ...EMPTY_DRAFT,
      displayMode: settingsDraft.defaultDisplayMode || 'contain',
      backgroundStyle: settingsDraft.defaultBackgroundStyle || 'blur',
      durationSeconds: settingsDraft.slideIntervalSeconds || 6,
      sortOrder: banners.length + 1,
    });
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const res = await fetch('/api/admin/banner-settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify(settingsDraft),
      });
      const json = await res.json();
      if (!res.ok) onToast(json.error || 'Failed to save carousel settings.');
      else {
        onToast('Banner carousel settings saved.');
        onRefresh();
      }
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.desktopImageUrl.trim()) {
      onToast('Please upload or paste a desktop banner image first.');
      return;
    }
    setSavingBanner(true);
    try {
      const payload = {
        ...draft,
        startsAt: draft.startsAt ? `${draft.startsAt}T00:00:00+03:00` : '',
        endsAt: draft.endsAt ? `${draft.endsAt}T23:59:59+03:00` : '',
        positionX: Number(draft.positionX),
        positionY: Number(draft.positionY),
        sortOrder: Number(draft.sortOrder),
        durationSeconds: Number(draft.durationSeconds),
      };
      const url = editingId ? `/api/admin/banners/${editingId}` : '/api/admin/banners';
      const method = editingId ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        onToast(json.error || 'Could not save banner.');
      } else {
        onToast(editingId ? `Updated banner "${draft.title}".` : `Created banner "${draft.title}".`);
        resetForm();
        onRefresh();
      }
    } finally {
      setSavingBanner(false);
    }
  };

  const handleEditBanner = (b: PromotionalBanner) => {
    setEditingId(b.id);
    setDraft({
      title: b.title,
      type: b.type,
      desktopImageUrl: b.desktopImageUrl,
      mobileImageUrl: b.mobileImageUrl || '',
      destinationUrl: b.destinationUrl || '',
      displayMode: b.displayMode || 'contain',
      backgroundStyle: b.backgroundStyle || 'blur',
      positionX: b.positionX ?? 50,
      positionY: b.positionY ?? 50,
      sortOrder: b.sortOrder ?? 1,
      durationSeconds: b.durationSeconds ?? 6,
      startsAt: toDateInput(b.startsAt),
      endsAt: toDateInput(b.endsAt),
      isActive: b.isActive,
      advertiserName: b.advertiserName || '',
      businessName: b.businessName || '',
    });
    document.getElementById('banner-editor-card')?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleToggleBannerActive = async (b: PromotionalBanner) => {
    const res = await fetch(`/api/admin/banners/${b.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ isActive: !b.isActive }),
    });
    if (res.ok) {
      onToast(`${b.title} is now ${!b.isActive ? 'active' : 'hidden'}.`);
      onRefresh();
    }
  };

  const handleMoveOrder = async (b: PromotionalBanner, direction: -1 | 1) => {
    const idx = sortedBanners.findIndex((item) => item.id === b.id);
    const swapWith = sortedBanners[idx + direction];
    if (!swapWith) return;
    await Promise.all([
      fetch(`/api/admin/banners/${b.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ sortOrder: swapWith.sortOrder }),
      }),
      fetch(`/api/admin/banners/${swapWith.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ sortOrder: b.sortOrder }),
      }),
    ]);
    onToast('Banner order updated.');
    onRefresh();
  };

  const handleDeleteBanner = async (b: PromotionalBanner) => {
    const res = await fetch(`/api/admin/banners/${b.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    if (res.ok) {
      onToast(`Removed banner "${b.title}".`);
      if (editingId === b.id) resetForm();
      onRefresh();
    }
  };

  const handleBookingAction = async (booking: AdBookingRequest, payload: Record<string, unknown>, successMsg: string) => {
    const noteDraft = bookingNotes[booking.id];
    const res = await fetch(`/api/admin/ad-bookings/${booking.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        ...(noteDraft ? { paymentRef: noteDraft.paymentRef, adminNote: noteDraft.adminNote } : {}),
        ...payload,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      onToast(json.error || 'Could not update ad booking.');
    } else {
      onToast(successMsg);
      onRefresh();
    }
  };

  const previewBgClass =
    draft.backgroundStyle === 'solid_purple'
      ? 'bg-[#281450]'
      : draft.backgroundStyle === 'solid_dark'
      ? 'bg-[#090412]'
      : 'bg-[#120726]';

  const previewImgFit = draft.displayMode === 'cover' || draft.displayMode === 'custom' ? 'object-cover' : 'object-contain';
  const previewImgPos =
    draft.displayMode === 'custom' ? { objectPosition: `${draft.positionX}% ${draft.positionY}%` } : { objectPosition: 'center center' };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold">Banner &amp; Advertisement Management</h1>
        <p className="mt-1 text-xs text-[#CBD5E1]">
          Control the clean promotional homepage banner carousel, upload desktop &amp; mobile artwork, preview before publishing, and review paid customer ad bookings ({formatUgx(settingsDraft.weeklyAdPriceUgx)}/week).
        </p>
      </div>

      {/* Carousel Settings */}
      <form onSubmit={handleSaveSettings} className="rounded-xl border border-[#A78BFA]/25 bg-[#160B2C] p-5 text-xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold text-white">Carousel Display &amp; Pricing Settings</h2>
            <p className="text-[11px] text-[#C4B5FD]">
              Default fitting is <strong>Fit Entire Image</strong> so posters and adverts are never cut off.
            </p>
          </div>
          <button
            type="submit"
            disabled={savingSettings}
            className="rounded-lg bg-[#7C3AED] px-4 py-2 font-semibold text-white hover:bg-[#6D28D9] disabled:opacity-60"
          >
            {savingSettings ? 'Saving...' : 'Save Carousel Settings'}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-[#C4B5FD]">Banner Height Preset</label>
            <select
              value={settingsDraft.heightPreset}
              onChange={(e) => setSettingsDraft({ ...settingsDraft, heightPreset: e.target.value as BannerHeightPreset })}
              className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white"
            >
              <option value="standard">Standard (260–430px)</option>
              <option value="large">Large (300–520px)</option>
              <option value="cinema">Cinema (340–590px)</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[#C4B5FD]">Transition Style</label>
            <select
              value={settingsDraft.transition}
              onChange={(e) => setSettingsDraft({ ...settingsDraft, transition: e.target.value as 'slide' | 'fade' })}
              className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white"
            >
              <option value="slide">Smooth Slide</option>
              <option value="fade">Crossfade</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[#C4B5FD]">Default Display Mode</label>
            <select
              value={settingsDraft.defaultDisplayMode}
              onChange={(e) => setSettingsDraft({ ...settingsDraft, defaultDisplayMode: e.target.value as BannerDisplayMode })}
              className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white"
            >
              <option value="contain">Fit Entire Image (No Cropping)</option>
              <option value="cover">Fill Banner (May Crop Edges)</option>
              <option value="custom">Custom Position</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[#C4B5FD]">Default Background Style</label>
            <select
              value={settingsDraft.defaultBackgroundStyle}
              onChange={(e) => setSettingsDraft({ ...settingsDraft, defaultBackgroundStyle: e.target.value as BannerBackgroundStyle })}
              className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white"
            >
              <option value="blur">Subtle Blurred Image Match</option>
              <option value="solid_purple">Solid Royal Purple</option>
              <option value="solid_dark">Solid Deep Dark</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[#C4B5FD]">Slide Interval (Seconds)</label>
            <input
              type="number"
              min={3}
              max={30}
              value={settingsDraft.slideIntervalSeconds}
              onChange={(e) => setSettingsDraft({ ...settingsDraft, slideIntervalSeconds: Number(e.target.value) })}
              className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-[#C4B5FD]">Weekly Ad Price (UGX)</label>
            <input
              type="number"
              min={1000}
              step={500}
              value={settingsDraft.weeklyAdPriceUgx}
              onChange={(e) => setSettingsDraft({ ...settingsDraft, weeklyAdPriceUgx: Number(e.target.value) })}
              className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-[#E5C158]"
            />
          </div>
          <div className="flex flex-wrap items-center gap-4 pt-5 sm:col-span-2">
            <label className="flex items-center gap-2 text-[#DDD6FE]">
              <input
                type="checkbox"
                checked={settingsDraft.autoSlide}
                onChange={(e) => setSettingsDraft({ ...settingsDraft, autoSlide: e.target.checked })}
              />
              Auto-slide
            </label>
            <label className="flex items-center gap-2 text-[#DDD6FE]">
              <input
                type="checkbox"
                checked={settingsDraft.showArrows}
                onChange={(e) => setSettingsDraft({ ...settingsDraft, showArrows: e.target.checked })}
              />
              Show arrows
            </label>
            <label className="flex items-center gap-2 text-[#DDD6FE]">
              <input
                type="checkbox"
                checked={settingsDraft.showDots}
                onChange={(e) => setSettingsDraft({ ...settingsDraft, showDots: e.target.checked })}
              />
              Show indicator dots
            </label>
          </div>
        </div>
      </form>

      {/* Create / Edit Banner + Side-by-Side Preview */}
      <form id="banner-editor-card" onSubmit={handleSaveBanner} className="rounded-xl border border-[#E5C158]/30 bg-[#160B2C] p-5 text-xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Megaphone className="h-4 w-4 text-[#E5C158]" />
            <h2 className="font-display text-base font-bold text-white">
              {editingId ? 'Edit Promotional Banner' : 'Add New Promotional Banner'}
            </h2>
          </div>
          {editingId && (
            <button type="button" onClick={resetForm} className="rounded-lg border border-[#A78BFA]/30 px-3 py-1.5 text-[#DDD6FE] hover:bg-[#281450]">
              Cancel Edit
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-[#C4B5FD]">Banner Title (internal &amp; alt text only — never overlaid on image) *</label>
            <input
              required
              value={draft.title}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              placeholder="e.g. Weekend Luo Movie Premiere"
              className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-[#C4B5FD]">Banner Type</label>
            <select
              value={draft.type}
              onChange={(e) => setDraft({ ...draft, type: e.target.value as BannerType })}
              className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white"
            >
              <option value="movie_promo">Movie Promo</option>
              <option value="business_promo">Business Promo</option>
              <option value="announcement">Announcement</option>
              <option value="paid_ad">Paid Customer Ad</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[#C4B5FD]">Destination Link</label>
            <input
              value={draft.destinationUrl}
              onChange={(e) => setDraft({ ...draft, destinationUrl: e.target.value })}
              placeholder="/movie/slug or https://..."
              className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white"
            />
          </div>

          {/* Desktop Image */}
          <div className="space-y-1.5 rounded-lg border border-[#A78BFA]/20 bg-[#0D061A] p-3 sm:col-span-2">
            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 font-semibold text-[#DDD6FE]">
                <ImagePlus className="h-3.5 w-3.5 text-[#E5C158]" />
                Desktop Image *
              </label>
              <label className="cursor-pointer rounded bg-[#281450] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#7C3AED]">
                Upload Desktop File
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  onChange={(e) => readImageFile(e.target.files?.[0], 'desktopImageUrl')}
                />
              </label>
            </div>
            <input
              value={draft.desktopImageUrl.startsWith('data:') ? '' : draft.desktopImageUrl}
              onChange={(e) => setDraft({ ...draft, desktopImageUrl: e.target.value })}
              placeholder={draft.desktopImageUrl.startsWith('data:') ? 'Uploaded desktop file attached' : 'Or paste URL (/posters/... or https://...)'}
              className="w-full rounded border border-[#A78BFA]/20 bg-[#160B2C] px-2.5 py-1.5 text-white"
            />
          </div>

          {/* Mobile Image */}
          <div className="space-y-1.5 rounded-lg border border-[#A78BFA]/20 bg-[#0D061A] p-3 sm:col-span-2">
            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 font-semibold text-[#DDD6FE]">
                <ImagePlus className="h-3.5 w-3.5 text-[#C4B5FD]" />
                Mobile Image (optional override)
              </label>
              <label className="cursor-pointer rounded bg-[#281450] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#7C3AED]">
                Upload Mobile File
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  onChange={(e) => readImageFile(e.target.files?.[0], 'mobileImageUrl')}
                />
              </label>
            </div>
            <div className="flex gap-2">
              <input
                value={draft.mobileImageUrl.startsWith('data:') ? '' : draft.mobileImageUrl}
                onChange={(e) => setDraft({ ...draft, mobileImageUrl: e.target.value })}
                placeholder={draft.mobileImageUrl.startsWith('data:') ? 'Uploaded mobile file attached' : 'Optional mobile artwork URL'}
                className="flex-1 rounded border border-[#A78BFA]/20 bg-[#160B2C] px-2.5 py-1.5 text-white"
              />
              {draft.mobileImageUrl && (
                <button type="button" onClick={() => setDraft({ ...draft, mobileImageUrl: '' })} className="rounded bg-red-500/20 px-2 text-red-200 hover:bg-red-500/35">
                  Clear
                </button>
              )}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[#C4B5FD]">Image Fitting Mode</label>
            <select
              value={draft.displayMode}
              onChange={(e) => setDraft({ ...draft, displayMode: e.target.value as BannerDisplayMode })}
              className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white"
            >
              <option value="contain">Fit Entire Image (Recommended)</option>
              <option value="cover">Fill Banner (Crops Edges)</option>
              <option value="custom">Custom Position (X / Y)</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[#C4B5FD]">Backdrop Style</label>
            <select
              value={draft.backgroundStyle}
              onChange={(e) => setDraft({ ...draft, backgroundStyle: e.target.value as BannerBackgroundStyle })}
              className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white"
            >
              <option value="blur">Blurred Copy of Image</option>
              <option value="solid_purple">Solid Purple</option>
              <option value="solid_dark">Solid Dark</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[#C4B5FD]">Display Order</label>
            <input
              type="number"
              min={0}
              value={draft.sortOrder}
              onChange={(e) => setDraft({ ...draft, sortOrder: Number(e.target.value) })}
              className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-[#C4B5FD]">Duration (Seconds)</label>
            <input
              type="number"
              min={3}
              max={60}
              value={draft.durationSeconds}
              onChange={(e) => setDraft({ ...draft, durationSeconds: Number(e.target.value) })}
              className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-[#C4B5FD]">Start Date (optional)</label>
            <input
              type="date"
              value={draft.startsAt}
              onChange={(e) => setDraft({ ...draft, startsAt: e.target.value })}
              className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-[#C4B5FD]">End Date (optional)</label>
            <input
              type="date"
              value={draft.endsAt}
              onChange={(e) => setDraft({ ...draft, endsAt: e.target.value })}
              className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white"
            />
          </div>
          <div className="flex items-center pt-5 sm:col-span-2">
            <label className="flex items-center gap-2 text-[#DDD6FE]">
              <input
                type="checkbox"
                checked={draft.isActive}
                onChange={(e) => setDraft({ ...draft, isActive: e.target.checked })}
              />
              Banner enabled / published on homepage (subject to start/end dates)
            </label>
          </div>
        </div>

        {draft.displayMode === 'cover' && (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-amber-400/35 bg-amber-500/10 px-3 py-2 text-amber-100">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300" />
            <span>
              <strong>Fill Banner mode</strong> may crop logos, headlines, or edges on narrower or taller screens. Check both previews below!
            </span>
          </div>
        )}

        {draft.displayMode === 'custom' && (
          <div className="mt-3 grid grid-cols-1 gap-3 rounded-lg border border-[#A78BFA]/20 bg-[#0D061A] p-3 sm:grid-cols-2">
            <label className="block">
              <span className="text-[#C4B5FD]">Horizontal Position: {draft.positionX}%</span>
              <input
                type="range"
                min={0}
                max={100}
                value={draft.positionX}
                onChange={(e) => setDraft({ ...draft, positionX: Number(e.target.value) })}
                className="mt-1 w-full accent-[#7C3AED]"
              />
            </label>
            <label className="block">
              <span className="text-[#C4B5FD]">Vertical Position: {draft.positionY}%</span>
              <input
                type="range"
                min={0}
                max={100}
                value={draft.positionY}
                onChange={(e) => setDraft({ ...draft, positionY: Number(e.target.value) })}
                className="mt-1 w-full accent-[#7C3AED]"
              />
            </label>
          </div>
        )}

        {/* Live Desktop + Mobile Preview before publishing */}
        {draft.desktopImageUrl && (
          <div className="mt-4 rounded-xl border border-[#A78BFA]/20 bg-[#0D061A] p-3">
            <p className="mb-2 font-semibold text-[#E5C158]">Live Preview Before Publishing</p>
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1fr_240px]">
              <div>
                <p className="mb-1 text-[10px] uppercase tracking-wide text-[#94A3B8]">Desktop View</p>
                <div className={`relative h-44 w-full overflow-hidden rounded-lg border border-[#A78BFA]/25 ${previewBgClass}`}>
                  {draft.backgroundStyle === 'blur' && draft.displayMode !== 'cover' && (
                    <img src={draft.desktopImageUrl} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full scale-110 object-cover opacity-35 blur-xl" />
                  )}
                  <img
                    src={draft.desktopImageUrl}
                    alt={draft.title || 'Desktop preview'}
                    className={`relative z-10 h-full w-full ${previewImgFit}`}
                    style={previewImgPos}
                  />
                </div>
              </div>
              <div>
                <p className="mb-1 text-[10px] uppercase tracking-wide text-[#94A3B8]">Mobile View</p>
                <div className={`relative h-44 w-full overflow-hidden rounded-lg border border-[#A78BFA]/25 ${previewBgClass}`}>
                  {draft.backgroundStyle === 'blur' && draft.displayMode !== 'cover' && (
                    <img
                      src={draft.mobileImageUrl || draft.desktopImageUrl}
                      alt=""
                      aria-hidden="true"
                      className="absolute inset-0 h-full w-full scale-110 object-cover opacity-35 blur-xl"
                    />
                  )}
                  <img
                    src={draft.mobileImageUrl || draft.desktopImageUrl}
                    alt={draft.title || 'Mobile preview'}
                    className={`relative z-10 h-full w-full ${previewImgFit}`}
                    style={previewImgPos}
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="mt-4 flex justify-end">
          <button
            type="submit"
            disabled={savingBanner}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#D4AF37] px-5 py-2.5 text-xs font-bold text-[#0D061A] hover:bg-[#E5C158] disabled:opacity-60"
          >
            <Plus className="h-3.5 w-3.5" />
            {savingBanner ? 'Saving...' : editingId ? 'Update Banner' : 'Publish / Save Banner'}
          </button>
        </div>
      </form>

      {/* Banner List */}
      <div className="rounded-xl border border-[#A78BFA]/20 bg-[#160B2C] p-5 text-xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-white">Uploaded Banners ({banners.length})</h2>
          <div className="flex flex-wrap gap-1.5">
            {([
              ['all', `All (${banners.length})`],
              ['active', `Active (${counts.active})`],
              ['scheduled', `Scheduled (${counts.scheduled})`],
              ['expired', `Expired (${counts.expired})`],
              ['inactive', `Inactive (${counts.inactive})`],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setBannerFilter(key)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                  bannerFilter === key ? 'bg-[#7C3AED] text-white' : 'bg-[#0D061A] text-[#C4B5FD] hover:bg-[#281450]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {filteredBanners.length === 0 ? (
          <p className="py-6 text-center text-[#94A3B8]">No banners match this filter.</p>
        ) : (
          <div className="space-y-3">
            {filteredBanners.map((b) => {
              const lifecycle = getBannerLifecycle(b);
              const badgeCls =
                lifecycle === 'active'
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
                  : lifecycle === 'scheduled'
                  ? 'bg-sky-500/15 text-sky-300 border-sky-400/30'
                  : lifecycle === 'expired'
                  ? 'bg-amber-500/15 text-amber-300 border-amber-400/30'
                  : 'bg-slate-500/15 text-slate-300 border-slate-400/30';

              return (
                <div
                  key={b.id}
                  className="flex flex-col gap-3 rounded-xl border border-[#A78BFA]/15 bg-[#0D061A] p-3 sm:flex-row sm:items-center"
                >
                  <div className="relative h-20 w-full shrink-0 overflow-hidden rounded-lg bg-[#160B2C] sm:w-36">
                    <img src={b.desktopImageUrl} alt={b.title} className="h-full w-full object-contain" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-semibold text-white">{b.title}</span>
                      <span className={`rounded border px-2 py-0.5 text-[10px] font-semibold capitalize ${badgeCls}`}>
                        {lifecycle}
                      </span>
                      <span className="rounded bg-[#281450] px-2 py-0.5 text-[10px] text-[#DDD6FE]">
                        {TYPE_LABELS[b.type]}
                      </span>
                    </div>
                    <p className="truncate text-[11px] text-[#94A3B8]">
                      Order #{b.sortOrder} · {b.displayMode} · {b.durationSeconds}s · {b.clicks} click{b.clicks === 1 ? '' : 's'}
                      {b.destinationUrl ? ` · → ${b.destinationUrl}` : ''}
                    </p>
                    {(b.startsAt || b.endsAt) && (
                      <p className="text-[11px] text-[#C4B5FD]">
                        Schedule: {b.startsAt ? toDateInput(b.startsAt) : 'Now'} → {b.endsAt ? toDateInput(b.endsAt) : 'No end date'}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleMoveOrder(b, -1)}
                      title="Move up"
                      className="rounded-lg bg-[#160B2C] p-2 text-[#DDD6FE] hover:bg-[#281450]"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMoveOrder(b, 1)}
                      title="Move down"
                      className="rounded-lg bg-[#160B2C] p-2 text-[#DDD6FE] hover:bg-[#281450]"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleEditBanner(b)}
                      title="Edit / Replace"
                      className="rounded-lg bg-[#160B2C] p-2 text-[#E5C158] hover:bg-[#281450]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleBannerActive(b)}
                      title={b.isActive ? 'Deactivate' : 'Activate'}
                      className="rounded-lg bg-[#160B2C] p-2 text-[#C4B5FD] hover:bg-[#281450]"
                    >
                      {b.isActive ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteBanner(b)}
                      title="Delete banner"
                      className="rounded-lg bg-red-500/15 p-2 text-red-300 hover:bg-red-500/30"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Paid Customer Advertising Bookings */}
      <div className="rounded-xl border border-[#E5C158]/25 bg-[#160B2C] p-5 text-xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold text-white">Paid Customer Advertising Requests ({adBookings.length})</h2>
            <p className="text-[11px] text-[#C4B5FD]">
              Enquiries are never auto-published. Confirm payment receipt manually first, then approve to publish live.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(['all', 'pending', 'approved', 'rejected', 'expired'] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setBookingFilter(status)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-medium capitalize ${
                  bookingFilter === status ? 'bg-[#D4AF37] font-bold text-[#0D061A]' : 'bg-[#0D061A] text-[#C4B5FD] hover:bg-[#281450]'
                }`}
              >
                {status}
              </button>
            ))}
          </div>
        </div>

        {filteredBookings.length === 0 ? (
          <p className="py-6 text-center text-[#94A3B8]">No customer advertising requests in this view yet.</p>
        ) : (
          <div className="space-y-3">
            {filteredBookings.map((booking) => {
              const noteDraft = bookingNotes[booking.id] || {
                paymentRef: booking.paymentRef || '',
                adminNote: booking.adminNote || '',
              };
              return (
                <div key={booking.id} className="space-y-3 rounded-xl border border-[#A78BFA]/20 bg-[#0D061A] p-4">
                  <div className="flex flex-col gap-3 md:flex-row">
                    {booking.imageUrl ? (
                      <div className="h-28 w-full shrink-0 overflow-hidden rounded-lg border border-[#A78BFA]/20 bg-[#160B2C] md:w-44">
                        <img src={booking.imageUrl} alt={booking.businessName} className="h-full w-full object-contain" />
                      </div>
                    ) : (
                      <div className="flex h-28 w-full shrink-0 items-center justify-center rounded-lg border border-dashed border-[#A78BFA]/25 bg-[#160B2C] text-[11px] text-[#94A3B8] md:w-44">
                        No image attached
                      </div>
                    )}

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-sm font-bold text-white">{booking.businessName}</h3>
                        <span className="rounded bg-[#281450] px-2 py-0.5 text-[10px] font-semibold uppercase text-[#E5C158]">
                          {booking.status}
                        </span>
                        <span
                          className={`rounded px-2 py-0.5 text-[10px] font-semibold uppercase ${
                            booking.paymentStatus === 'confirmed'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-red-500/20 text-red-200'
                          }`}
                        >
                          Payment: {booking.paymentStatus}
                        </span>
                      </div>
                      <p className="text-[#DDD6FE]">
                        {booking.advertiserName} · {booking.phone}
                        {booking.email ? ` · ${booking.email}` : ''}
                      </p>
                      <p className="text-[#C4B5FD]">
                        Starts {booking.startDate} · {booking.durationWeeks} week{booking.durationWeeks > 1 ? 's' : ''} ·{' '}
                        <strong className="text-[#E5C158]">{formatUgx(booking.totalPriceUgx)}</strong>
                        {booking.destinationUrl ? ` · Link: ${booking.destinationUrl}` : ''}
                      </p>
                      <p className="text-[11px] text-[#94A3B8]">{booking.description}</p>
                      <p className="text-[10px] text-[#64748B]">Submitted {formatKampalaDateTime(booking.createdAt)}</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      value={noteDraft.paymentRef}
                      onChange={(e) => setBookingNotes({ ...bookingNotes, [booking.id]: { ...noteDraft, paymentRef: e.target.value } })}
                      placeholder="Payment reference (e.g. MoMo TXN ID)"
                      className="rounded-lg border border-[#A78BFA]/20 bg-[#160B2C] px-3 py-1.5 text-white"
                    />
                    <input
                      value={noteDraft.adminNote}
                      onChange={(e) => setBookingNotes({ ...bookingNotes, [booking.id]: { ...noteDraft, adminNote: e.target.value } })}
                      placeholder="Internal admin note"
                      className="rounded-lg border border-[#A78BFA]/20 bg-[#160B2C] px-3 py-1.5 text-white"
                    />
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {booking.paymentStatus !== 'confirmed' && (
                      <button
                        type="button"
                        onClick={() => handleBookingAction(booking, { paymentStatus: 'confirmed' }, `Payment confirmed for ${booking.businessName}.`)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-500"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Confirm Payment
                      </button>
                    )}
                    {booking.status !== 'approved' && (
                      <button
                        type="button"
                        onClick={() => handleBookingAction(booking, { status: 'approved' }, `Approved & published ${booking.businessName}.`)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#7C3AED] px-3 py-1.5 font-semibold text-white hover:bg-[#6D28D9]"
                      >
                        <Megaphone className="h-3.5 w-3.5" />
                        Approve &amp; Publish
                      </button>
                    )}
                    {booking.status === 'approved' && (
                      <button
                        type="button"
                        onClick={() => handleBookingAction(booking, { renewExtraWeeks: 1 }, `Renewed ${booking.businessName} for +1 week.`)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E5C158]/40 bg-[#281450] px-3 py-1.5 font-semibold text-[#E5C158] hover:bg-[#3B0764]"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Renew +1 Week
                      </button>
                    )}
                    {booking.status !== 'rejected' && (
                      <button
                        type="button"
                        onClick={() => handleBookingAction(booking, { status: 'rejected' }, `Rejected ${booking.businessName}.`)}
                        className="inline-flex items-center gap-1 rounded-lg bg-red-500/20 px-3 py-1.5 font-semibold text-red-200 hover:bg-red-500/35"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Reject
                      </button>
                    )}
                    {booking.status !== 'expired' && (
                      <button
                        type="button"
                        onClick={() => handleBookingAction(booking, { status: 'expired' }, `Marked ${booking.businessName} expired.`)}
                        className="rounded-lg border border-[#A78BFA]/25 bg-[#160B2C] px-3 py-1.5 text-[#C4B5FD] hover:bg-[#281450]"
                      >
                        Mark Expired
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
