import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CreditCard,
  Download,
  Film,
  KeyRound,
  LayoutDashboard,
  ListVideo,
  Megaphone,
  MessageSquare,
  Pencil,
  Scale,
  Settings,
  Shield,
  ShieldCheck,
  Trash2,
  UploadCloud,
  Users,
  X,
} from 'lucide-react';
import type {
  AdBookingRequest,
  AuditLogItem,
  BannerCarouselSettings,
  BusinessService,
  Category,
  CommentItem,
  Episode,
  LegalPolicy,
  Movie,
  MovieRequest,
  PaymentGatewayConfig,
  PaymentRecord,
  PromotionalBanner,
  SubscriptionPlan,
  UploadJob,
  UserProfile,
  VaultSecretStatus,
  VideoRendition,
  WebsiteSettings,
} from '../types';
import { formatBytes, formatKampalaDateTime, formatUgx } from '../utils/kampala';
import { ChunkUploader } from './ChunkUploader';
import { BannerAdminSection } from './BannerAdminSection';

interface AdminOverviewData {
  admin?: { id: string; name: string; email: string; role: string; totpEnabled: boolean };
  metrics: {
    totalCustomers: number;
    activeSubscribers: number;
    expiredSubscribers: number;
    totalMovies: number;
    totalSeries: number;
    totalEpisodes: number;
    totalRevenueUgx: number;
    pendingRequests: number;
  };
  movies: Movie[];
  categories: Category[];
  customers: UserProfile[];
  plans: SubscriptionPlan[];
  payments: PaymentRecord[];
  gateways: PaymentGatewayConfig[];
  requests: MovieRequest[];
  comments: CommentItem[];
  uploads: UploadJob[];
  settings: WebsiteSettings;
  vaultStatus: VaultSecretStatus[];
  policies: LegalPolicy[];
  services: BusinessService[];
  banners: PromotionalBanner[];
  bannerSettings: BannerCarouselSettings;
  adBookings: AdBookingRequest[];
  auditLogs: AuditLogItem[];
}

type AdminTab = 'overview' | 'movies' | 'banners' | 'uploads' | 'payments' | 'customers' | 'requests' | 'legal' | 'secrets' | 'settings';

