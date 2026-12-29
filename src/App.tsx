import { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Crown,
  Info,
  Play,
  Search,
  Tv,
} from 'lucide-react';
import type {
  Advertisement,
  Category,
  Movie,
  MovieRequest,
  NotificationItem,
  PaymentGatewayConfig,
  PaymentRecord,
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

type AppRoute =
  | { view: 'home' }
  | { view: 'movie'; slug: string }
  | { view: 'account' }
  | { view: 'admin' };

function parseLocation(): AppRoute {
  const path = window.location.pathname;
  if (path === '/admin' || path.startsWith('/admin/')) return { view: 'admin' };
  if (path === '/account') return { view: 'account' };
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
  const [heroIdx, setHeroIdx] = useState(0);
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'movie' | 'series'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showSubModal, setShowSubModal] = useState(false);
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

  const featuredMovies = useMemo(
    () => movies.filter((m) => m.isFeatured).slice(0, 4),
    [movies]
  );

  useEffect(() => {
    if (featuredMovies.length <= 1 || route.view !== 'home') return;
    const timer = setInterval(() => {
      setHeroIdx((i) => (i + 1) % featuredMovies.length);
    }, 7500);
    return () => clearInterval(timer);
  }, [featuredMovies.length, route.view]);

  const filteredMovies = useMemo(() => {
    return movies.filter((m) => {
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
  }, [movies, typeFilter, activeCategory, searchQuery]);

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

  const activeHero = featuredMovies[heroIdx] || movies[0];
  const currentMovie =
    route.view === 'movie'
      ? movies.find((m) => m.slug === route.slug || m.id === route.slug) || movies[0]
      : null;

  return (
    <div className="min-h-screen bg-[#0D061A] text-[#F8FAFC]">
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
              onClick={() => {
                navigate({ view: 'home' }, '/');
                setTimeout(() => document.getElementById('plans')?.scrollIntoView({ behavior: 'smooth' }), 60);
              }}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Plans
            </button>
            <button
              onClick={() => {
                navigate({ view: 'home' }, '/');
                setTimeout(() => document.getElementById('channels')?.scrollIntoView({ behavior: 'smooth' }), 60);
              }}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Channels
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
          {/* Featured Cinematic Hero Slider */}
          {activeHero && (
            <section className="relative overflow-hidden border-b border-[#A78BFA]/15">
              <div className="relative min-h-[460px] w-full sm:min-h-[540px]">
                <img
                  src={activeHero.bannerUrl || activeHero.posterUrl || '/src/assets/images/hero_luo_epic_1798572404740.jpg'}
                  alt={activeHero.title}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 h-full w-full object-cover object-center"
                />
                {/* Deep royal-purple gradient scrim preserving brand identity & WCAG AA readability */}
                <div className="absolute inset-0 bg-gradient-to-r from-[#0D061A]/95 via-[#1D0B3B]/80 to-[#2E1065]/35" />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0D061A] via-transparent to-transparent" />

                <div className="relative mx-auto flex min-h-[460px] max-w-7xl flex-col justify-end px-4 pb-12 pt-16 sm:min-h-[540px] sm:px-6 sm:pb-16">
                  <div className="max-w-2xl">
                    <p className="text-xs font-semibold text-[#E5C158]">
                      The Pride of Luo · {activeHero.language} · {activeHero.releaseYear} · {formatDuration(activeHero.durationMinutes)}
                    </p>
                    <h1 className="mt-2 font-display text-4xl font-extrabold leading-[1.08] tracking-tight text-white [text-wrap:balance] sm:text-5xl lg:text-6xl">
                      {activeHero.title}
                    </h1>
                    <p className="mt-4 max-w-xl text-sm leading-relaxed text-[#DDD6FE] sm:text-base">
                      {activeHero.description}
                    </p>

                    <div className="mt-6 flex flex-wrap items-center gap-3">
                      <button
                        onClick={() => navigate({ view: 'movie', slug: activeHero.slug }, `/movie/${activeHero.slug}`)}
                        className="flex items-center gap-2 rounded-xl bg-[#7C3AED] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#6D28D9]"
                      >
                        <Play className="h-4 w-4" />
                        Watch Now
                      </button>
                      <button
                        onClick={() => {
                          setShowFormatLab(true);
                          setTimeout(() => document.getElementById('format-lab')?.scrollIntoView({ behavior: 'smooth' }), 60);
                        }}
                        className="flex items-center gap-2 rounded-xl border border-[#A78BFA]/40 bg-[#160B2C]/80 px-5 py-3 text-sm font-medium text-white backdrop-blur-sm hover:bg-[#281450]"
                      >
                        <Tv className="h-4 w-4 text-[#E5C158]" />
                        Any-Format Player
                      </button>
                      <button
                        onClick={() => navigate({ view: 'movie', slug: activeHero.slug }, `/movie/${activeHero.slug}`)}
                        className="flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-medium text-[#DDD6FE] hover:text-white"
                      >
                        <Info className="h-4 w-4" />
                        Details
                      </button>
                    </div>
                  </div>

                  {/* Hero slide switcher */}
                  {featuredMovies.length > 1 && (
                    <div className="mt-8 flex items-center gap-3">
                      <button
                        onClick={() => setHeroIdx((i) => (i - 1 + featuredMovies.length) % featuredMovies.length)}
                        aria-label="Previous featured movie"
                        className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#160B2C]/80 text-white hover:bg-[#7C3AED]"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <div className="flex items-center gap-1.5">
                        {featuredMovies.map((m, i) => (
                          <button
                            key={m.id}
                            aria-label={`Show ${m.title}`}
                            onClick={() => setHeroIdx(i)}
                            className={`h-1.5 rounded-full transition-all ${
                              i === heroIdx ? 'w-7 bg-[#E5C158]' : 'w-2 bg-white/35 hover:bg-white/60'
                            }`}
                          />
                        ))}
                      </div>
                      <button
                        onClick={() => setHeroIdx((i) => (i + 1) % featuredMovies.length)}
                        aria-label="Next featured movie"
                        className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#160B2C]/80 text-white hover:bg-[#7C3AED]"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}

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
              <div className="relative w-full md:w-80">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#A78BFA]" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search movies, dramas, Luo..."
                  className="w-full rounded-xl border border-[#A78BFA]/25 bg-[#160B2C] py-2.5 pl-9 pr-3 text-sm text-white placeholder-[#94A3B8] focus:border-[#7C3AED] focus:outline-none"
                />
              </div>
            </div>

            {/* Interactive category buttons */}
            <div className="no-scrollbar mb-6 flex items-center gap-2 overflow-x-auto pb-2">
              <button
                onClick={() => setActiveCategory('all')}
                className={`rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activeCategory === 'all' ? 'bg-[#7C3AED] text-white' : 'bg-[#160B2C] text-[#C4B5FD] hover:bg-[#281450]'
                }`}
              >
                All Categories
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  onClick={() => setActiveCategory(cat.slug)}
                  className={`rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    activeCategory === cat.slug ? 'bg-[#7C3AED] text-white' : 'bg-[#160B2C] text-[#C4B5FD] hover:bg-[#281450]'
                  }`}
                >
                  {cat.name}
                </button>
              ))}
            </div>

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

          {/* Official Social Platforms Hub */}
          <div id="channels">
            {settings?.socialLinks && <SocialChannelsSection links={settings.socialLinks} />}
          </div>
        </main>
      )}

      {/* Quiet Footer (zero /admin link) */}
      <footer className="mt-12 border-t border-[#A78BFA]/15 bg-[#0A0414] py-10">
        <div className="mx-auto flex max-w-7xl flex-col justify-between gap-6 px-4 sm:flex-row sm:items-center sm:px-6">
          <div className="flex items-center gap-3.5">
            <img
              src="/assets/aistudio/VJ_EMMA_c90328c3.png"
              alt="VJ Emma True Light Production"
              className="h-12 w-12 shrink-0 object-contain"
            />
            <div>
              <p className="font-display text-base font-bold text-white">
                VJ Emma True Light Production <span className="text-[#E5C158]">– The Pride of Luo</span>
              </p>
              <p className="mt-1 text-xs text-[#94A3B8]">
                {settings?.domain || 'https://vjemma.site'} · WhatsApp / Call: {settings?.supportPhone || '0776043203'} · Payments powered by IntesaPay &amp; GoSentePay
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-4 text-xs text-[#C4B5FD]">
            <a href={`mailto:${settings?.supportEmail || 'support@vjemma.site'}`} className="hover:text-white">
              Support
            </a>
            <button onClick={() => setShowSubModal(true)} className="hover:text-white">
              Subscriptions
            </button>
            <a href="/sitemap.xml" className="hover:text-white">
              Sitemap
            </a>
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
    </div>
  );
}
