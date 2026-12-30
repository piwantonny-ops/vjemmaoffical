import { useEffect, useMemo, useState } from 'react';
import { Crown, Search } from 'lucide-react';
import type {
  Advertisement,
  BannerCarouselSettings,
  BusinessService,
  Category,
  LegalPolicy,
  Movie,
  MovieRequest,
  NotificationItem,
  PaymentGatewayConfig,
  PaymentRecord,
  PromotionalBanner as PromotionalBannerItem,
  SubscriptionPlan,
  UserProfile,
  WatchProgressItem,
  WebsiteSettings,
} from './types';
import { formatDuration, formatUgx } from './utils/kampala';
import { MoviePoster } from './components/MoviePoster';
import { VideoPlayer } from './components/VideoPlayer';
import { SocialChannelsSection } from './components/SocialPlatforms';
import { AuthModal } from './components/AuthModal';
import { SubscriptionModal } from './components/SubscriptionModal';
import { MovieDetailView } from './components/MovieDetailView';
import { AccountView } from './components/AccountView';
import { AdminDashboard } from './components/AdminDashboard';
import { LegalPolicyView } from './components/LegalPolicyView';
import { ServicesSection } from './components/ServicesSection';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { CategorySlider } from './components/CategorySlider';
import { PromotionalBanner } from './components/PromotionalBanner';
import { AdBookingModal } from './components/AdBookingModal';
import { CookieConsentBanner } from './components/CookieConsentBanner';

const DEFAULT_BANNER_SETTINGS: BannerCarouselSettings = {
  heightPreset: 'large',
  autoSlide: true,
  slideIntervalSeconds: 6,
  showArrows: true,
  showDots: true,
  transition: 'fade',
  defaultDisplayMode: 'contain',
  defaultBackgroundStyle: 'blur',
  weeklyAdPriceUgx: 15000,
};

type AppRoute =
  | { view: 'home' }
  | { view: 'movie'; slug: string }
  | { view: 'services' }
  | { view: 'advertise' }
  | { view: 'legal'; slug: string }
  | { view: 'account' }
  | { view: 'admin' };

