import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Megaphone, Tv } from 'lucide-react';
import type { BannerCarouselSettings, PromotionalBanner } from '../types';
import { formatUgx } from '../utils/kampala';
import { PWAInstallButton } from './PWAInstallButton';

interface PromotionalBannerProps {
  banners: PromotionalBanner[];
  settings: BannerCarouselSettings;
  onNavigateInternal: (path: string) => void;
  onOpenAdvertise: () => void;
  onOpenFormatPlayer: () => void;
}

const HEIGHT_CLASSES: Record<BannerCarouselSettings['heightPreset'], string> = {
  standard: 'h-[260px] sm:h-[360px] lg:h-[430px]',
  large: 'h-[300px] sm:h-[430px] lg:h-[520px]',
  cinema: 'h-[340px] sm:h-[490px] lg:h-[590px]',
};

export function PromotionalBanner({
  banners,
  settings,
  onNavigateInternal,
  onOpenAdvertise,
  onOpenFormatPlayer,
}: PromotionalBannerProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isMobile, setIsMobile] = useState(
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)');
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (activeIndex >= banners.length) setActiveIndex(0);
  }, [banners.length, activeIndex]);

  useEffect(() => {
    if (!settings.autoSlide || isPaused || banners.length <= 1) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const activeBanner = banners[activeIndex];
    const intervalSec = Math.max(3, activeBanner?.durationSeconds || settings.slideIntervalSeconds || 6);
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % banners.length);
    }, intervalSec * 1000);
    return () => window.clearInterval(timer);
  }, [settings.autoSlide, settings.slideIntervalSeconds, isPaused, banners, activeIndex]);

  const goPrev = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (banners.length <= 1) return;
    setActiveIndex((prev) => (prev - 1 + banners.length) % banners.length);
  };

  const goNext = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (banners.length <= 1) return;
    setActiveIndex((prev) => (prev + 1) % banners.length);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    setIsPaused(true);
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const startX = touchStartX.current;
    touchStartX.current = null;
    if (startX !== null && banners.length > 1) {
      const endX = e.changedTouches[0]?.clientX ?? startX;
      const diff = startX - endX;
      if (diff > 45) goNext();
      else if (diff < -45) goPrev();
    }
    window.setTimeout(() => setIsPaused(false), 1800);
  };

  const handleBannerClick = (banner: PromotionalBanner) => {
    fetch(`/api/banners/${encodeURIComponent(banner.id)}/click`, { method: 'POST' }).catch(() => {});
    const dest = (banner.destinationUrl || '').trim();
    if (!dest) return;
    if (dest.startsWith('#')) {
      document.getElementById(dest.slice(1))?.scrollIntoView({ behavior: 'smooth' });
      return;
    }
    if (dest.startsWith('/')) {
      onNavigateInternal(dest);
      return;
    }
    if (/^https?:\/\//i.test(dest)) {
      window.open(dest, '_blank', 'noopener,noreferrer');
    }
  };

  const heightCls = HEIGHT_CLASSES[settings.heightPreset] || HEIGHT_CLASSES.large;

  return (
    <section
      className="relative w-full overflow-hidden border-b border-[#A78BFA]/20 bg-[#0D061A]"
      aria-label="Promotional Banners"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      {banners.length === 0 ? (
        <div className={`mx-auto flex max-w-7xl flex-col items-center justify-center px-4 text-center ${heightCls}`}>
          <img
            src="/assets/aistudio/VJ_EMMA_c90328c3.png"
            alt="VJ Emma True Light Production"
            className="h-24 w-24 object-contain"
          />
          <p className="mt-4 font-display text-xl font-bold text-white">Promotional Banner Space Available</p>
          <p className="mt-1 text-xs text-[#C4B5FD]">
            Advertise your business or event here from {formatUgx(settings.weeklyAdPriceUgx)} per week.
          </p>
        </div>
      ) : (
        <div
          className={`relative w-full overflow-hidden ${heightCls}`}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
        >
          {settings.transition === 'slide' ? (
            <div
              className="flex h-full w-full transition-transform duration-700 ease-out"
              style={{ transform: `translateX(-${activeIndex * 100}%)` }}
            >
              {banners.map((banner) => {
                const imgSrc =
                  isMobile && banner.mobileImageUrl ? banner.mobileImageUrl : banner.desktopImageUrl;
                const mode = banner.displayMode || settings.defaultDisplayMode || 'contain';
                const bg = banner.backgroundStyle || settings.defaultBackgroundStyle || 'blur';
                return (
                  <div
                    key={banner.id}
                    onClick={() => handleBannerClick(banner)}
                    role={banner.destinationUrl ? 'button' : undefined}
                    tabIndex={banner.destinationUrl ? 0 : undefined}
                    onKeyDown={(e) => {
                      if (banner.destinationUrl && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        handleBannerClick(banner);
                      }
                    }}
                    aria-label={banner.title}
                    className={`relative h-full w-full shrink-0 overflow-hidden ${
                      banner.destinationUrl ? 'cursor-pointer' : ''
                    } ${
                      bg === 'solid_purple'
                        ? 'bg-[#281450]'
                        : bg === 'solid_dark'
                        ? 'bg-[#090412]'
                        : 'bg-[#120726]'
                    }`}
                  >
                    {/* Matching blurred backdrop prevents empty harsh bars while preserving full uncropped image */}
                    {bg === 'blur' && mode !== 'cover' && (
                      <img
                        src={imgSrc}
                        alt=""
                        aria-hidden="true"
                        referrerPolicy="no-referrer"
                        className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-35 blur-2xl"
                      />
                    )}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#0D061A]/20 via-transparent to-[#0D061A]/35"
                    />
                    <img
                      src={imgSrc}
                      alt={banner.title}
                      referrerPolicy="no-referrer"
                      className={`relative z-10 h-full w-full select-none ${
                        mode === 'cover' || mode === 'custom' ? 'object-cover' : 'object-contain'
                      }`}
                      style={
                        mode === 'custom'
                          ? { objectPosition: `${banner.positionX ?? 50}% ${banner.positionY ?? 50}%` }
                          : { objectPosition: 'center center' }
                      }
                    />
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="relative h-full w-full">
              {banners.map((banner, idx) => {
                const isCurrent = idx === activeIndex;
                const imgSrc =
                  isMobile && banner.mobileImageUrl ? banner.mobileImageUrl : banner.desktopImageUrl;
                const mode = banner.displayMode || settings.defaultDisplayMode || 'contain';
                const bg = banner.backgroundStyle || settings.defaultBackgroundStyle || 'blur';
                return (
                  <div
                    key={banner.id}
                    onClick={() => isCurrent && handleBannerClick(banner)}
                    role={isCurrent && banner.destinationUrl ? 'button' : undefined}
                    tabIndex={isCurrent && banner.destinationUrl ? 0 : undefined}
                    onKeyDown={(e) => {
                      if (isCurrent && banner.destinationUrl && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        handleBannerClick(banner);
                      }
                    }}
                    aria-hidden={!isCurrent}
                    aria-label={banner.title}
                    className={`absolute inset-0 h-full w-full overflow-hidden transition-opacity duration-700 ${
                      isCurrent ? 'z-10 opacity-100' : 'pointer-events-none z-0 opacity-0'
                    } ${banner.destinationUrl && isCurrent ? 'cursor-pointer' : ''} ${
                      bg === 'solid_purple'
                        ? 'bg-[#281450]'
                        : bg === 'solid_dark'
                        ? 'bg-[#090412]'
                        : 'bg-[#120726]'
                    }`}
                  >
                    {bg === 'blur' && mode !== 'cover' && (
                      <img
                        src={imgSrc}
                        alt=""
                        aria-hidden="true"
                        referrerPolicy="no-referrer"
                        className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-35 blur-2xl"
                      />
                    )}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#0D061A]/20 via-transparent to-[#0D061A]/35"
                    />
                    <img
                      src={imgSrc}
                      alt={banner.title}
                      referrerPolicy="no-referrer"
                      className={`relative z-10 h-full w-full select-none ${
                        mode === 'cover' || mode === 'custom' ? 'object-cover' : 'object-contain'
                      }`}
                      style={
                        mode === 'custom'
                          ? { objectPosition: `${banner.positionX ?? 50}% ${banner.positionY ?? 50}%` }
                          : { objectPosition: 'center center' }
                      }
                    />
                  </div>
                );
              })}
            </div>
          )}

          {/* Previous / Next Arrows */}
          {settings.showArrows && banners.length > 1 && (
            <>
              <button
                type="button"
                onClick={goPrev}
                aria-label="Previous promotional banner"
                className="absolute left-3 top-1/2 z-20 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-[#A78BFA]/35 bg-[#0D061A]/75 text-white backdrop-blur-md transition hover:border-[#E5C158] hover:bg-[#7C3AED] sm:left-5"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={goNext}
                aria-label="Next promotional banner"
                className="absolute right-3 top-1/2 z-20 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-[#A78BFA]/35 bg-[#0D061A]/75 text-white backdrop-blur-md transition hover:border-[#E5C158] hover:bg-[#7C3AED] sm:right-5"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </>
          )}

          {/* Pagination Dots */}
          {settings.showDots && banners.length > 1 && (
            <div className="absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full bg-[#0D061A]/65 px-3 py-1.5 backdrop-blur-sm">
              {banners.map((b, idx) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveIndex(idx);
                  }}
                  aria-label={`Show banner ${idx + 1}: ${b.title}`}
                  className={`h-2 rounded-full transition-all ${
                    idx === activeIndex ? 'w-7 bg-[#E5C158]' : 'w-2 bg-white/45 hover:bg-white/80'
                  }`}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Clean non-overlay utility strip BELOW the banner image — keeps artwork 100% unobstructed */}
      <div className="border-t border-[#A78BFA]/15 bg-[#120726]/95">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          <button
            type="button"
            onClick={onOpenAdvertise}
            className="inline-flex items-center gap-2 rounded-lg border border-[#D4AF37]/45 bg-[#2A1052] px-3.5 py-1.5 text-xs font-semibold text-[#F3D98B] transition hover:border-[#E5C158] hover:bg-[#3B0764]"
          >
            <Megaphone className="h-3.5 w-3.5 text-[#E5C158]" />
            <span>Advertise Here · {formatUgx(settings.weeklyAdPriceUgx)}/week</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenFormatPlayer}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#A78BFA]/30 bg-[#160B2C] px-3 py-1.5 text-xs font-medium text-[#DDD6FE] transition hover:bg-[#281450] hover:text-white"
            >
              <Tv className="h-3.5 w-3.5 text-[#E5C158]" />
              Any-Format Player
            </button>
            <PWAInstallButton compact={true} />
          </div>
        </div>
      </div>
    </section>
  );
}