export function AdminDashboard({ onExitToSite }: { onExitToSite: () => void }) {
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminInfo, setAdminInfo] = useState<{ name: string; email: string; role: string; totpEnabled?: boolean } | null>(null);
  const [needsSetup, setNeedsSetup] = useState<boolean>(false);
  const [statusLoading, setStatusLoading] = useState(true);

  // Auth form fields
  const [authName, setAuthName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authTotpCode, setAuthTotpCode] = useState('');
  const [totpRequired, setTotpRequired] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // TOTP 2FA setup state
  const [totpSetup, setTotpSetup] = useState<{ secret: string; otpAuthUri: string } | null>(null);
  const [totpVerifyCode, setTotpVerifyCode] = useState('');
  const [totpDisableCode, setTotpDisableCode] = useState('');

  const [tab, setTab] = useState<AdminTab>('overview');
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // New movie form
  const [movTitle, setMovTitle] = useState('');
  const [movDesc, setMovDesc] = useState('');
  const [movType, setMovType] = useState<'movie' | 'series'>('movie');
  const [movYear, setMovYear] = useState(2026);
  const [movFormat, setMovFormat] = useState('HLS');
  const [movUrl, setMovUrl] = useState('');
  const [movTrailer, setMovTrailer] = useState('');
  const [newCatName, setNewCatName] = useState('');

  // Edit Movie modal state
  const [editingMovie, setEditingMovie] = useState<Movie | null>(null);
  const [editDraft, setEditDraft] = useState<{
    title: string;
    description: string;
    contentType: 'movie' | 'series';
    releaseYear: number;
    country: string;
    language: string;
    director: string;
    actorsText: string;
    durationMinutes: number;
    videoQuality: string;
    sourceFormat: string;
    videoUrl: string;
    trailerUrl: string;
    posterUrl: string;
    bannerUrl: string;
    categories: string[];
    isFeatured: boolean;
    isTrending: boolean;
    isPublished: boolean;
  } | null>(null);

  // Episodes Manager modal state
  const [episodesMovie, setEpisodesMovie] = useState<Movie | null>(null);
  const [epEditingId, setEpEditingId] = useState<string | null>(null);
  const [epDraft, setEpDraft] = useState<{
    seasonNumber: number;
    episodeNumber: number;
    title: string;
    description: string;
    durationMinutes: number;
    format: VideoRendition['format'];
    videoUrl: string;
  }>({
    seasonNumber: 1,
    episodeNumber: 1,
    title: '',
    description: '',
    durationMinutes: 45,
    format: 'HLS',
    videoUrl: '',
  });

  // Gateway key editor state
  const [gwKeyDrafts, setGwKeyDrafts] = useState<
    Record<
      string,
      {
        apiKey: string;
        secretKey: string;
        webhookSecret: string;
        baseUrl: string;
        collectionPath: string;
        statusPath: string;
        merchantId: string;
      }
    >
  >({});

  // Vault secrets draft (never pre-populated with real values, sent directly to server)
  const [vaultDraft, setVaultDraft] = useState<Record<string, string>>({});

  // Settings draft
  const [settingsDraft, setSettingsDraft] = useState<WebsiteSettings | null>(null);

  // Legal & Policies editor state
  const [selectedPolicyId, setSelectedPolicyId] = useState<string | null>(null);
  const [policyDraft, setPolicyDraft] = useState<{
    title: string;
    summary: string;
    effectiveDate: string;
    content: string;
    isPublished: boolean;
  } | null>(null);

  // Business services editor state
  const [serviceDrafts, setServiceDrafts] = useState<
    Record<string, { tagline: string; description: string; pricingNote: string; turnaround: string; isEnabled: boolean }>
  >({});

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  useEffect(() => {
    fetch('/api/admin/status')
      .then((r) => r.json())
      .then((s) => {
        setNeedsSetup(Boolean(s.needsSetup));
      })
      .finally(() => setStatusLoading(false));
  }, []);

  const fetchOverview = async (token: string) => {
    const res = await fetch('/api/admin/overview', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return;
    const json = (await res.json()) as AdminOverviewData;
    setData(json);
    setSettingsDraft(json.settings);
    if (json.policies && json.policies.length > 0 && !selectedPolicyId) {
      const first = json.policies[0];
      setSelectedPolicyId(first.id);
      setPolicyDraft({
        title: first.title,
        summary: first.summary,
        effectiveDate: first.effectiveDate,
        content: first.content,
        isPublished: first.isPublished,
      });
    }
    if (json.admin) {
      setAdminInfo({
        name: json.admin.name,
        email: json.admin.email,
        role: json.admin.role,
        totpEnabled: Boolean(json.admin.totpEnabled),
      });
    }
    if (episodesMovie) {
      const updated = json.movies.find((m) => m.id === episodesMovie.id);
      if (updated) setEpisodesMovie(updated);
    }
  };

  useEffect(() => {
    if (adminToken) fetchOverview(adminToken);
  }, [adminToken]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const endpoint = needsSetup ? '/api/admin/setup' : '/api/admin/login';
    const body = needsSetup
      ? { name: authName, email: authEmail, password: authPassword }
      : { email: authEmail, password: authPassword, totpCode: authTotpCode || undefined };
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await res.json();
    if (!res.ok) {
      if (json.totpRequired) setTotpRequired(true);
      setAuthError(json.error || 'Access denied.');
      return;
    }
    if (json.totpRequired) {
      setTotpRequired(true);
      return;
    }
    setAdminToken(json.token);
    setAdminInfo(json.admin);
    setNeedsSetup(false);
    setTotpRequired(false);
    setAuthTotpCode('');
  };

  if (statusLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0D061A] text-sm text-[#C4B5FD]">
        Checking administrator access...
      </div>
    );
  }

  if (!adminToken || !adminInfo) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0D061A] p-4">
        <div className="w-full max-w-md rounded-2xl border border-[#A78BFA]/30 bg-[#160B2C] p-6 shadow-2xl">
          <div className="mb-4 flex items-center gap-2 text-[#E5C158]">
            <Shield className="h-5 w-5" />
            <span className="text-xs font-semibold">Protected Route · /admin</span>
          </div>
          <h1 className="font-display text-2xl font-bold text-white">
            {needsSetup ? 'Claim First Admin Account' : 'Administrator Sign In'}
          </h1>
          <p className="mt-1 text-xs leading-relaxed text-[#CBD5E1]">
            {needsSetup
              ? 'First-run setup is unlocked because no admin account exists yet. Create your own login password (8+ chars) — no R2, IntesaPay, GoSentePay, or email secret keys are needed right now. You can leave them blank and fill them in later inside Settings.'
              : 'Enter your administrator credentials to manage VJ Emma True Light Production.'}
          </p>

          <form onSubmit={handleAuthSubmit} className="mt-5 space-y-3">
            {needsSetup && (
              <input
                required
                value={authName}
                onChange={(e) => setAuthName(e.target.value)}
                placeholder="Administrator Name"
                className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2.5 text-sm text-white"
              />
            )}
            <input
              required
              type="email"
              value={authEmail}
              onChange={(e) => setAuthEmail(e.target.value)}
              placeholder="admin@vjemma.site"
              className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2.5 text-sm text-white"
            />
            <input
              required
              type="password"
              value={authPassword}
              onChange={(e) => setAuthPassword(e.target.value)}
              placeholder={needsSetup ? 'Create strong password (8+ chars)' : 'Password'}
              className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2.5 text-sm text-white"
            />
            {!needsSetup && totpRequired && (
              <div className="space-y-1.5 rounded-lg border border-[#E5C158]/40 bg-[#0D061A] p-3">
                <label className="block text-xs font-medium text-[#E5C158]">
                  Two-Factor Authenticator Code (6 digits)
                </label>
                <input
                  required
                  inputMode="numeric"
                  maxLength={6}
                  autoComplete="one-time-code"
                  value={authTotpCode}
                  onChange={(e) => setAuthTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="w-full rounded-lg border border-[#A78BFA]/30 bg-[#160B2C] px-3 py-2 text-center font-mono text-lg tracking-[0.4em] text-white"
                />
              </div>
            )}
            {authError && <p className="rounded-lg bg-red-500/15 px-3 py-2 text-xs text-red-200">{authError}</p>}
            <button
              type="submit"
              className="w-full rounded-lg bg-[#7C3AED] py-2.5 text-sm font-semibold text-white hover:bg-[#6D28D9]"
            >
              {needsSetup ? 'Create Super Admin & Enter' : totpRequired ? 'Verify 2FA & Sign In' : 'Sign In to Admin'}
            </button>
          </form>

          <button
            onClick={onExitToSite}
            className="mt-4 inline-flex items-center gap-1.5 text-xs text-[#C4B5FD] hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Return to public website
          </button>
        </div>
      </div>
    );
  }

  const navItems: { key: AdminTab; label: string; icon: typeof LayoutDashboard }[] = [
    { key: 'overview', label: 'Overview', icon: LayoutDashboard },
    { key: 'movies', label: 'Movies & Series', icon: Film },
    { key: 'banners', label: 'Banners & Ads', icon: Megaphone },
    { key: 'uploads', label: '5 MiB Uploads', icon: UploadCloud },
    { key: 'payments', label: 'Payments & Plans', icon: CreditCard },
    { key: 'customers', label: 'Customers', icon: Users },
    { key: 'requests', label: 'Requests & Comments', icon: MessageSquare },
    { key: 'legal', label: 'Legal & Policies', icon: Scale },
    { key: 'secrets', label: 'R2 & Secrets Vault', icon: KeyRound },
    { key: 'settings', label: 'Settings & Fields', icon: Settings },
  ];

  const handleAddMovie = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/admin/movies', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        title: movTitle,
        description: movDesc,
        contentType: movType,
        releaseYear: Number(movYear),
        sourceFormat: movFormat,
        videoUrl: movUrl || undefined,
        trailerUrl: movTrailer || undefined,
      }),
    });
    if (res.ok) {
      setMovTitle('');
      setMovDesc('');
      setMovUrl('');
      setMovTrailer('');
      showToast('Movie added to catalog.');
      fetchOverview(adminToken);
    }
  };

  const handleDeleteMovie = async (id: string, title: string) => {
    if (!confirm(`Remove "${title}" from the catalog? Existing Cloudflare R2 files will NOT be deleted.`)) return;
    await fetch(`/api/admin/movies/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    showToast('Catalog entry removed (R2 untouched).');
    fetchOverview(adminToken);
  };

  const handleUpdatePlan = async (plan: SubscriptionPlan, priceUgx: number) => {
    await fetch(`/api/admin/plans/${plan.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ priceUgx }),
    });
    showToast(`Updated ${plan.name} price.`);
    fetchOverview(adminToken);
  };

  const openEditMovie = (m: Movie) => {
    setEditingMovie(m);
    setEditDraft({
      title: m.title,
      description: m.description,
      contentType: m.contentType,
      releaseYear: m.releaseYear,
      country: m.country,
      language: m.language,
      director: m.director,
      actorsText: m.actors.join(', '),
      durationMinutes: m.durationMinutes,
      videoQuality: m.videoQuality,
      sourceFormat: m.sourceFormat,
      videoUrl: m.renditions[0]?.url || '',
      trailerUrl: m.trailerUrl || '',
      posterUrl: m.posterUrl || '',
      bannerUrl: m.bannerUrl || '',
      categories: [...m.categories],
      isFeatured: m.isFeatured,
      isTrending: m.isTrending,
      isPublished: m.isPublished,
    });
  };

  const handleSaveEditMovie = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMovie || !editDraft) return;
    const res = await fetch(`/api/admin/movies/${editingMovie.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        title: editDraft.title,
        description: editDraft.description,
        contentType: editDraft.contentType,
        releaseYear: Number(editDraft.releaseYear),
        country: editDraft.country,
        language: editDraft.language,
        director: editDraft.director,
        actors: editDraft.actorsText.split(',').map((a) => a.trim()).filter(Boolean),
        durationMinutes: Number(editDraft.durationMinutes),
        videoQuality: editDraft.videoQuality,
        sourceFormat: editDraft.sourceFormat,
        videoUrl: editDraft.videoUrl,
        trailerUrl: editDraft.trailerUrl,
        posterUrl: editDraft.posterUrl,
        bannerUrl: editDraft.bannerUrl,
        categories: editDraft.categories,
        isFeatured: editDraft.isFeatured,
        isTrending: editDraft.isTrending,
        isPublished: editDraft.isPublished,
      }),
    });
    if (res.ok) {
      showToast(`Saved changes to "${editDraft.title}".`);
      setEditingMovie(null);
      setEditDraft(null);
      fetchOverview(adminToken);
    } else {
      const err = await res.json();
      showToast(err.error || 'Could not update movie.');
    }
  };

  const handleSaveEpisode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!episodesMovie) return;
    const url = epEditingId
      ? `/api/admin/movies/${episodesMovie.id}/episodes/${epEditingId}`
      : `/api/admin/movies/${episodesMovie.id}/episodes`;
    const res = await fetch(url, {
      method: epEditingId ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        seasonNumber: Number(epDraft.seasonNumber),
        episodeNumber: Number(epDraft.episodeNumber),
        title: epDraft.title,
        description: epDraft.description,
        durationMinutes: Number(epDraft.durationMinutes),
        format: epDraft.format,
        videoUrl: epDraft.videoUrl,
      }),
    });
    if (res.ok) {
      const json = await res.json();
      setEpisodesMovie(json.movie);
      setEpEditingId(null);
      setEpDraft({
        seasonNumber: epDraft.seasonNumber,
        episodeNumber: epDraft.episodeNumber + 1,
        title: '',
        description: '',
        durationMinutes: 45,
        format: epDraft.format,
        videoUrl: '',
      });
      showToast(epEditingId ? 'Episode updated.' : 'Episode added.');
      fetchOverview(adminToken);
    } else {
      const err = await res.json();
      showToast(err.error || 'Could not save episode.');
    }
  };

  const handleDeleteEpisode = async (ep: Episode) => {
    if (!episodesMovie) return;
    if (!confirm(`Remove S${ep.seasonNumber}E${ep.episodeNumber} "${ep.title}" from the catalog? Existing R2 files stay untouched.`)) return;
    const res = await fetch(`/api/admin/movies/${episodesMovie.id}/episodes/${ep.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    if (res.ok) {
      const json = await res.json();
      setEpisodesMovie(json.movie);
      showToast('Episode removed (R2 untouched).');
      fetchOverview(adminToken);
    }
  };

  const handleSaveGateway = async (gw: PaymentGatewayConfig) => {
    const draft = gwKeyDrafts[gw.providerKey];
    await fetch(`/api/admin/gateways/${gw.providerKey}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        mode: gw.mode,
        isEnabled: gw.isEnabled,
        baseUrl: draft?.baseUrl ?? gw.baseUrl,
        collectionPath: draft?.collectionPath ?? gw.collectionPath ?? '',
        statusPath: draft?.statusPath ?? gw.statusPath ?? '',
        merchantId: draft?.merchantId ?? gw.merchantId,
        apiKey: draft?.apiKey || undefined,
        secretKey: draft?.secretKey || undefined,
        webhookSecret: draft?.webhookSecret || undefined,
      }),
    });
    setGwKeyDrafts((prev) => ({
      ...prev,
      [gw.providerKey]: {
        apiKey: '',
        secretKey: '',
        webhookSecret: '',
        baseUrl: draft?.baseUrl ?? gw.baseUrl,
        collectionPath: draft?.collectionPath ?? gw.collectionPath ?? '',
        statusPath: draft?.statusPath ?? gw.statusPath ?? '',
        merchantId: draft?.merchantId ?? gw.merchantId,
      },
    }));
    showToast(`${gw.displayName} settings encrypted & saved on server.`);
    fetchOverview(adminToken);
  };

  const handleDisconnectGateway = async (gw: PaymentGatewayConfig) => {
    if (!confirm(`Clear saved credentials and disable ${gw.displayName}?`)) return;
    await fetch(`/api/admin/gateways/${gw.providerKey}/disconnect`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    showToast(`${gw.displayName} disconnected and keys cleared.`);
    fetchOverview(adminToken);
  };

  const handleTestGateway = async (providerKey: string) => {
    const res = await fetch(`/api/admin/gateways/${providerKey}/test`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const json = await res.json();
    showToast(json.message || 'Connection test executed.');
    fetchOverview(adminToken);
  };

  const handleSaveSettings = async () => {
    if (!settingsDraft) return;
    await fetch('/api/admin/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify(settingsDraft),
    });
    showToast('Website & social platform settings saved.');
    fetchOverview(adminToken);
  };

  const handleExportBackup = async () => {
    const res = await fetch('/api/admin/backup', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vjemma-backup-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Database backup downloaded.');
  };

  return (
    <div className="min-h-screen bg-[#0D061A] text-white md:flex">
      {/* Sidebar */}
      <aside className="w-full border-b border-[#A78BFA]/15 bg-[#120824] p-4 md:w-64 md:shrink-0 md:border-b-0 md:border-r">
        <div className="mb-5 flex items-center gap-2.5">
          <img
            src="/assets/aistudio/VJ_EMMA_c90328c3.png"
            alt="VJ Emma True Light Production"
            className="h-9 w-9 shrink-0 object-contain"
          />
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-[#E5C158]">Admin Console</p>
            <p className="font-display text-base font-bold text-white truncate">VJ Emma Studio</p>
            <p className="text-[11px] text-[#94A3B8] truncate">{adminInfo.email}</p>
          </div>
        </div>

        <nav className="flex flex-wrap gap-1 md:flex-col">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                onClick={() => setTab(item.key)}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  active ? 'bg-[#7C3AED] text-white' : 'text-[#C4B5FD] hover:bg-[#211142] hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="mt-6 flex flex-col gap-2 border-t border-[#A78BFA]/15 pt-4">
          <button
            onClick={handleExportBackup}
            className="flex items-center gap-2 rounded-lg border border-[#A78BFA]/25 px-3 py-2 text-xs text-[#DDD6FE] hover:bg-[#211142]"
          >
            <Download className="h-3.5 w-3.5 text-[#E5C158]" />
            Export JSON Backup
          </button>
          <button
            onClick={onExitToSite}
            className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs text-[#C4B5FD] hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Customer Site
          </button>
        </div>
      </aside>

      {/* Main workspace */}
      <main className="flex-1 p-5 sm:p-8">
        {toast && (
          <div className="mb-4 rounded-xl border border-[#E5C158]/40 bg-[#281450] px-4 py-2.5 text-xs font-medium text-[#F3D98B]">
            {toast}
          </div>
        )}

        {!data ? (
          <p className="text-sm text-[#C4B5FD]">Loading dashboard...</p>
        ) : tab === 'overview' ? (
          <div className="space-y-6">
            <h1 className="font-display text-2xl font-bold">Dashboard Overview</h1>
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              {[
                { label: 'Total Customers', value: data.metrics.totalCustomers },
                { label: 'Active Subscribers', value: data.metrics.activeSubscribers },
                { label: 'Movies / Series', value: `${data.metrics.totalMovies} / ${data.metrics.totalSeries}` },
                { label: 'Total Revenue', value: formatUgx(data.metrics.totalRevenueUgx) },
                { label: 'Total Episodes', value: data.metrics.totalEpisodes },
                { label: 'Expired Subs', value: data.metrics.expiredSubscribers },
                { label: 'Pending Requests', value: data.metrics.pendingRequests },
                { label: 'Upload Jobs', value: data.uploads.length },
              ].map((kpi) => (
                <div key={kpi.label} className="rounded-xl border border-[#A78BFA]/20 bg-[#160B2C] p-4">
                  <p className="text-xs text-[#C4B5FD]">{kpi.label}</p>
                  <p className="mt-1 font-mono text-xl font-bold tabular-nums text-white">{kpi.value}</p>
                </div>
              ))}
            </div>

            <div className="rounded-xl border border-[#A78BFA]/20 bg-[#160B2C] p-5">
              <h2 className="mb-3 font-display text-base font-bold">Recent Audit Logs</h2>
              <div className="space-y-2 text-xs">
                {data.auditLogs.slice(0, 8).map((log) => (
                  <div key={log.id} className="flex flex-wrap justify-between gap-2 border-b border-[#A78BFA]/10 pb-2">
                    <span className="text-white"><strong>{log.action}</strong> — {log.details}</span>
                    <span className="font-mono text-[#94A3B8]">{formatKampalaDateTime(log.createdAt)}</span>
                  </div>
                ))}
                {data.auditLogs.length === 0 && <p className="text-[#94A3B8]">No audit entries yet.</p>}
              </div>
            </div>
          </div>
        ) : tab === 'movies' ? (
          <div className="space-y-6">
            <h1 className="font-display text-2xl font-bold">Movies, Series &amp; Categories</h1>
            <form onSubmit={handleAddMovie} className="grid grid-cols-1 gap-3 rounded-xl border border-[#A78BFA]/20 bg-[#160B2C] p-5 sm:grid-cols-3">
              <input required value={movTitle} onChange={(e) => setMovTitle(e.target.value)} placeholder="Movie Title" className="rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-xs text-white" />
              <select value={movType} onChange={(e) => setMovType(e.target.value as 'movie' | 'series')} className="rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-xs text-white">
                <option value="movie">Movie</option>
                <option value="series">TV Series</option>
              </select>
              <select value={movFormat} onChange={(e) => setMovFormat(e.target.value)} className="rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-xs text-white">
                <option value="HLS">HLS (.m3u8)</option>
                <option value="MP4">MP4</option>
                <option value="MKV">MKV</option>
                <option value="WEBM">WebM</option>
                <option value="DASH">DASH (.mpd)</option>
                <option value="FLV">FLV</option>
                <option value="TS">MPEG-TS</option>
                <option value="MOV">MOV</option>
                <option value="AVI">AVI (transcode note)</option>
              </select>
              <input value={movUrl} onChange={(e) => setMovUrl(e.target.value)} placeholder="Video URL (.m3u8, .mp4, .mkv, YouTube...)" className="rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-xs text-white sm:col-span-2" />
              <input type="number" value={movYear} onChange={(e) => setMovYear(Number(e.target.value))} placeholder="Year" className="rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-xs text-white" />
              <input value={movTrailer} onChange={(e) => setMovTrailer(e.target.value)} placeholder="YouTube Trailer URL (optional)" className="rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-xs text-white sm:col-span-3" />
              <textarea required value={movDesc} onChange={(e) => setMovDesc(e.target.value)} placeholder="Description / Synopsis" rows={2} className="rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-xs text-white sm:col-span-3" />
              <button type="submit" className="rounded-lg bg-[#7C3AED] px-4 py-2 text-xs font-semibold text-white hover:bg-[#6D28D9]">Add to Catalog</button>
            </form>

            <div className="rounded-xl border border-[#A78BFA]/20 bg-[#160B2C] p-5">
              <h2 className="mb-3 font-display text-base font-bold">Manage Categories</h2>
              <div className="mb-3 flex gap-2">
                <input value={newCatName} onChange={(e) => setNewCatName(e.target.value)} placeholder="New category name" className="rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-1.5 text-xs text-white" />
                <button
                  onClick={async () => {
                    if (!newCatName.trim()) return;
                    await fetch('/api/admin/categories', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
                      body: JSON.stringify({ name: newCatName }),
                    });
                    setNewCatName('');
                    fetchOverview(adminToken);
                  }}
                  className="rounded-lg bg-[#7C3AED] px-3 py-1.5 text-xs font-semibold text-white"
                >
                  Add
                </button>
              </div>
              <div className="flex flex-wrap gap-2 text-xs">
                {data.categories.map((cat) => (
                  <span key={cat.id} className="inline-flex items-center gap-1.5 rounded-lg bg-[#0D061A] px-2.5 py-1 text-[#DDD6FE]">
                    {cat.name}
                    <button
                      onClick={async () => {
                        await fetch(`/api/admin/categories/${cat.id}`, {
                          method: 'DELETE',
                          headers: { Authorization: `Bearer ${adminToken}` },
                        });
                        fetchOverview(adminToken);
                      }}
                      className="text-red-300 hover:text-red-200"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-[#A78BFA]/20 bg-[#160B2C] p-4">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#A78BFA]/20 text-[#C4B5FD]">
                  <tr>
                    <th className="py-2 pr-3">Title</th>
                    <th className="py-2 pr-3">Format</th>
                    <th className="py-2 pr-3">Quality</th>
                    <th className="py-2 pr-3">Views</th>
                    <th className="py-2 pr-3">Source</th>
                    <th className="py-2">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#A78BFA]/10">
                  {data.movies.map((m) => (
                    <tr key={m.id}>
                      <td className="py-2.5 pr-3">
                        <p className="font-medium text-white">{m.title}</p>
                        <p className="text-[11px] text-[#94A3B8]">
                          {m.contentType === 'series' ? `Series (${m.episodes?.length || 0} eps)` : 'Movie'} · {m.isPublished ? 'Published' : 'Draft'}
                        </p>
                      </td>
                      <td className="py-2.5 pr-3 text-[#C4B5FD]">{m.sourceFormat}</td>
                      <td className="py-2.5 pr-3 text-[#E5C158]">{m.videoQuality}</td>
                      <td className="py-2.5 pr-3 tabular-nums text-[#DDD6FE]">{m.viewsCount.toLocaleString()}</td>
                      <td className="py-2.5 pr-3 text-[#94A3B8]">{m.isLegacyR2 ? 'Existing R2 (Read-only)' : 'Catalog'}</td>
                      <td className="py-2.5">
                        <div className="flex items-center gap-2.5">
                          <button
                            onClick={() => openEditMovie(m)}
                            title="Edit movie details"
                            className="inline-flex items-center gap-1 rounded border border-[#A78BFA]/25 px-2 py-1 text-[11px] text-[#DDD6FE] hover:bg-[#281450]"
                          >
                            <Pencil className="h-3 w-3" />
                            Edit
                          </button>
                          <button
                            onClick={() => {
                              setEpisodesMovie(m);
                              setEpEditingId(null);
                              setEpDraft({
                                seasonNumber: 1,
                                episodeNumber: (m.episodes?.length || 0) + 1,
                                title: '',
                                description: '',
                                durationMinutes: 45,
                                format: 'HLS',
                                videoUrl: '',
                              });
                            }}
                            title="Manage seasons & episodes"
                            className="inline-flex items-center gap-1 rounded border border-[#E5C158]/30 px-2 py-1 text-[11px] text-[#E5C158] hover:bg-[#281450]"
                          >
                            <ListVideo className="h-3 w-3" />
                            Episodes
                          </button>
                          <button onClick={() => handleDeleteMovie(m.id, m.title)} className="text-red-300 hover:text-red-200" title="Remove catalog entry">
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : tab === 'uploads' ? (
          <div className="space-y-6">
            <h1 className="font-display text-2xl font-bold">Cloudflare R2 Chunked Uploads</h1>
            <ChunkUploader adminToken={adminToken} onComplete={() => fetchOverview(adminToken)} />
            <div className="rounded-xl border border-[#A78BFA]/20 bg-[#160B2C] p-5">
              <h2 className="mb-3 font-display text-base font-bold">Upload Job History</h2>
              {data.uploads.length === 0 ? (
                <p className="text-xs text-[#94A3B8]">No uploads started yet. Pick a video file above to test 5 MiB resumable chunking.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {data.uploads.map((u) => (
                    <div key={u.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#0D061A] px-3 py-2.5">
                      <div>
                        <p className="font-semibold text-white">{u.filename}</p>
                        <p className="font-mono text-[11px] text-[#94A3B8]">{u.r2Key} · {formatBytes(u.fileSizeBytes)}</p>
                      </div>
                      <span className="font-mono text-[#E5C158]">
                        {u.completedParts}/{u.totalParts} parts · {u.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : tab === 'payments' ? (
          <div className="space-y-6">
            <h1 className="font-display text-2xl font-bold">Payment Gateways &amp; Subscription Plans</h1>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {data.gateways.map((gw) => {
                const draft = gwKeyDrafts[gw.providerKey] || {
                  apiKey: '',
                  secretKey: '',
                  webhookSecret: '',
                  baseUrl: gw.baseUrl,
                  collectionPath: gw.collectionPath || '',
                  statusPath: gw.statusPath || '',
                  merchantId: gw.merchantId || '',
                };
                return (
                  <div key={gw.id} className="space-y-3 rounded-xl border border-[#A78BFA]/25 bg-[#160B2C] p-5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-display text-lg font-bold text-white">{gw.displayName}</h3>
                        <p className="text-xs text-[#C4B5FD]">{gw.supportedMethods.join(' · ')}</p>
                      </div>
                      <div className="flex items-center gap-3 text-xs text-white">
                        <select
                          value={gw.mode}
                          onChange={(e) => handleSaveGateway({ ...gw, mode: e.target.value as 'sandbox' | 'live' })}
                          className="rounded border border-[#A78BFA]/30 bg-[#0D061A] px-2 py-1 text-[11px] text-[#E5C158]"
                        >
                          <option value="sandbox">Sandbox</option>
                          <option value="live">Live</option>
                        </select>
                        <label className="flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={gw.isEnabled}
                            onChange={(e) => handleSaveGateway({ ...gw, isEnabled: e.target.checked })}
                          />
                          Enabled
                        </label>
                      </div>
                    </div>
                    <p className="font-mono text-[11px] text-[#94A3B8]">
                      API Key: {gw.hasApiKey ? gw.maskedApiKey : 'Not set'} · Secret: {gw.hasSecretKey ? 'Saved (masked)' : 'Not set'} · Webhook: {gw.hasWebhookSecret ? 'Saved' : 'Not set'}
                    </p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        value={draft.baseUrl}
                        onChange={(e) => setGwKeyDrafts({ ...gwKeyDrafts, [gw.providerKey]: { ...draft, baseUrl: e.target.value } })}
                        placeholder="API Base URL"
                        className="rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-xs text-white"
                      />
                      <input
                        value={draft.merchantId}
                        onChange={(e) => setGwKeyDrafts({ ...gwKeyDrafts, [gw.providerKey]: { ...draft, merchantId: e.target.value } })}
                        placeholder="Merchant / Shop ID (if applicable)"
                        className="rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-xs text-white"
                      />
                    </div>
                    {gw.providerKey === 'intesapay' && (
                      <div className="space-y-1.5 rounded-lg border border-[#E5C158]/25 bg-[#0D061A]/70 p-3">
                        <p className="text-[11px] text-[#E5C158]">
                          Copy the exact Collection &amp; Status paths from your intesapay.io developer console (no endpoint paths are guessed).
                        </p>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <input
                            value={draft.collectionPath}
                            onChange={(e) => setGwKeyDrafts({ ...gwKeyDrafts, [gw.providerKey]: { ...draft, collectionPath: e.target.value } })}
                            placeholder="Collection Path (e.g. /collections/momo)"
                            className="rounded-lg border border-[#A78BFA]/25 bg-[#160B2C] px-3 py-1.5 text-xs text-white"
                          />
                          <input
                            value={draft.statusPath}
                            onChange={(e) => setGwKeyDrafts({ ...gwKeyDrafts, [gw.providerKey]: { ...draft, statusPath: e.target.value } })}
                            placeholder="Status Path (use {ref} placeholder)"
                            className="rounded-lg border border-[#A78BFA]/25 bg-[#160B2C] px-3 py-1.5 text-xs text-white"
                          />
                        </div>
                      </div>
                    )}
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={draft.apiKey}
                      onChange={(e) => setGwKeyDrafts({ ...gwKeyDrafts, [gw.providerKey]: { ...draft, apiKey: e.target.value } })}
                      placeholder="API Key (stored encrypted server-side)"
                      className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-xs text-white"
                    />
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={draft.secretKey}
                      onChange={(e) => setGwKeyDrafts({ ...gwKeyDrafts, [gw.providerKey]: { ...draft, secretKey: e.target.value } })}
                      placeholder="Secret Key (stored encrypted server-side)"
                      className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-xs text-white"
                    />
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={draft.webhookSecret}
                      onChange={(e) => setGwKeyDrafts({ ...gwKeyDrafts, [gw.providerKey]: { ...draft, webhookSecret: e.target.value } })}
                      placeholder="Webhook Signing Secret (optional)"
                      className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-xs text-white"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button onClick={() => handleSaveGateway(gw)} className="rounded-lg bg-[#7C3AED] px-3.5 py-2 text-xs font-semibold text-white">
                        Save Credentials
                      </button>
                      <button onClick={() => handleTestGateway(gw.providerKey)} className="rounded-lg border border-[#A78BFA]/30 px-3.5 py-2 text-xs text-[#DDD6FE]">
                        Test Connection
                      </button>
                      <button onClick={() => handleDisconnectGateway(gw)} className="rounded-lg border border-red-400/30 px-3.5 py-2 text-xs text-red-200 hover:bg-red-500/10">
                        Disconnect
                      </button>
                    </div>
                    {gw.lastTestStatus && <p className="text-[11px] text-[#E5C158]">{gw.lastTestStatus}</p>}
                  </div>
                );
              })}
            </div>

            <div className="rounded-xl border border-[#A78BFA]/20 bg-[#160B2C] p-5">
              <h2 className="mb-3 font-display text-base font-bold">Editable Subscription Plans (UGX)</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {data.plans.map((plan) => (
                  <div key={plan.id} className="rounded-lg bg-[#0D061A] p-3 text-xs">
                    <p className="font-semibold text-white">{plan.name} ({plan.durationDays}d)</p>
                    <input
                      type="number"
                      defaultValue={plan.priceUgx}
                      onBlur={(e) => handleUpdatePlan(plan, Number(e.target.value))}
                      className="mt-2 w-full rounded border border-[#A78BFA]/25 bg-[#160B2C] px-2.5 py-1.5 font-mono text-white"
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : tab === 'customers' ? (
          <div className="space-y-4">
            <h1 className="font-display text-2xl font-bold">Customers &amp; Access</h1>
            <div className="overflow-x-auto rounded-xl border border-[#A78BFA]/20 bg-[#160B2C] p-4">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#A78BFA]/20 text-[#C4B5FD]">
                  <tr>
                    <th className="py-2 pr-3">Name</th>
                    <th className="py-2 pr-3">Phone</th>
                    <th className="py-2 pr-3">Plan</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#A78BFA]/10">
                  {data.customers.map((c) => (
                    <tr key={c.id}>
                      <td className="py-2.5 pr-3 text-white">{c.name}</td>
                      <td className="py-2.5 pr-3 text-[#C4B5FD]">{c.phone}</td>
                      <td className="py-2.5 pr-3 text-[#E5C158]">{c.subscription ? c.subscription.planName : 'None'}</td>
                      <td className="py-2.5 pr-3 capitalize">{c.status}</td>
                      <td className="py-2.5 space-x-2">
                        <button
                          onClick={async () => {
                            await fetch(`/api/admin/users/${c.id}/extend`, {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
                              body: JSON.stringify({ days: 7, reason: 'Admin courtesy extension' }),
                            });
                            showToast(`Extended ${c.name} by 7 days.`);
                            fetchOverview(adminToken);
                          }}
                          className="text-[#C4B5FD] hover:underline"
                        >
                          +7d
                        </button>
                        <button
                          onClick={async () => {
                            await fetch(`/api/admin/users/${c.id}/status`, {
                              method: 'PATCH',
                              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
                              body: JSON.stringify({ status: c.status === 'active' ? 'suspended' : 'active' }),
                            });
                            fetchOverview(adminToken);
                          }}
                          className="text-red-300 hover:underline"
                        >
                          {c.status === 'active' ? 'Suspend' : 'Restore'}
                        </button>
                      </td>
                    </tr>
                  ))}
                  {data.customers.length === 0 && (
                    <tr><td colSpan={5} className="py-4 text-[#94A3B8]">No registered customers yet.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : tab === 'requests' ? (
          <div className="space-y-6">
            <h1 className="font-display text-2xl font-bold">Movie Requests &amp; Comment Moderation</h1>
            <div className="rounded-xl border border-[#A78BFA]/20 bg-[#160B2C] p-5">
              <h2 className="mb-3 font-display text-base font-bold">Movie Requests</h2>
              {data.requests.length === 0 ? (
                <p className="text-xs text-[#94A3B8]">No movie requests yet.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {data.requests.map((r) => (
                    <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#0D061A] p-3">
                      <div>
                        <p className="font-semibold text-white">{r.title} <span className="text-[#94A3B8]">by {r.userName}</span></p>
                        <p className="text-[#C4B5FD]">{r.notes || 'No extra notes'}</p>
                      </div>
                      <select
                        value={r.status}
                        onChange={async (e) => {
                          await fetch(`/api/admin/requests/${r.id}`, {
                            method: 'PATCH',
                            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
                            body: JSON.stringify({ status: e.target.value }),
                          });
                          fetchOverview(adminToken);
                        }}
                        className="rounded border border-[#A78BFA]/25 bg-[#160B2C] px-2 py-1 text-white"
                      >
                        <option value="pending">Pending</option>
                        <option value="under_review">Under review</option>
                        <option value="approved">Approved</option>
                        <option value="rejected">Rejected</option>
                        <option value="completed">Completed</option>
                      </select>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-[#A78BFA]/20 bg-[#160B2C] p-5">
              <h2 className="mb-3 font-display text-base font-bold">Recent Comments</h2>
              <div className="space-y-2 text-xs">
                {data.comments.map((c) => (
                  <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#0D061A] p-3">
                    <div>
                      <p className="font-semibold text-white">{c.userName} <span className="text-[#E5C158]">({c.status})</span></p>
                      <p className="text-[#CBD5E1]">{c.body}</p>
                    </div>
                    <button
                      onClick={async () => {
                        await fetch(`/api/admin/comments/${c.id}`, {
                          method: 'PATCH',
                          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
                          body: JSON.stringify({ status: c.status === 'visible' ? 'hidden' : 'visible' }),
                        });
                        fetchOverview(adminToken);
                      }}
                      className="rounded border border-[#A78BFA]/30 px-2.5 py-1 text-[#DDD6FE]"
                    >
                      {c.status === 'visible' ? 'Hide' : 'Restore'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : tab === 'secrets' ? (
          <div className="space-y-6">
            <div>
              <h1 className="font-display text-2xl font-bold">Cloudflare R2 &amp; Private Secrets Vault</h1>
              <p className="mt-1 text-xs leading-relaxed text-[#CBD5E1]">
                Enter all of your private credentials privately right here inside the website — never share them in chat.
                Every field is encrypted server-side and never sent back to the browser in plain text or included in JSON backups.
              </p>
            </div>

            {/* Admin TOTP Two-Factor Authentication Card */}
            <div className="space-y-4 rounded-xl border border-[#E5C158]/35 bg-[#160B2C] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5 text-[#E5C158]" />
                  <div>
                    <h2 className="font-display text-base font-bold text-white">
                      Admin Two-Factor Authentication (TOTP 2FA)
                    </h2>
                    <p className="text-xs text-[#C4B5FD]">
                      Protect /admin with Google Authenticator, Authy, or Microsoft Authenticator.
                    </p>
                  </div>
                </div>
                <span className={`text-xs font-semibold ${adminInfo.totpEnabled ? 'text-[#86EFAC]' : 'text-[#E5C158]'}`}>
                  {adminInfo.totpEnabled ? 'Enabled & Enforced' : 'Not Enabled Yet'}
                </span>
              </div>

              {adminInfo.totpEnabled ? (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    inputMode="numeric"
                    maxLength={6}
                    value={totpDisableCode}
                    onChange={(e) => setTotpDisableCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Current 6-digit code"
                    className="w-48 rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 font-mono text-xs text-white"
                  />
                  <button
                    onClick={async () => {
                      const res = await fetch('/api/admin/totp/disable', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
                        body: JSON.stringify({ code: totpDisableCode }),
                      });
                      const json = await res.json();
                      if (!res.ok) {
                        showToast(json.error || 'Could not disable 2FA.');
                      } else {
                        setTotpDisableCode('');
                        setAdminInfo({ ...adminInfo, totpEnabled: false });
                        showToast('Two-factor authentication disabled.');
                      }
                    }}
                    className="rounded-lg border border-red-400/35 px-3.5 py-2 text-xs text-red-200 hover:bg-red-500/15"
                  >
                    Disable 2FA
                  </button>
                </div>
              ) : totpSetup ? (
                <div className="space-y-3 rounded-lg bg-[#0D061A] p-4 text-xs">
                  <p className="text-[#DDD6FE]">
                    1. Open Google Authenticator or Authy, choose <strong>Enter a setup key</strong>, and paste this secret key:
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="rounded bg-[#160B2C] px-3 py-2 font-mono text-sm tracking-widest text-[#E5C158] select-all">
                      {totpSetup.secret}
                    </code>
                    <button
                      onClick={() => {
                        navigator.clipboard?.writeText(totpSetup.secret);
                        showToast('Setup key copied.');
                      }}
                      className="rounded border border-[#A78BFA]/30 px-2.5 py-1.5 text-[11px] text-[#DDD6FE]"
                    >
                      Copy Key
                    </button>
                  </div>
                  <p className="break-all font-mono text-[10px] text-[#94A3B8]">
                    URI: {totpSetup.otpAuthUri}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      inputMode="numeric"
                      maxLength={6}
                      value={totpVerifyCode}
                      onChange={(e) => setTotpVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="Enter 6-digit code"
                      className="w-48 rounded-lg border border-[#A78BFA]/30 bg-[#160B2C] px-3 py-2 font-mono text-xs text-white"
                    />
                    <button
                      onClick={async () => {
                        const res = await fetch('/api/admin/totp/enable', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
                          body: JSON.stringify({ code: totpVerifyCode }),
                        });
                        const json = await res.json();
                        if (!res.ok) {
                          showToast(json.error || 'Invalid 6-digit code.');
                        } else {
                          setTotpSetup(null);
                          setTotpVerifyCode('');
                          setAdminInfo({ ...adminInfo, totpEnabled: true });
                          showToast('Admin TOTP 2FA enabled and enforced on next login!');
                        }
                      }}
                      className="rounded-lg bg-[#7C3AED] px-4 py-2 text-xs font-semibold text-white hover:bg-[#6D28D9]"
                    >
                      Verify &amp; Enable 2FA
                    </button>
                    <button
                      onClick={() => setTotpSetup(null)}
                      className="rounded-lg px-3 py-2 text-xs text-[#94A3B8] hover:text-white"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  onClick={async () => {
                    const res = await fetch('/api/admin/totp/setup', {
                      method: 'POST',
                      headers: { Authorization: `Bearer ${adminToken}` },
                    });
                    const json = await res.json();
                    if (res.ok) setTotpSetup(json);
                    else showToast(json.error || 'Failed to start 2FA setup.');
                  }}
                  className="rounded-lg bg-[#7C3AED] px-4 py-2 text-xs font-semibold text-white hover:bg-[#6D28D9]"
                >
                  Set Up Authenticator App (2FA)
                </button>
              )}
            </div>

            {[
              {
                title: 'Cloudflare R2 Object Storage (Existing Movies Stay Untouched)',
                fields: [
                  { key: 'r2AccountId', label: 'Cloudflare R2 Account ID' },
                  { key: 'r2AccessKeyId', label: 'R2 Access Key ID' },
                  { key: 'r2SecretAccessKey', label: 'R2 Secret Access Key' },
                ],
              },
              {
                title: 'Email Provider (Resend / Brevo / Custom SMTP)',
                fields: [
                  { key: 'emailApiKey', label: 'Email API Key (Resend or Brevo)' },
                  { key: 'smtpHost', label: 'SMTP Host (optional)' },
                  { key: 'smtpPort', label: 'SMTP Port (e.g. 587)' },
                  { key: 'smtpUser', label: 'SMTP Username (optional)' },
                  { key: 'smtpPassword', label: 'SMTP Password (optional)' },
                ],
              },
              {
                title: 'Video Processing Worker (Optional)',
                fields: [{ key: 'transcoderWebhookSecret', label: 'FFmpeg Transcoder Webhook Secret' }],
              },
            ].map((group) => (
              <div key={group.title} className="space-y-3 rounded-xl border border-[#A78BFA]/25 bg-[#160B2C] p-5">
                <h2 className="font-display text-base font-bold text-white">{group.title}</h2>
                <div className="space-y-3">
                  {group.fields.map((field) => {
                    const st = data.vaultStatus?.find((v) => v.key === field.key);
                    return (
                      <div key={field.key} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
                        <div>
                          <div className="mb-1 flex items-center justify-between text-xs">
                            <label className="font-medium text-[#C4B5FD]">{field.label}</label>
                            <span className={st?.configured ? 'text-[#86EFAC]' : 'text-[#94A3B8]'}>
                              {st?.configured ? `Saved (${st.masked})` : 'Not set'}
                            </span>
                          </div>
                          <input
                            type="password"
                            autoComplete="new-password"
                            value={vaultDraft[field.key] || ''}
                            onChange={(e) => setVaultDraft((prev) => ({ ...prev, [field.key]: e.target.value }))}
                            placeholder={st?.configured ? 'Enter new value to replace saved secret' : `Enter ${field.label}`}
                            className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-xs text-white"
                          />
                        </div>
                        {st?.configured && (
                          <button
                            onClick={async () => {
                              if (!confirm(`Clear saved secret for ${field.label}?`)) return;
                              await fetch(`/api/admin/vault/${field.key}`, {
                                method: 'DELETE',
                                headers: { Authorization: `Bearer ${adminToken}` },
                              });
                              showToast(`Cleared ${field.label}.`);
                              fetchOverview(adminToken);
                            }}
                            className="rounded-lg border border-red-400/30 px-3 py-2 text-xs text-red-200 hover:bg-red-500/15"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={async () => {
                      const payload: Record<string, string> = {};
                      for (const f of group.fields) {
                        if (vaultDraft[f.key]?.trim()) payload[f.key] = vaultDraft[f.key].trim();
                      }
                      if (Object.keys(payload).length === 0) {
                        showToast('Enter at least one value before saving.');
                        return;
                      }
                      await fetch('/api/admin/vault', {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
                        body: JSON.stringify(payload),
                      });
                      setVaultDraft((prev) => {
                        const next = { ...prev };
                        for (const f of group.fields) delete next[f.key];
                        return next;
                      });
                      showToast('Secrets encrypted and stored on the server.');
                      fetchOverview(adminToken);
                    }}
                    className="rounded-lg bg-[#7C3AED] px-4 py-2 text-xs font-semibold text-white hover:bg-[#6D28D9]"
                  >
                    Save Encrypted Secrets
                  </button>
                  {group.title.toLowerCase().includes('r2') && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await fetch('/api/admin/r2/test', {
                            method: 'POST',
                            headers: { Authorization: `Bearer ${adminToken}` },
                          });
                          const d = await res.json();
                          showToast(d.message || (res.ok ? 'R2 connected!' : 'R2 connection check failed.'));
                        } catch {
                          showToast('Could not reach R2 test endpoint.');
                        }
                      }}
                      className="rounded-lg border border-[#D4AF37]/45 bg-[#2A1052] px-4 py-2 text-xs font-semibold text-[#F3D98B] hover:bg-[#3B0764]"
                    >
                      Test R2 Connection
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : tab === 'banners' ? (
          <BannerAdminSection
            adminToken={adminToken}
            banners={data.banners || []}
            bannerSettings={
              data.bannerSettings || {
                heightPreset: 'large',
                autoSlide: true,
                slideIntervalSeconds: 6,
                showArrows: true,
                showDots: true,
                transition: 'fade',
                defaultDisplayMode: 'contain',
                defaultBackgroundStyle: 'blur',
                weeklyAdPriceUgx: 15000,
              }
            }
            adBookings={data.adBookings || []}
            onRefresh={() => fetchOverview(adminToken)}
            onToast={showToast}
          />
        ) : tab === 'legal' ? (
          <div className="space-y-6">
            <div>
              <h1 className="font-display text-2xl font-bold">Legal, Policies &amp; Business Services</h1>
              <p className="mt-1 text-xs text-[#CBD5E1]">
                Edit, publish/unpublish, review history, and restore earlier versions of all 12 required policy pages. Use <code className="text-[#E5C158]">## Heading</code> for section headings and <code className="text-[#E5C158]">- Item</code> for bullet points.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-[280px_1fr]">
              <div className="space-y-1.5 rounded-xl border border-[#A78BFA]/20 bg-[#160B2C] p-3">
                {data.policies.map((pol) => {
                  const active = pol.id === selectedPolicyId;
                  return (
                    <button
                      key={pol.id}
                      type="button"
                      onClick={() => {
                        setSelectedPolicyId(pol.id);
                        setPolicyDraft({
                          title: pol.title,
                          summary: pol.summary,
                          effectiveDate: pol.effectiveDate,
                          content: pol.content,
                          isPublished: pol.isPublished,
                        });
                      }}
                      className={`w-full rounded-lg px-3 py-2 text-left text-xs transition-colors ${
                        active ? 'bg-[#7C3AED] text-white' : 'text-[#DDD6FE] hover:bg-[#281450]'
                      }`}
                    >
                      <p className="font-semibold truncate">{pol.title}</p>
                      <p className={`text-[10px] ${active ? 'text-[#EDE9FE]' : 'text-[#94A3B8]'}`}>
                        v{pol.version} · {pol.isPublished ? 'Published' : 'Draft'} · {pol.effectiveDate}
                      </p>
                    </button>
                  );
                })}
              </div>

              {selectedPolicyId && policyDraft && (() => {
                const activePol = data.policies.find((p) => p.id === selectedPolicyId);
                return (
                  <div className="space-y-3 rounded-xl border border-[#A78BFA]/25 bg-[#160B2C] p-5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-[#E5C158]">
                        /legal/{activePol?.slug} · v{activePol?.version}
                      </span>
                      <a
                        href={`/legal/${activePol?.slug}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#C4B5FD] underline hover:text-white"
                      >
                        Preview Live Page →
                      </a>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div className="sm:col-span-2">
                        <label className="mb-1 block text-[#C4B5FD]">Policy Title</label>
                        <input
                          value={policyDraft.title}
                          onChange={(e) => setPolicyDraft({ ...policyDraft, title: e.target.value })}
                          className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[#C4B5FD]">Effective Date</label>
                        <input
                          type="date"
                          value={policyDraft.effectiveDate}
                          onChange={(e) => setPolicyDraft({ ...policyDraft, effectiveDate: e.target.value })}
                          className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="mb-1 block text-[#C4B5FD]">Short Summary (SEO &amp; Social Preview)</label>
                      <input
                        value={policyDraft.summary}
                        onChange={(e) => setPolicyDraft({ ...policyDraft, summary: e.target.value })}
                        className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[#C4B5FD]">Policy Content (Plain Structured Text)</label>
                      <textarea
                        rows={14}
                        value={policyDraft.content}
                        onChange={(e) => setPolicyDraft({ ...policyDraft, content: e.target.value })}
                        className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] p-3 font-mono text-xs leading-relaxed text-white"
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <label className="flex items-center gap-2 text-[#DDD6FE]">
                        <input
                          type="checkbox"
                          checked={policyDraft.isPublished}
                          onChange={(e) => setPolicyDraft({ ...policyDraft, isPublished: e.target.checked })}
                        />
                        Published &amp; visible to customers
                      </label>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            const nextPublished = !policyDraft.isPublished;
                            const res = await fetch(`/api/admin/policies/${selectedPolicyId}`, {
                              method: 'PATCH',
                              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
                              body: JSON.stringify({ isPublished: nextPublished }),
                            });
                            if (res.ok) {
                              setPolicyDraft({ ...policyDraft, isPublished: nextPublished });
                              showToast(nextPublished ? 'Policy published.' : 'Policy unpublished (draft).');
                              fetchOverview(adminToken);
                            } else {
                              const err = await res.json();
                              showToast(err.error || 'Could not update policy status.');
                            }
                          }}
                          className="rounded-lg border border-[#A78BFA]/30 bg-[#0D061A] px-3.5 py-2.5 font-semibold text-[#DDD6FE] hover:bg-[#281450]"
                        >
                          {policyDraft.isPublished ? 'Unpublish' : 'Publish Now'}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await fetch(`/api/admin/policies/${selectedPolicyId}`, {
                              method: 'PATCH',
                              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
                              body: JSON.stringify(policyDraft),
                            });
                            if (res.ok) {
                              showToast(`Saved "${policyDraft.title}" (published=${policyDraft.isPublished}).`);
                              fetchOverview(adminToken);
                            } else {
                              const err = await res.json();
                              showToast(err.error || 'Could not update policy.');
                            }
                          }}
                          className="rounded-lg bg-[#7C3AED] px-5 py-2.5 font-semibold text-white hover:bg-[#6D28D9]"
                        >
                          Save &amp; Update Policy
                        </button>
                      </div>
                    </div>

                    {/* Version History & 1-Click Restore */}
                    {activePol && (
                      <div className="mt-4 border-t border-[#A78BFA]/15 pt-4">
                        <p className="mb-2 text-xs font-semibold text-[#E5C158]">
                          Version History ({activePol.history?.length || 0} saved previous version{(activePol.history?.length || 0) === 1 ? '' : 's'})
                        </p>
                        {!activePol.history || activePol.history.length === 0 ? (
                          <p className="text-[11px] text-[#94A3B8]">
                            No previous snapshots yet. Every time you save an update, the previous version is kept here so you can restore it.
                          </p>
                        ) : (
                          <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                            {activePol.history.map((snap) => (
                              <div
                                key={`${snap.version}-${snap.updatedAt}`}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#A78BFA]/15 bg-[#0D061A] px-3 py-2"
                              >
                                <div className="min-w-0">
                                  <p className="font-semibold text-white">
                                    v{snap.version} — {snap.title}
                                  </p>
                                  <p className="text-[10px] text-[#94A3B8]">
                                    Effective {snap.effectiveDate} · Saved {formatKampalaDateTime(snap.updatedAt)} by {snap.updatedBy}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const res = await fetch(`/api/admin/policies/${activePol.id}/restore`, {
                                      method: 'POST',
                                      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
                                      body: JSON.stringify({ version: snap.version }),
                                    });
                                    const json = await res.json();
                                    if (res.ok && json.policy) {
                                      setPolicyDraft({
                                        title: json.policy.title,
                                        summary: json.policy.summary,
                                        effectiveDate: json.policy.effectiveDate,
                                        content: json.policy.content,
                                        isPublished: json.policy.isPublished,
                                      });
                                      showToast(`Restored v${snap.version} as new v${json.policy.version}.`);
                                      fetchOverview(adminToken);
                                    } else {
                                      showToast(json.error || 'Could not restore version.');
                                    }
                                  }}
                                  className="rounded bg-[#281450] px-2.5 py-1 text-[11px] font-semibold text-[#E5C158] hover:bg-[#7C3AED] hover:text-white"
                                >
                                  Restore v{snap.version}
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* Studio & Business Services Quick Editor */}
            <div className="space-y-4 rounded-xl border border-[#E5C158]/25 bg-[#160B2C] p-5">
              <div>
                <h2 className="font-display text-lg font-bold text-white">Studio &amp; Business Services</h2>
                <p className="text-xs text-[#C4B5FD]">
                  Manage Audio Production, Video Production, Computer Training, and Secretarial Services displayed on the website.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {data.services.map((srv) => {
                  const draft = serviceDrafts[srv.id] || {
                    tagline: srv.tagline,
                    description: srv.description,
                    pricingNote: srv.pricingNote,
                    turnaround: srv.turnaround,
                    isEnabled: srv.isEnabled,
                  };
                  return (
                    <div key={srv.id} className="space-y-2.5 rounded-lg bg-[#0D061A] p-4 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-display text-base font-bold text-white">{srv.title}</h3>
                        <label className="flex items-center gap-1.5 text-[#DDD6FE]">
                          <input
                            type="checkbox"
                            checked={draft.isEnabled}
                            onChange={(e) => setServiceDrafts({ ...serviceDrafts, [srv.id]: { ...draft, isEnabled: e.target.checked } })}
                          />
                          Visible
                        </label>
                      </div>
                      <input
                        value={draft.tagline}
                        onChange={(e) => setServiceDrafts({ ...serviceDrafts, [srv.id]: { ...draft, tagline: e.target.value } })}
                        placeholder="Tagline"
                        className="w-full rounded border border-[#A78BFA]/25 bg-[#160B2C] px-2.5 py-1.5 text-white"
                      />
                      <textarea
                        rows={2}
                        value={draft.description}
                        onChange={(e) => setServiceDrafts({ ...serviceDrafts, [srv.id]: { ...draft, description: e.target.value } })}
                        className="w-full rounded border border-[#A78BFA]/25 bg-[#160B2C] px-2.5 py-1.5 text-white"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          value={draft.pricingNote}
                          onChange={(e) => setServiceDrafts({ ...serviceDrafts, [srv.id]: { ...draft, pricingNote: e.target.value } })}
                          placeholder="Pricing note"
                          className="rounded border border-[#A78BFA]/25 bg-[#160B2C] px-2.5 py-1.5 text-white"
                        />
                        <input
                          value={draft.turnaround}
                          onChange={(e) => setServiceDrafts({ ...serviceDrafts, [srv.id]: { ...draft, turnaround: e.target.value } })}
                          placeholder="Turnaround"
                          className="rounded border border-[#A78BFA]/25 bg-[#160B2C] px-2.5 py-1.5 text-white"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await fetch(`/api/admin/services/${srv.id}`, {
                            method: 'PATCH',
                            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
                            body: JSON.stringify(draft),
                          });
                          if (res.ok) {
                            showToast(`Updated service: ${srv.title}.`);
                            fetchOverview(adminToken);
                          }
                        }}
                        className="rounded-lg bg-[#7C3AED] px-3.5 py-1.5 font-semibold text-white hover:bg-[#6D28D9]"
                      >
                        Save Service
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            <div>
              <h1 className="font-display text-2xl font-bold">Website Settings, Social Platforms &amp; Secret Fields</h1>
              <p className="mt-1 text-xs text-[#E5C158]">
                Preview mode works with zero secrets. Fill in any field below privately whenever you are ready — secrets are encrypted server-side.
              </p>
            </div>
            {settingsDraft && (
              <div className="space-y-4 rounded-xl border border-[#A78BFA]/20 bg-[#160B2C] p-5">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs text-[#C4B5FD]">Website Name</label>
                    <input value={settingsDraft.siteName} onChange={(e) => setSettingsDraft({ ...settingsDraft, siteName: e.target.value })} className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-xs text-white" />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#C4B5FD]">Tagline</label>
                    <input value={settingsDraft.tagline} onChange={(e) => setSettingsDraft({ ...settingsDraft, tagline: e.target.value })} className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-xs text-white" />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#C4B5FD]">R2 Bucket (Existing)</label>
                    <input value={settingsDraft.r2BucketName} onChange={(e) => setSettingsDraft({ ...settingsDraft, r2BucketName: e.target.value })} className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-xs text-white" />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#C4B5FD]">New Upload Prefix</label>
                    <input value={settingsDraft.r2UploadPrefix} onChange={(e) => setSettingsDraft({ ...settingsDraft, r2UploadPrefix: e.target.value })} className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-xs text-white" />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#C4B5FD]">R2 Public Media URL</label>
                    <input value={settingsDraft.r2PublicMediaUrl} onChange={(e) => setSettingsDraft({ ...settingsDraft, r2PublicMediaUrl: e.target.value })} placeholder="https://media.vjemma.site" className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-xs text-white" />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#C4B5FD]">Sender Email Address</label>
                    <input value={settingsDraft.emailFrom} onChange={(e) => setSettingsDraft({ ...settingsDraft, emailFrom: e.target.value })} placeholder="noreply@vjemma.site" className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-xs text-white" />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#C4B5FD]">Support Email</label>
                    <input value={settingsDraft.supportEmail} onChange={(e) => setSettingsDraft({ ...settingsDraft, supportEmail: e.target.value })} placeholder="support@vjemma.site" className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-xs text-white" />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#C4B5FD]">R2 Upload Worker URL (Legacy Read-Only)</label>
                    <input value={settingsDraft.r2UploadWorkerUrl || ''} onChange={(e) => setSettingsDraft({ ...settingsDraft, r2UploadWorkerUrl: e.target.value })} placeholder="https://vjemma-upload.piwantonny.workers.dev" className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-xs text-white" />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#C4B5FD]">Main WhatsApp / Support Phone</label>
                    <input value={settingsDraft.supportPhone} onChange={(e) => setSettingsDraft({ ...settingsDraft, supportPhone: e.target.value })} placeholder="+256 776 043 203" className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-xs text-white" />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#C4B5FD]">Secondary WhatsApp Line</label>
                    <input value={settingsDraft.secondarySupportPhone || ''} onChange={(e) => setSettingsDraft({ ...settingsDraft, secondarySupportPhone: e.target.value })} placeholder="+256 779 818 746" className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-xs text-white" />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs text-[#C4B5FD]">Customer Announcement Banner</label>
                    <input value={settingsDraft.announcement} onChange={(e) => setSettingsDraft({ ...settingsDraft, announcement: e.target.value })} className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-xs text-white" />
                  </div>
                </div>

                {/* Quick Secret Key Fill-Ins right inside Settings */}
                <div className="border-t border-[#A78BFA]/15 pt-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-display text-base font-bold text-white">Secret API Keys &amp; Storage Fields (Optional — Fill Later)</h2>
                      <p className="text-xs text-[#CBD5E1]">All fields below are saved encrypted on the server. Leave blank if you are only previewing.</p>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setTab('secrets')}
                        className="rounded-lg border border-[#A78BFA]/30 px-3 py-1.5 text-xs text-[#DDD6FE] hover:bg-[#211142]"
                      >
                        Full R2 &amp; Email Vault
                      </button>
                      <button
                        type="button"
                        onClick={() => setTab('payments')}
                        className="rounded-lg border border-[#A78BFA]/30 px-3 py-1.5 text-xs text-[#DDD6FE] hover:bg-[#211142]"
                      >
                        IntesaPay &amp; GoSentePay Keys
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {[
                      { key: 'r2AccountId', label: 'Cloudflare R2 Account ID' },
                      { key: 'r2AccessKeyId', label: 'Cloudflare R2 Access Key ID' },
                      { key: 'r2SecretAccessKey', label: 'Cloudflare R2 Secret Access Key' },
                      { key: 'emailApiKey', label: 'Email API Key (Resend / Brevo)' },
                      { key: 'smtpHost', label: 'SMTP Host' },
                      { key: 'smtpPassword', label: 'SMTP Password' },
                    ].map((f) => {
                      const st = data.vaultStatus?.find((v) => v.key === f.key);
                      return (
                        <div key={f.key}>
                          <div className="mb-1 flex items-center justify-between text-xs">
                            <label className="text-[#C4B5FD]">{f.label}</label>
                            <span className={st?.configured ? 'text-[#86EFAC]' : 'text-[#94A3B8]'}>
                              {st?.configured ? `Saved (${st.masked})` : 'Optional / Empty'}
                            </span>
                          </div>
                          <input
                            type="password"
                            autoComplete="new-password"
                            value={vaultDraft[f.key] || ''}
                            onChange={(e) => setVaultDraft((prev) => ({ ...prev, [f.key]: e.target.value }))}
                            placeholder={`Paste ${f.label} later`}
                            className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-xs text-white"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="border-t border-[#A78BFA]/15 pt-4">
                  <h2 className="mb-3 font-display text-base font-bold">Social Platforms (YouTube, TikTok, WhatsApp, Telegram, Facebook, Instagram, X)</h2>
                  <div className="space-y-2.5">
                    {settingsDraft.socialLinks.map((link, idx) => (
                      <div key={link.id} className="grid grid-cols-1 gap-2 rounded-lg bg-[#0D061A] p-3 sm:grid-cols-[120px_1fr_1fr_auto] sm:items-center">
                        <span className="text-xs font-semibold text-[#E5C158]">{link.label}</span>
                        <input
                          value={link.handle}
                          onChange={(e) => {
                            const next = [...settingsDraft.socialLinks];
                            next[idx] = { ...link, handle: e.target.value };
                            setSettingsDraft({ ...settingsDraft, socialLinks: next });
                          }}
                          placeholder="Handle"
                          className="rounded border border-[#A78BFA]/25 bg-[#160B2C] px-2.5 py-1.5 text-xs text-white"
                        />
                        <input
                          value={link.url}
                          onChange={(e) => {
                            const next = [...settingsDraft.socialLinks];
                            next[idx] = { ...link, url: e.target.value };
                            setSettingsDraft({ ...settingsDraft, socialLinks: next });
                          }}
                          placeholder="https://..."
                          className="rounded border border-[#A78BFA]/25 bg-[#160B2C] px-2.5 py-1.5 text-xs text-white"
                        />
                        <label className="flex items-center gap-1.5 text-xs">
                          <input
                            type="checkbox"
                            checked={link.isEnabled}
                            onChange={(e) => {
                              const next = [...settingsDraft.socialLinks];
                              next[idx] = { ...link, isEnabled: e.target.checked };
                              setSettingsDraft({ ...settingsDraft, socialLinks: next });
                            }}
                          />
                          Show
                        </label>
                      </div>
                    ))}
                  </div>
                </div>

                <button
                  onClick={async () => {
                    await handleSaveSettings();
                    const secretPayload: Record<string, string> = {};
                    for (const [k, v] of Object.entries(vaultDraft)) {
                      if (v && v.trim()) secretPayload[k] = v.trim();
                    }
                    if (Object.keys(secretPayload).length > 0) {
                      await fetch('/api/admin/vault', {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
                        body: JSON.stringify(secretPayload),
                      });
                      setVaultDraft({});
                      fetchOverview(adminToken);
                      showToast('Settings & secret fields encrypted and saved.');
                    }
                  }}
                  className="rounded-lg bg-[#7C3AED] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#6D28D9]"
                >
                  Save All Settings &amp; Keys
                </button>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Edit Movie Modal */}
      {editingMovie && editDraft && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm overflow-y-auto">
          <form
            onSubmit={handleSaveEditMovie}
            className="my-auto w-full max-w-3xl space-y-4 rounded-2xl border border-[#A78BFA]/30 bg-[#160B2C] p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-[#E5C158]">Edit Catalog Entry</p>
                <h3 className="font-display text-xl font-bold text-white">{editingMovie.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingMovie(null);
                  setEditDraft(null);
                }}
                className="rounded-lg p-1 text-[#CBD5E1] hover:bg-white/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[#C4B5FD]">Title</label>
                <input required value={editDraft.title} onChange={(e) => setEditDraft({ ...editDraft, title: e.target.value })} className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white" />
              </div>
              <div>
                <label className="mb-1 block text-[#C4B5FD]">Type</label>
                <select value={editDraft.contentType} onChange={(e) => setEditDraft({ ...editDraft, contentType: e.target.value as 'movie' | 'series' })} className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white">
                  <option value="movie">Movie</option>
                  <option value="series">TV Series</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[#C4B5FD]">Release Year</label>
                <input type="number" value={editDraft.releaseYear} onChange={(e) => setEditDraft({ ...editDraft, releaseYear: Number(e.target.value) })} className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white" />
              </div>
              <div>
                <label className="mb-1 block text-[#C4B5FD]">Duration (mins)</label>
                <input type="number" value={editDraft.durationMinutes} onChange={(e) => setEditDraft({ ...editDraft, durationMinutes: Number(e.target.value) })} className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white" />
              </div>
              <div>
                <label className="mb-1 block text-[#C4B5FD]">Quality</label>
                <input value={editDraft.videoQuality} onChange={(e) => setEditDraft({ ...editDraft, videoQuality: e.target.value })} className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white" />
              </div>
              <div>
                <label className="mb-1 block text-[#C4B5FD]">Source Format</label>
                <select value={editDraft.sourceFormat} onChange={(e) => setEditDraft({ ...editDraft, sourceFormat: e.target.value })} className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white">
                  {['HLS', 'MP4', 'MKV', 'WEBM', 'DASH', 'FLV', 'TS', 'MOV', 'OGG', 'AVI', 'YOUTUBE'].map((f) => (
                    <option key={f} value={f}>{f}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[#C4B5FD]">Country</label>
                <input value={editDraft.country} onChange={(e) => setEditDraft({ ...editDraft, country: e.target.value })} className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white" />
              </div>
              <div>
                <label className="mb-1 block text-[#C4B5FD]">Language</label>
                <input value={editDraft.language} onChange={(e) => setEditDraft({ ...editDraft, language: e.target.value })} className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white" />
              </div>
              <div>
                <label className="mb-1 block text-[#C4B5FD]">Director / VJ</label>
                <input value={editDraft.director} onChange={(e) => setEditDraft({ ...editDraft, director: e.target.value })} className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white" />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[#C4B5FD]">Actors (comma-separated)</label>
                <input value={editDraft.actorsText} onChange={(e) => setEditDraft({ ...editDraft, actorsText: e.target.value })} className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white" />
              </div>
              <div className="sm:col-span-3">
                <label className="mb-1 block text-[#C4B5FD]">Primary Video Stream URL</label>
                <input value={editDraft.videoUrl} onChange={(e) => setEditDraft({ ...editDraft, videoUrl: e.target.value })} placeholder="https://... (.m3u8, .mp4, .mkv, YouTube)" className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white" />
              </div>
              <div className="sm:col-span-3">
                <label className="mb-1 block text-[#C4B5FD]">YouTube Trailer URL</label>
                <input value={editDraft.trailerUrl} onChange={(e) => setEditDraft({ ...editDraft, trailerUrl: e.target.value })} className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white" />
              </div>
              <div>
                <label className="mb-1 block text-[#C4B5FD]">Poster Image URL</label>
                <input value={editDraft.posterUrl} onChange={(e) => setEditDraft({ ...editDraft, posterUrl: e.target.value })} className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white" />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[#C4B5FD]">Banner Image URL</label>
                <input value={editDraft.bannerUrl} onChange={(e) => setEditDraft({ ...editDraft, bannerUrl: e.target.value })} className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white" />
              </div>
              <div className="sm:col-span-3">
                <label className="mb-1 block text-[#C4B5FD]">Synopsis / Description</label>
                <textarea required rows={3} value={editDraft.description} onChange={(e) => setEditDraft({ ...editDraft, description: e.target.value })} className="w-full rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] px-3 py-2 text-white" />
              </div>
            </div>

            {data && (
              <div>
                <p className="mb-1.5 text-xs text-[#C4B5FD]">Categories</p>
                <div className="flex flex-wrap gap-2 text-xs">
                  {data.categories.map((cat) => {
                    const checked = editDraft.categories.includes(cat.slug);
                    return (
                      <label key={cat.id} className={`flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 ${checked ? 'border-[#E5C158] bg-[#281450] text-white' : 'border-[#A78BFA]/20 bg-[#0D061A] text-[#C4B5FD]'}`}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            setEditDraft({
                              ...editDraft,
                              categories: checked
                                ? editDraft.categories.filter((c) => c !== cat.slug)
                                : [...editDraft.categories, cat.slug],
                            });
                          }}
                        />
                        {cat.name}
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#A78BFA]/15 pt-4 text-xs">
              <div className="flex flex-wrap gap-4">
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={editDraft.isPublished} onChange={(e) => setEditDraft({ ...editDraft, isPublished: e.target.checked })} /> Published</label>
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={editDraft.isFeatured} onChange={(e) => setEditDraft({ ...editDraft, isFeatured: e.target.checked })} /> Featured Hero</label>
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={editDraft.isTrending} onChange={(e) => setEditDraft({ ...editDraft, isTrending: e.target.checked })} /> Trending</label>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => { setEditingMovie(null); setEditDraft(null); }} className="rounded-lg border border-[#A78BFA]/25 px-4 py-2 text-[#DDD6FE]">Cancel</button>
                <button type="submit" className="rounded-lg bg-[#7C3AED] px-5 py-2 font-semibold text-white hover:bg-[#6D28D9]">Save Changes</button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Seasons & Episodes Manager Modal */}
      {episodesMovie && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm overflow-y-auto">
          <div className="my-auto w-full max-w-3xl space-y-5 rounded-2xl border border-[#E5C158]/35 bg-[#160B2C] p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-[#E5C158]">Seasons &amp; Episodes Manager</p>
                <h3 className="font-display text-xl font-bold text-white">{episodesMovie.title}</h3>
              </div>
              <button type="button" onClick={() => setEpisodesMovie(null)} className="rounded-lg p-1 text-[#CBD5E1] hover:bg-white/10">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEpisode} className="grid grid-cols-1 gap-2.5 rounded-xl bg-[#0D061A] p-4 text-xs sm:grid-cols-6">
              <div>
                <label className="mb-1 block text-[#C4B5FD]">Season</label>
                <input type="number" min={1} required value={epDraft.seasonNumber} onChange={(e) => setEpDraft({ ...epDraft, seasonNumber: Number(e.target.value) })} className="w-full rounded border border-[#A78BFA]/25 bg-[#160B2C] px-2.5 py-1.5 text-white" />
              </div>
              <div>
                <label className="mb-1 block text-[#C4B5FD]">Episode</label>
                <input type="number" min={1} required value={epDraft.episodeNumber} onChange={(e) => setEpDraft({ ...epDraft, episodeNumber: Number(e.target.value) })} className="w-full rounded border border-[#A78BFA]/25 bg-[#160B2C] px-2.5 py-1.5 text-white" />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[#C4B5FD]">Episode Title</label>
                <input required value={epDraft.title} onChange={(e) => setEpDraft({ ...epDraft, title: e.target.value })} placeholder="e.g. The Awakening" className="w-full rounded border border-[#A78BFA]/25 bg-[#160B2C] px-2.5 py-1.5 text-white" />
              </div>
              <div>
                <label className="mb-1 block text-[#C4B5FD]">Mins</label>
                <input type="number" min={1} value={epDraft.durationMinutes} onChange={(e) => setEpDraft({ ...epDraft, durationMinutes: Number(e.target.value) })} className="w-full rounded border border-[#A78BFA]/25 bg-[#160B2C] px-2.5 py-1.5 text-white" />
              </div>
              <div>
                <label className="mb-1 block text-[#C4B5FD]">Format</label>
                <select value={epDraft.format} onChange={(e) => setEpDraft({ ...epDraft, format: e.target.value as VideoRendition['format'] })} className="w-full rounded border border-[#A78BFA]/25 bg-[#160B2C] px-2 py-1.5 text-white">
                  {['HLS', 'MP4', 'MKV', 'WEBM', 'DASH', 'FLV', 'TS', 'MOV', 'YOUTUBE', 'EXTERNAL'].map((f) => (
                    <option key={f} value={f}>{f}</option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-6">
                <label className="mb-1 block text-[#C4B5FD]">Video URL (.m3u8, .mp4, .mkv, YouTube, R2 URL)</label>
                <input value={epDraft.videoUrl} onChange={(e) => setEpDraft({ ...epDraft, videoUrl: e.target.value })} placeholder="https://media.vjemma.site/..." className="w-full rounded border border-[#A78BFA]/25 bg-[#160B2C] px-2.5 py-1.5 text-white" />
              </div>
              <div className="sm:col-span-6">
                <input value={epDraft.description} onChange={(e) => setEpDraft({ ...epDraft, description: e.target.value })} placeholder="Short episode synopsis (optional)" className="w-full rounded border border-[#A78BFA]/25 bg-[#160B2C] px-2.5 py-1.5 text-white" />
              </div>
              <div className="flex gap-2 sm:col-span-6">
                <button type="submit" className="rounded-lg bg-[#7C3AED] px-4 py-2 font-semibold text-white hover:bg-[#6D28D9]">
                  {epEditingId ? 'Update Episode' : 'Add Episode'}
                </button>
                {epEditingId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEpEditingId(null);
                      setEpDraft({ seasonNumber: 1, episodeNumber: (episodesMovie.episodes?.length || 0) + 1, title: '', description: '', durationMinutes: 45, format: 'HLS', videoUrl: '' });
                    }}
                    className="rounded-lg border border-[#A78BFA]/25 px-3 py-2 text-[#CBD5E1]"
                  >
                    Cancel Edit
                  </button>
                )}
              </div>
            </form>

            <div className="max-h-72 space-y-2 overflow-y-auto text-xs">
              {(episodesMovie.episodes || []).length === 0 ? (
                <p className="py-4 text-center text-[#94A3B8]">No episodes added yet. Add Season 1 Episode 1 above.</p>
              ) : (
                (episodesMovie.episodes || []).map((ep) => (
                  <div key={ep.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#0D061A] px-3.5 py-2.5">
                    <div>
                      <p className="font-semibold text-white">
                        <span className="font-mono text-[#E5C158]">S{ep.seasonNumber}E{ep.episodeNumber}</span> · {ep.title}
                      </p>
                      <p className="text-[11px] text-[#94A3B8]">
                        {ep.durationMinutes} min · {ep.renditions[0]?.format || 'HLS'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEpEditingId(ep.id);
                          setEpDraft({
                            seasonNumber: ep.seasonNumber,
                            episodeNumber: ep.episodeNumber,
                            title: ep.title,
                            description: ep.description,
                            durationMinutes: ep.durationMinutes,
                            format: ep.renditions[0]?.format || 'HLS',
                            videoUrl: ep.renditions[0]?.url || '',
                          });
                        }}
                        className="rounded border border-[#A78BFA]/30 px-2.5 py-1 text-[#DDD6FE] hover:bg-[#281450]"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteEpisode(ep)}
                        className="rounded border border-red-400/30 px-2.5 py-1 text-red-200 hover:bg-red-500/15"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
