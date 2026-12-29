import { useState } from 'react';
import { Film } from 'lucide-react';
import type { Movie } from '../types';

interface MoviePosterProps {
  movie: Movie;
  className?: string;
  showTitleOverlay?: boolean;
}

export function MoviePoster({ movie, className = '', showTitleOverlay = false }: MoviePosterProps) {
  const [imgError, setImgError] = useState(false);
  const [c1, c2, c3] = movie.posterPalette || ['#4C1D95', '#160B2C', '#D4AF37'];
  const showFallback = !movie.posterUrl || imgError;

  return (
    <div
      className={`relative aspect-[2/3] w-full overflow-hidden rounded-xl bg-[#1A0D35] ${className}`}
    >
      {!showFallback ? (
        <img
          src={movie.posterUrl}
          alt={movie.title}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="h-full w-full object-cover object-center transition-transform duration-300 group-hover:scale-105"
        />
      ) : (
        <div
          className="relative flex h-full w-full flex-col justify-between p-4 text-left"
          style={{
            background: `linear-gradient(155deg, ${c1} 0%, ${c2} 72%, #0D061A 100%)`,
          }}
        >
          <div className="flex items-center justify-between text-[11px] font-medium text-[#DDD6FE]/80">
            <span>{movie.releaseYear}</span>
            <span>{movie.sourceFormat}</span>
          </div>

          <div className="my-auto flex flex-col items-start gap-2.5">
            <div
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-white/15 bg-black/25"
              style={{ color: c3 }}
            >
              <Film className="h-5 w-5" />
            </div>
            <h4 className="font-display text-lg font-bold leading-tight text-white">
              {movie.title}
            </h4>
            <p className="text-xs text-[#C4B5FD] line-clamp-2">{movie.country}</p>
          </div>

          <div className="flex items-center justify-between border-t border-white/10 pt-2 text-[11px] text-[#E5C158]">
            <span className="truncate">VJ Emma Luo</span>
            <span>{movie.videoQuality}</span>
          </div>
        </div>
      )}

      {/* Subtle bottom scrim when overlay requested */}
      {showTitleOverlay && !showFallback && (
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#0D061A]/90 via-[#0D061A]/40 to-transparent p-3 pt-10">
          <p className="font-display text-sm font-semibold leading-snug text-white line-clamp-2">
            {movie.title}
          </p>
        </div>
      )}
    </div>
  );
}
