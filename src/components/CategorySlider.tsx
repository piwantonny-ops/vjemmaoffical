import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Category } from '../types';

interface CategorySliderProps {
  categories: Category[];
  activeCategory: string;
  onSelectCategory: (slug: string) => void;
}

export function CategorySlider({
  categories,
  activeCategory,
  onSelectCategory,
}: CategorySliderProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const activeBtnRef = useRef<HTMLButtonElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const dragState = useRef<{ active: boolean; startX: number; scrollLeft: number; moved: boolean }>({
    active: false,
    startX: 0,
    scrollLeft: 0,
    moved: false,
  });

  const updateScrollBounds = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(maxScroll > 2 && el.scrollLeft < maxScroll - 2);
  }, []);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    updateScrollBounds();

    const onScroll = () => updateScrollBounds();
    el.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', updateScrollBounds);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => updateScrollBounds());
      observer.observe(el);
    }

    // Re-check once fonts/layout settle
    const raf = window.requestAnimationFrame(updateScrollBounds);
    const t = window.setTimeout(updateScrollBounds, 250);

    return () => {
      el.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', updateScrollBounds);
      observer?.disconnect();
      window.cancelAnimationFrame(raf);
      window.clearTimeout(t);
    };
  }, [categories.length, updateScrollBounds]);

  // Smoothly center the selected category button inside the slider only (never scrolls the whole page horizontally)
  useEffect(() => {
    const el = scrollerRef.current;
    const btn = activeBtnRef.current;
    if (!el || !btn) return;
    const btnLeft = btn.offsetLeft;
    const btnRight = btnLeft + btn.offsetWidth;
    const viewLeft = el.scrollLeft;
    const viewRight = viewLeft + el.clientWidth;

    if (btnLeft < viewLeft + 12 || btnRight > viewRight - 12) {
      const targetLeft = Math.max(0, btnLeft - el.clientWidth / 2 + btn.offsetWidth / 2);
      el.scrollTo({ left: targetLeft, behavior: 'smooth' });
    }
  }, [activeCategory]);

  const scrollByStep = (direction: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const step = Math.max(220, Math.round(el.clientWidth * 0.72));
    el.scrollBy({ left: direction * step, behavior: 'smooth' });
  };

  // Optional mouse drag-to-scroll on desktop without interfering with mobile native touch swipe
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || !scrollerRef.current) return;
    dragState.current = {
      active: true,
      startX: e.clientX,
      scrollLeft: scrollerRef.current.scrollLeft,
      moved: false,
    };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragState.current.active || !scrollerRef.current) return;
    const dx = e.clientX - dragState.current.startX;
    if (Math.abs(dx) > 5) dragState.current.moved = true;
    scrollerRef.current.scrollLeft = dragState.current.scrollLeft - dx;
  };

  const onPointerUp = () => {
    dragState.current.active = false;
    setTimeout(() => {
      dragState.current.moved = false;
    }, 0);
  };

  const handleSelect = (slug: string) => {
    if (dragState.current.moved) return;
    onSelectCategory(slug);
  };

  const showControls = canScrollLeft || canScrollRight;

  return (
    <div className="relative mb-6 w-full min-w-0 max-w-full" role="region" aria-label="Movie categories">
      <div className="flex w-full min-w-0 items-center gap-2">
        {/* Desktop Previous Arrow */}
        <button
          type="button"
          onClick={() => scrollByStep(-1)}
          disabled={!canScrollLeft}
          aria-label="Scroll categories left"
          className={`hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors sm:flex ${
            canScrollLeft
              ? 'border-[#A78BFA]/35 bg-[#1D0F3A] text-white hover:border-[#E5C158] hover:bg-[#7C3AED] cursor-pointer'
              : 'border-[#A78BFA]/10 bg-[#140A29]/60 text-[#64748B] opacity-40 cursor-not-allowed'
          } ${showControls ? '' : 'sm:hidden'}`}
        >
          <ChevronLeft className="h-4 w-4" />
        </button>

        {/* Scrollable Category Track */}
        <div className="relative min-w-0 flex-1 overflow-hidden">
          {canScrollLeft && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-0 z-10 w-6 bg-gradient-to-r from-[#0D061A] to-transparent"
            />
          )}
          {canScrollRight && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 z-10 w-6 bg-gradient-to-l from-[#0D061A] to-transparent"
            />
          )}
          <div
            ref={scrollerRef}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerLeave={onPointerUp}
            className="no-scrollbar flex w-full min-w-0 touch-pan-x select-none items-center gap-2 overflow-x-auto overscroll-x-contain py-1 scroll-smooth"
            style={{ WebkitOverflowScrolling: 'touch' }}
          >
            <button
              ref={activeCategory === 'all' ? activeBtnRef : null}
              type="button"
              onClick={() => handleSelect('all')}
              aria-pressed={activeCategory === 'all'}
              className={`shrink-0 whitespace-nowrap rounded-xl px-4 py-2 text-xs font-semibold transition-all cursor-pointer ${
                activeCategory === 'all'
                  ? 'bg-[#7C3AED] text-white ring-1 ring-[#E5C158]/60 shadow-lg shadow-purple-900/40'
                  : 'border border-[#A78BFA]/20 bg-[#160B2C] text-[#C4B5FD] hover:border-[#A78BFA]/45 hover:bg-[#281450] hover:text-white'
              }`}
            >
              All Categories
            </button>
            {categories.map((cat) => {
              const isSelected = activeCategory === cat.slug;
              return (
                <button
                  key={cat.id}
                  ref={isSelected ? activeBtnRef : null}
                  type="button"
                  onClick={() => handleSelect(cat.slug)}
                  aria-pressed={isSelected}
                  className={`shrink-0 whitespace-nowrap rounded-xl px-4 py-2 text-xs font-semibold transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-[#7C3AED] text-white ring-1 ring-[#E5C158]/60 shadow-lg shadow-purple-900/40'
                      : 'border border-[#A78BFA]/20 bg-[#160B2C] text-[#C4B5FD] hover:border-[#A78BFA]/45 hover:bg-[#281450] hover:text-white'
                  }`}
                >
                  {cat.name}
                </button>
              );
            })}
          </div>
        </div>

        {/* Desktop Next Arrow */}
        <button
          type="button"
          onClick={() => scrollByStep(1)}
          disabled={!canScrollRight}
          aria-label="Scroll categories right"
          className={`hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors sm:flex ${
            canScrollRight
              ? 'border-[#A78BFA]/35 bg-[#1D0F3A] text-white hover:border-[#E5C158] hover:bg-[#7C3AED] cursor-pointer'
              : 'border-[#A78BFA]/10 bg-[#140A29]/60 text-[#64748B] opacity-40 cursor-not-allowed'
          } ${showControls ? '' : 'sm:hidden'}`}
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