function parseLocation(): AppRoute {
  const path = window.location.pathname;
  if (path === '/admin' || path.startsWith('/admin/')) return { view: 'admin' };
  if (path === '/account') return { view: 'account' };
  if (path === '/advertise' || path.startsWith('/advertise/')) return { view: 'advertise' };
  if (path === '/services' || path.startsWith('/services/')) return { view: 'services' };
  const legalMatch = path.match(/^\/legal\/([^/?#]+)/);
  if (legalMatch) return { view: 'legal', slug: decodeURIComponent(legalMatch[1]) };
  const movMatch = path.match(/^\/movie\/([^/?#]+)/);
  if (movMatch) return { view: 'movie', slug: decodeURIComponent(movMatch[1]) };
  return { view: 'home' };
}

export default function App() {
  const [route, setRoute] = useState<AppRoute>(() => parseLocation());
  const [loading, setLoading] = useState(true);

  // Public catalog state
  const [settings, setSettings] = useState<WebsiteSettings | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [movies, setMovies] = useState<Movie[]>([]);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [gateways, setGateways] = useState<PaymentGatewayConfig[]>([]);
  const [ads, setAds] = useState<Advertisement[]>([]);
  const [banners, setBanners] = useState<PromotionalBannerItem[]>([]);
  const [bannerSettings, setBannerSettings] = useState<BannerCarouselSettings>(DEFAULT_BANNER_SETTINGS);
  const [policies, setPolicies] = useState<LegalPolicy[]>([]);
  const [services, setServices] = useState<BusinessService[]>([]);

  // Auth state (Bearer token kept strictly in JS memory per security best practices)
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [likes, setLikes] = useState<string[]>([]);
  const [watchlist, setWatchlist] = useState<string[]>([]);
  const [watchProgress, setWatchProgress] = useState<Record<string, WatchProgressItem>>({});
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [requests, setRequests] = useState<MovieRequest[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [sessions, setSessions] = useState<{ id: string; deviceLabel: string; ipAddress: string; createdAt: string }[]>([]);

  // UI controls
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'movie' | 'series'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'popular' | 'title'>('newest');
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showSubModal, setShowSubModal] = useState(false);
  const [showAdModal, setShowAdModal] = useState(false);
  const [cookieOpenSignal, setCookieOpenSignal] = useState(0);
  const [preselectedPlanId, setPreselectedPlanId] = useState<string | undefined>(undefined);
  const [showFormatLab, setShowFormatLab] = useState(false);

  const navigate = (next: AppRoute, urlPath: string) => {
    window.history.pushState({}, '', urlPath);
    setRoute(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    const onPop = () => setRoute(parseLocation());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const loadBootstrap = async () => {
    try {
      const res = await fetch('/api/bootstrap');
      const data = await res.json();
      setSettings(data.settings);
      setCategories(data.categories || []);
      setMovies(data.movies || []);
      setPlans(data.plans || []);
      setGateways(data.gateways || []);
      setAds(data.advertisements || []);
      setBanners(data.banners || []);
      if (data.bannerSettings) setBannerSettings({ ...DEFAULT_BANNER_SETTINGS, ...data.bannerSettings });
      setPolicies(data.policies || []);
      setServices(data.services || []);
    } finally {
      setLoading(false);
    }
  };

  const loadAccount = async (bearer: string) => {
    const res = await fetch('/api/auth/me', {
      headers: { Authorization: `Bearer ${bearer}` },
    });
    if (!res.ok) return;
    const data = await res.json();
    setUser(data.user);
    setLikes(data.likes || []);
    setWatchlist(data.watchlist || []);
    setWatchProgress(data.watchProgress || {});
    setPayments(data.payments || []);
    setRequests(data.requests || []);
    setNotifications(data.notifications || []);
    setSessions(data.sessions || []);
  };

  useEffect(() => {
    loadBootstrap();
  }, []);

  useEffect(() => {
    const baseTitle = 'VJ Emma True Light Production – The Pride of Luo';
    if (route.view === 'home') {
      document.title = baseTitle;
    } else if (route.view === 'services') {
      document.title = 'Studio & Business Services | VJ Emma True Light Production';
    } else if (route.view === 'advertise') {
      document.title = `Advertise With Us (${formatUgx(bannerSettings.weeklyAdPriceUgx)}/week) | VJ Emma True Light Production`;
    } else if (route.view === 'movie') {
      const matched = movies.find((m) => m.slug === route.slug || m.id === route.slug);
      if (matched) document.title = `${matched.title} | VJ Emma True Light Production`;
    } else if (route.view === 'account') {
      document.title = 'My Account | VJ Emma True Light Production';
    }
  }, [route, movies, bannerSettings.weeklyAdPriceUgx]);

  const filteredMovies = useMemo(() => {
    const matched = movies.filter((m) => {
      if (typeFilter !== 'all' && m.contentType !== typeFilter) return false;
      if (activeCategory !== 'all' && !m.categories.includes(activeCategory)) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          m.title.toLowerCase().includes(q) ||
          m.description.toLowerCase().includes(q) ||
          m.country.toLowerCase().includes(q) ||
          m.categories.some((c) => c.includes(q))
        );
      }
      return true;
    });
    return [...matched].sort((a, b) => {
      if (sortBy === 'popular') return (b.viewsCount || 0) - (a.viewsCount || 0);
      if (sortBy === 'title') return a.title.localeCompare(b.title);
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [movies, typeFilter, activeCategory, searchQuery, sortBy]);

  const trendingMovies = useMemo(() => movies.filter((m) => m.isTrending), [movies]);

  const handleToggleLike = async (movieId: string) => {
    if (!token) return;
    const res = await fetch(`/api/movies/${movieId}/like`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json();
    if (res.ok) {
      setLikes(data.likes);
      setMovies((prev) => prev.map((m) => (m.id === movieId ? { ...m, likesCount: data.likesCount } : m)));
    }
  };

  const handleToggleWatchlist = async (movieId: string) => {
    if (!token) return;
    const res = await fetch(`/api/movies/${movieId}/watchlist`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json();
    if (res.ok) setWatchlist(data.watchlist);
  };

  const handleSaveProgress = async (movieId: string, positionSeconds: number, durationSeconds: number, episodeId?: string) => {
    if (!token) return;
    await fetch('/api/progress', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ movieId, episodeId, positionSeconds, durationSeconds }),
    });
    setWatchProgress((prev) => ({
      ...prev,
      [movieId]: { movieId, episodeId, positionSeconds, durationSeconds, updatedAt: new Date().toISOString() },
    }));
  };

  // Hidden /admin view — never linked anywhere in the customer UI
  if (route.view === 'admin') {
    return (
      <AdminDashboard
        onExitToSite={() => {
          loadBootstrap();
          navigate({ view: 'home' }, '/');
        }}
      />
    );
  }

  const currentMovie =
    route.view === 'movie'
      ? movies.find((m) => m.slug === route.slug || m.id === route.slug) || movies[0]
      : null;

  return (
    <div className="min-h-screen w-full overflow-x-clip bg-[#0D061A] text-[#F8FAFC]">
      {/* Strict 3-Zone Top Bar Contract (NO /admin link here!) */}
      <header className="sticky top-0 z-40 border-b border-[#A78BFA]/15 bg-[#0D061A]/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-8 px-4 sm:px-6">
          {/* Zone 1: Official Logo + Single-line Brand Wordmark */}
          <button
            onClick={() => {
              setTypeFilter('all');
              setActiveCategory('all');
              navigate({ view: 'home' }, '/');
            }}
            className="flex items-center gap-2.5 font-display text-lg font-extrabold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            <img
              src="/assets/aistudio/VJ_EMMA_c90328c3.png"
              alt="VJ Emma True Light Production"
              className="h-9 w-9 shrink-0 object-contain"
            />
            <span>
              VJ Emma <span className="text-[#A78BFA]">True Light</span>
            </span>
          </button>

          {/* Zone 2: 5 concise single-line nav links */}
          <nav className="hidden items-center gap-6 text-sm font-medium text-[#CBD5E1] md:flex">
            <button
              onClick={() => {
                setTypeFilter('all');
                navigate({ view: 'home' }, '/');
              }}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Home
            </button>
            <button
              onClick={() => {
                setTypeFilter('movie');
                navigate({ view: 'home' }, '/');
                setTimeout(() => document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth' }), 60);
              }}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Movies
            </button>
            <button
              onClick={() => {
                setTypeFilter('series');
                navigate({ view: 'home' }, '/');
                setTimeout(() => document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth' }), 60);
              }}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Series
            </button>
            <button
              onClick={() => navigate({ view: 'services' }, '/services')}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Services
            </button>
            <button
              onClick={() => {
                navigate({ view: 'home' }, '/');
                setTimeout(() => document.getElementById('plans')?.scrollIntoView({ behavior: 'smooth' }), 60);
              }}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Plans
            </button>
          </nav>

          {/* Zone 3: 1 primary action */}
          <button
            onClick={() => {
              if (user) navigate({ view: 'account' }, '/account');
              else setShowAuthModal(true);
            }}
            className="rounded-lg bg-[#7C3AED] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#6D28D9] whitespace-nowrap shrink-0"
          >
            {user ? 'My Account' : 'Sign In'}
          </button>
        </div>
      </header>

      {loading ? (
        <div className="mx-auto max-w-7xl px-4 py-24 text-center text-sm text-[#C4B5FD]">
          Loading VJ Emma True Light Production...
        </div>
      ) : route.view === 'account' && user && token ? (
        <AccountView
          user={user}
          token={token}
          movies={movies}
          watchlistIds={watchlist}
          payments={payments}
          requests={requests}
          notifications={notifications}
          watchProgress={watchProgress}
          sessions={sessions}
          onRefreshAccount={() => loadAccount(token)}
          onSelectMovie={(m) => navigate({ view: 'movie', slug: m.slug }, `/movie/${m.slug}`)}
          onOpenSubscribe={() => setShowSubModal(true)}
          onLogout={async () => {
            await fetch('/api/auth/logout', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
            setToken(null);
            setUser(null);
            navigate({ view: 'home' }, '/');
          }}
        />
      ) : route.view === 'legal' ? (
        <LegalPolicyView
          policies={policies}
          activeSlug={route.slug}
          supportEmail={settings?.supportEmail || 'vjemmaoffical22000@gmail.com'}
          supportPhone={settings?.supportPhone || '+256 776 043 203'}
          secondarySupportPhone={settings?.secondarySupportPhone || '+256 779 818 746'}
          onSelectPolicy={(slug) => navigate({ view: 'legal', slug }, `/legal/${slug}`)}
          onBack={() => navigate({ view: 'home' }, '/')}
          onOpenAdvertise={() => setShowAdModal(true)}
        />
      ) : route.view === 'advertise' ? (
        <AdBookingModal
          standalone={true}
          weeklyPriceUgx={bannerSettings.weeklyAdPriceUgx}
          supportPhone={settings?.supportPhone || '+256 776 043 203'}
          secondarySupportPhone={settings?.secondarySupportPhone || '+256 779 818 746'}
          supportEmail={settings?.supportEmail || 'vjemmaoffical22000@gmail.com'}
          onOpenPolicy={() => navigate({ view: 'legal', slug: 'advertising-promotional-policy' }, '/legal/advertising-promotional-policy')}
        />
      ) : route.view === 'services' ? (
        <ServicesSection
          services={services}
          supportPhone={settings?.supportPhone || '+256 776 043 203'}
          secondarySupportPhone={settings?.secondarySupportPhone || '+256 779 818 746'}
          supportEmail={settings?.supportEmail || 'vjemmaoffical22000@gmail.com'}
          standalone={true}
          onBackHome={() => navigate({ view: 'home' }, '/')}
        />
      ) : route.view === 'movie' && currentMovie ? (
        <MovieDetailView
          movie={currentMovie}
          relatedMovies={movies.filter((m) => m.id !== currentMovie.id)}
          domain={settings?.domain || 'https://vjemma.site'}
          user={user}
          token={token}
          isLiked={likes.includes(currentMovie.id)}
          isSaved={watchlist.includes(currentMovie.id)}
          resumePosition={watchProgress[currentMovie.id]?.positionSeconds || 0}
          onBack={() => navigate({ view: 'home' }, '/')}
          onSelectMovie={(m) => navigate({ view: 'movie', slug: m.slug }, `/movie/${m.slug}`)}
          onRequireAuth={() => setShowAuthModal(true)}
          onOpenSubscribe={() => setShowSubModal(true)}
          onToggleLike={handleToggleLike}
          onToggleWatchlist={handleToggleWatchlist}
          onSaveProgress={handleSaveProgress}
        />
      ) : (
        <main>
          {/* Large Clean Promotional Banner Carousel (No heavy text/descriptions over artwork) */}
          <PromotionalBanner
            banners={banners}
            settings={bannerSettings}
            onNavigateInternal={(path) => {
              const movMatch = path.match(/^\/movie\/([^/?#]+)/);
              if (movMatch) {
                navigate({ view: 'movie', slug: decodeURIComponent(movMatch[1]) }, path);
              } else if (path === '/services' || path.startsWith('/services/')) {
                navigate({ view: 'services' }, '/services');
              } else if (path === '/advertise' || path.startsWith('/advertise/')) {
                navigate({ view: 'advertise' }, '/advertise');
              } else if (path.startsWith('/legal/')) {
                const slug = path.replace(/^\/legal\//, '').split(/[?#]/)[0];
                navigate({ view: 'legal', slug: decodeURIComponent(slug) }, path);
              } else {
                navigate({ view: 'home' }, '/');
              }
            }}
            onOpenAdvertise={() => setShowAdModal(true)}
            onOpenFormatPlayer={() => {
              setShowFormatLab(true);
              setTimeout(() => document.getElementById('format-lab')?.scrollIntoView({ behavior: 'smooth' }), 60);
            }}
          />

          {/* Quiet announcement ribbon */}
          {settings?.announcement && (
            <div className="border-b border-[#A78BFA]/15 bg-[#190B36]">
              <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs text-[#DDD6FE] sm:px-6">
                <span>{settings.announcement}</span>
                <button
                  onClick={() => setShowSubModal(true)}
                  className="font-semibold text-[#E5C158] hover:underline whitespace-nowrap shrink-0"
                >
                  View Plans →
                </button>
              </div>
            </div>
          )}

          {/* Universal Any-Format Video Player Preview */}
          <section id="format-lab" className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-[#E5C158]">Universal Media Engine</p>
                <h2 className="mt-1 font-display text-2xl font-bold text-white">
                  Play Any Format &amp; Social Video Links
                </h2>
              </div>
              <button
                onClick={() => setShowFormatLab((prev) => !prev)}
                className="rounded-lg border border-[#A78BFA]/30 bg-[#160B2C] px-4 py-2 text-xs font-medium text-[#DDD6FE] hover:bg-[#281450]"
              >
                {showFormatLab ? 'Hide Live Player' : 'Open Live Player Preview'}
              </button>
            </div>
            {showFormatLab && (
              <VideoPlayer
                title="Universal Format Preview"
                renditions={[
                  { quality: 'Auto', format: 'HLS', url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8' },
                ]}
                poster="/src/assets/images/hero_luo_epic_1798572404740.jpg"
                allowUniversalTestInput={true}
              />
            )}
          </section>

          {/* Trending Strip */}
          {trendingMovies.length > 0 && (
            <section className="mx-auto max-w-7xl px-4 pb-8 sm:px-6">
              <div className="mb-5 flex items-baseline justify-between">
                <h2 className="font-display text-2xl font-bold text-white">Trending Now</h2>
                <span className="text-xs text-[#C4B5FD]">Most watched in Uganda</span>
              </div>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                {trendingMovies.slice(0, 5).map((movie) => (
                  <button
                    key={movie.id}
                    onClick={() => navigate({ view: 'movie', slug: movie.slug }, `/movie/${movie.slug}`)}
                    className="group text-left"
                  >
                    <MoviePoster movie={movie} />
                    <h3 className="mt-2.5 truncate font-display text-sm font-semibold text-white group-hover:text-[#C4B5FD]">
                      {movie.title}
                    </h3>
                    <p className="text-xs text-[#94A3B8]">
                      {movie.releaseYear} · {movie.videoQuality} · {movie.sourceFormat}
                    </p>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Main Catalog with Search & Dynamic Category Filter */}
          <section id="catalog" className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
            <div className="mb-6 flex flex-col justify-between gap-4 md:flex-row md:items-center">
              <div>
                <h2 className="font-display text-2xl font-bold text-white">Browse Movies &amp; Series</h2>
                <p className="mt-0.5 text-xs text-[#C4B5FD]">
                  Showing {filteredMovies.length} title{filteredMovies.length === 1 ? '' : 's'}
                </p>
              </div>
              <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center md:w-auto">
                <select
                  aria-label="Sort movies"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as 'newest' | 'popular' | 'title')}
                  className="rounded-xl border border-[#A78BFA]/25 bg-[#160B2C] px-3 py-2.5 text-xs font-medium text-[#DDD6FE] focus:border-[#7C3AED] focus:outline-none"
                >
                  <option value="newest">Sort: Newest</option>
                  <option value="popular">Sort: Most Watched</option>
                  <option value="title">Sort: Title A–Z</option>
                </select>
                <div className="relative w-full sm:w-72">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#A78BFA]" />
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search movies, dramas, Luo..."
                    className="w-full rounded-xl border border-[#A78BFA]/25 bg-[#160B2C] py-2.5 pl-9 pr-14 text-sm text-white placeholder-[#94A3B8] focus:border-[#7C3AED] focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded px-1.5 py-0.5 text-[11px] font-medium text-[#C4B5FD] hover:bg-[#281450] hover:text-white"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Horizontal scrollable category slider with desktop arrows & mobile swipe */}
            <CategorySlider
              categories={categories}
              activeCategory={activeCategory}
              onSelectCategory={(slug) => setActiveCategory(slug)}
            />

            {filteredMovies.length === 0 ? (
              <div className="rounded-2xl border border-[#A78BFA]/20 bg-[#160B2C] p-10 text-center">
                <p className="text-sm text-[#DDD6FE]">No titles matched your filter.</p>
                <button
                  onClick={() => {
                    setActiveCategory('all');
                    setTypeFilter('all');
                    setSearchQuery('');
                  }}
                  className="mt-3 rounded-lg bg-[#7C3AED] px-4 py-2 text-xs font-semibold text-white"
                >
                  Reset Filters
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                {filteredMovies.map((movie) => (
                  <button
                    key={movie.id}
                    onClick={() => navigate({ view: 'movie', slug: movie.slug }, `/movie/${movie.slug}`)}
                    className="group text-left"
                  >
                    <MoviePoster movie={movie} />
                    <h3 className="mt-2.5 truncate font-display text-sm font-semibold text-white group-hover:text-[#C4B5FD]">
                      {movie.title}
                    </h3>
                    <p className="text-xs text-[#94A3B8]">
                      {movie.releaseYear} · {movie.contentType === 'series' ? 'Series' : formatDuration(movie.durationMinutes)} · {movie.videoQuality}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Non-intrusive Sponsor / Channel Ad Banner */}
          {ads[0] && (
            <section className="mx-auto max-w-7xl px-4 py-4 sm:px-6">
              <a
                href={ads[0].targetUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => fetch(`/api/ads/${ads[0].id}/click`, { method: 'POST' }).catch(() => {})}
                className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#D4AF37]/30 bg-gradient-to-r from-[#281450] via-[#1C0D38] to-[#281450] p-6 transition-colors hover:border-[#E5C158]"
              >
                <div>
                  <p className="text-xs font-medium text-[#E5C158]">Official Highlight</p>
                  <h3 className="mt-1 font-display text-xl font-bold text-white">{ads[0].title}</h3>
                  <p className="mt-1 text-xs text-[#DDD6FE]">{ads[0].description}</p>
                </div>
                <span className="rounded-lg bg-[#D4AF37] px-5 py-2.5 text-xs font-bold text-[#0D061A]">
                  Visit YouTube Channel
                </span>
              </a>
            </section>
          )}

          {/* Subscription Plans (IntesaPay + GoSentePay) */}
          <section id="plans" className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
            <div className="mb-8 flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
              <div>
                <p className="text-xs font-medium text-[#E5C158]">IntesaPay Uganda &amp; GoSentePay</p>
                <h2 className="mt-1 font-display text-3xl font-bold text-white">Simple Subscription Plans</h2>
              </div>
              <p className="text-xs text-[#C4B5FD]">
                MTN MoMo · Airtel Money · Visa / Mastercard · Times shown in Africa/Kampala (EAT)
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {plans.map((plan, idx) => (
                <div
                  key={plan.id}
                  className={`flex flex-col justify-between rounded-2xl border p-6 ${
                    idx === plans.length - 1
                      ? 'border-[#E5C158]/60 bg-[#231145]'
                      : 'border-[#A78BFA]/20 bg-[#160B2C]'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-lg font-bold text-white">{plan.name}</h3>
                      {idx === plans.length - 1 && <Crown className="h-4 w-4 text-[#E5C158]" />}
                    </div>
                    <p className="mt-3 font-mono text-2xl font-bold tabular-nums text-[#E5C158]">
                      {formatUgx(plan.priceUgx)}
                    </p>
                    <p className="mt-1 text-xs text-[#C4B5FD]">
                      Valid for {plan.durationDays} day{plan.durationDays === 1 ? '' : 's'}
                    </p>
                    <p className="mt-4 text-xs leading-relaxed text-[#DDD6FE]">{plan.description}</p>
                    <p className="mt-3 text-xs text-[#A78BFA]">
                      Up to {plan.maxQuality} · {plan.allowDownloads ? 'Offline downloads included' : 'Streaming only'}
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      setPreselectedPlanId(plan.id);
                      setShowSubModal(true);
                    }}
                    className={`mt-6 w-full rounded-xl py-2.5 text-xs font-semibold transition-colors ${
                      idx === plans.length - 1
                        ? 'bg-[#D4AF37] text-[#0D061A] hover:bg-[#E5C158]'
                        : 'bg-[#7C3AED] text-white hover:bg-[#6D28D9]'
                    }`}
                  >
                    Subscribe with Mobile Money
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* Studio & Business Services (Audio, Video, Computer Training, Secretarial) */}
          <ServicesSection
            services={services}
            supportPhone={settings?.supportPhone || '+256 776 043 203'}
            secondarySupportPhone={settings?.secondarySupportPhone || '+256 779 818 746'}
            supportEmail={settings?.supportEmail || 'vjemmaoffical22000@gmail.com'}
          />

          {/* Official Social Platforms Hub */}
          <div id="channels">
            {settings?.socialLinks && <SocialChannelsSection links={settings.socialLinks} />}
          </div>
        </main>
      )}

      {/* Structured Footer with all 12 Legal & Policy Pages (zero /admin link) */}
      <footer className="mt-12 border-t border-[#A78BFA]/15 bg-[#0A0414] py-12 print:hidden">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="grid grid-cols-1 gap-8 md:grid-cols-[1.3fr_1fr_1fr_1fr]">
            <div className="flex items-start gap-3.5">
              <img
                src="/assets/aistudio/VJ_EMMA_c90328c3.png"
                alt="VJ Emma True Light Production"
                className="h-12 w-12 shrink-0 object-contain"
              />
              <div>
                <p className="font-display text-base font-bold text-white">
                  VJ Emma True Light Production
                </p>
                <p className="text-xs font-medium text-[#E5C158]">The Pride of Luo</p>
                <p className="mt-2 text-xs leading-relaxed text-[#94A3B8]">
                  {settings?.domain || 'https://vjemma.site'} · Main WhatsApp: {settings?.supportPhone || '+256 776 043 203'}
                  {settings?.secondarySupportPhone ? ` · Line 2: ${settings.secondarySupportPhone}` : ''} · Payments via IntesaPay &amp; GoSentePay.
                </p>
                <div className="mt-3">
                  <PWAInstallButton compact={true} />
                </div>
              </div>
            </div>

            <div className="text-xs">
              <p className="mb-2.5 font-semibold text-white">Privacy &amp; Payments</p>
              <ul className="space-y-1.5 text-[#C4B5FD]">
                {policies
                  .filter((p) =>
                    [
                      'privacy-policy',
                      'cookie-policy',
                      'data-protection-rights',
                      'subscription-payment-policy',
                      'refund-cancellation-policy',
                      'advertising-promotional-policy',
                    ].includes(p.slug)
                  )
                  .map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => navigate({ view: 'legal', slug: p.slug }, `/legal/${p.slug}`)}
                        className="text-left hover:text-white"
                      >
                        {p.title}
                      </button>
                    </li>
                  ))}
              </ul>
            </div>

            <div className="text-xs">
              <p className="mb-2.5 font-semibold text-white">Terms &amp; Rules</p>
              <ul className="space-y-1.5 text-[#C4B5FD]">
                {policies
                  .filter((p) =>
                    [
                      'terms-and-conditions',
                      'copyright-ip-policy',
                      'streaming-downloading-rules',
                      'acceptable-use-policy',
                      'disclaimer',
                      'contact-support-policy',
                    ].includes(p.slug)
                  )
                  .map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => navigate({ view: 'legal', slug: p.slug }, `/legal/${p.slug}`)}
                        className="text-left hover:text-white"
                      >
                        {p.title}
                      </button>
                    </li>
                  ))}
              </ul>
            </div>

            <div className="text-xs">
              <p className="mb-2.5 font-semibold text-white">Explore</p>
              <ul className="space-y-1.5 text-[#C4B5FD]">
                <li>
                  <button type="button" onClick={() => navigate({ view: 'advertise' }, '/advertise')} className="font-semibold text-[#E5C158] hover:text-white">
                    Advertise ({formatUgx(bannerSettings.weeklyAdPriceUgx)}/wk)
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => navigate({ view: 'services' }, '/services')} className="hover:text-white">
                    Studio &amp; Business Services
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => setShowSubModal(true)} className="hover:text-white">
                    Subscription Plans
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => setCookieOpenSignal((n) => n + 1)} className="hover:text-white">
                    Cookie Preferences
                  </button>
                </li>
                <li>
                  <a href={`mailto:${settings?.supportEmail || 'vjemmaoffical22000@gmail.com'}`} className="hover:text-white">
                    Customer Support
                  </a>
                </li>
                <li>
                  <a href="/sitemap.xml" className="hover:text-white">
                    Sitemap
                  </a>
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-8 border-t border-[#A78BFA]/10 pt-5 text-center text-[11px] text-[#94A3B8]">
            © {new Date().getFullYear()} VJ Emma True Light Production – The Pride of Luo. All rights reserved.
          </div>
        </div>
      </footer>

      {showAuthModal && (
        <AuthModal
          onClose={() => setShowAuthModal(false)}
          onSuccess={(newToken, loggedUser) => {
            setToken(newToken);
            setUser(loggedUser);
            setShowAuthModal(false);
            loadAccount(newToken);
          }}
        />
      )}

      {showSubModal && (
        <SubscriptionModal
          plans={plans}
          gateways={gateways}
          token={token}
          defaultPhone={user?.phone}
          initialPlanId={preselectedPlanId}
          onRequireAuth={() => setShowAuthModal(true)}
          onActivated={(sub) => {
            if (user) setUser({ ...user, subscription: sub });
            if (token) loadAccount(token);
          }}
          onClose={() => setShowSubModal(false)}
        />
      )}

      {showAdModal && (
        <AdBookingModal
          weeklyPriceUgx={bannerSettings.weeklyAdPriceUgx}
          supportPhone={settings?.supportPhone || '+256 776 043 203'}
          secondarySupportPhone={settings?.secondarySupportPhone || '+256 779 818 746'}
          supportEmail={settings?.supportEmail || 'vjemmaoffical22000@gmail.com'}
          onClose={() => setShowAdModal(false)}
          onOpenPolicy={() => {
            setShowAdModal(false);
            navigate({ view: 'legal', slug: 'advertising-promotional-policy' }, '/legal/advertising-promotional-policy');
          }}
        />
      )}

      <CookieConsentBanner
        openSignal={cookieOpenSignal}
        onOpenCookiePolicy={() => navigate({ view: 'legal', slug: 'cookie-policy' }, '/legal/cookie-policy')}
      />
      <OfflineIndicator />
    </div>
  );
}
