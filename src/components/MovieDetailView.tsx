import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Download,
  Flag,
  Heart,
  Lock,
  Play,
  Share2,
  Tv,
} from 'lucide-react';
import type { CommentItem, Episode, Movie, UserProfile } from '../types';
import { formatDuration, formatKampalaDateTime } from '../utils/kampala';
import { MoviePoster } from './MoviePoster';
import { VideoPlayer } from './VideoPlayer';
import { ShareMovieModal } from './SocialPlatforms';

interface MovieDetailViewProps {
  movie: Movie;
  relatedMovies: Movie[];
  domain: string;
  user: UserProfile | null;
  token: string | null;
  isLiked: boolean;
  isSaved: boolean;
  resumePosition: number;
  onBack: () => void;
  onSelectMovie: (movie: Movie) => void;
  onRequireAuth: () => void;
  onOpenSubscribe: () => void;
  onToggleLike: (movieId: string) => void;
  onToggleWatchlist: (movieId: string) => void;
  onSaveProgress: (movieId: string, position: number, duration: number, episodeId?: string) => void;
}

export function MovieDetailView({
  movie,
  relatedMovies,
  domain,
  user,
  token,
  isLiked,
  isSaved,
  resumePosition,
  onBack,
  onSelectMovie,
  onRequireAuth,
  onOpenSubscribe,
  onToggleLike,
  onToggleWatchlist,
  onSaveProgress,
}: MovieDetailViewProps) {
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [commentText, setCommentText] = useState('');
  const [shareOpen, setShareOpen] = useState(false);
  const [sharesCount, setSharesCount] = useState(movie.sharesCount);
  const [activeEpisode, setActiveEpisode] = useState<Episode | null>(movie.episodes?.[0] || null);
  const [playMode, setPlayMode] = useState<'none' | 'movie' | 'trailer' | 'universal_demo'>('none');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [commentBusy, setCommentBusy] = useState(false);

  useEffect(() => {
    setSharesCount(movie.sharesCount);
    setActiveEpisode(movie.episodes?.[0] || null);
    setPlayMode('none');
    setStatusMessage(null);

    fetch(`/api/movies/${encodeURIComponent(movie.slug)}`)
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data.comments)) setComments(data.comments);
      })
      .catch(() => {});
  }, [movie.id, movie.slug, movie.sharesCount, movie.episodes]);

  const handleWatch = async (ep?: Episode) => {
    if (ep) setActiveEpisode(ep);
    if (!token || !user) {
      onRequireAuth();
      return;
    }
    const res = await fetch('/api/stream/authorize', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ movieId: movie.id, episodeId: ep?.id || activeEpisode?.id, action: 'stream' }),
    });
    const data = await res.json();
    if (res.status === 402) {
      setStatusMessage(data.error);
      onOpenSubscribe();
      return;
    }
    if (!res.ok) {
      setStatusMessage(data.error || 'Unable to authorize playback.');
      return;
    }
    setStatusMessage(null);
    setPlayMode('movie');
  };

  const handleDownload = async () => {
    if (!token || !user) {
      onRequireAuth();
      return;
    }
    const res = await fetch('/api/stream/authorize', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ movieId: movie.id, episodeId: activeEpisode?.id, action: 'download' }),
    });
    const data = await res.json();
    if (res.status === 402) {
      onOpenSubscribe();
      return;
    }
    setStatusMessage(data.downloadNotice || data.error || 'Download authorized.');
  };

  const submitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) {
      onRequireAuth();
      return;
    }
    if (!commentText.trim()) return;
    setCommentBusy(true);
    try {
      const res = await fetch(`/api/movies/${movie.id}/comments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ body: commentText.trim() }),
      });
      const data = await res.json();
      if (res.ok && data.comment) {
        setComments((prev) => [data.comment, ...prev]);
        setCommentText('');
      }
    } finally {
      setCommentBusy(false);
    }
  };

  const reportComment = async (commentId: string) => {
    if (!token) {
      onRequireAuth();
      return;
    }
    await fetch(`/api/comments/${commentId}/report`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ reason: 'Reported as inappropriate by viewer' }),
    });
    setStatusMessage('Comment reported for administrator review.');
  };

  const activeRenditions =
    playMode === 'trailer' && movie.trailerUrl
      ? [{ quality: 'Auto' as const, format: 'YOUTUBE' as const, url: movie.trailerUrl }]
      : activeEpisode?.renditions || movie.renditions;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <button
        onClick={onBack}
        className="mb-6 inline-flex items-center gap-2 text-sm font-medium text-[#C4B5FD] hover:text-white"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Catalog
      </button>

      {/* Player stage when active */}
      {playMode !== 'none' && (
        <div className="mb-8">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="font-display text-sm font-semibold text-[#E5C158]">
              {playMode === 'trailer'
                ? `Official Trailer · ${movie.title}`
                : playMode === 'universal_demo'
                ? `Multi-Format Player Preview · ${movie.title}`
                : `${movie.title}${activeEpisode ? ` — S${activeEpisode.seasonNumber} E${activeEpisode.episodeNumber}: ${activeEpisode.title}` : ''}`}
            </p>
            <button
              onClick={() => setPlayMode('none')}
              className="text-xs text-[#C4B5FD] hover:text-white"
            >
              Close Player
            </button>
          </div>
          <VideoPlayer
            title={movie.title}
            renditions={activeRenditions}
            poster={movie.bannerUrl || movie.posterUrl}
            subtitles={movie.subtitles}
            initialPosition={playMode === 'movie' ? resumePosition : 0}
            onProgress={(pos, dur) => {
              if (playMode === 'movie' && token) {
                onSaveProgress(movie.id, pos, dur, activeEpisode?.id);
              }
            }}
          />
        </div>
      )}

      {/* Hero Info Grid */}
      <div className="grid grid-cols-1 gap-8 md:grid-cols-[240px_1fr] lg:grid-cols-[280px_1fr]">
        <div className="mx-auto w-full max-w-[260px] md:mx-0">
          <MoviePoster movie={movie} className="shadow-2xl ring-1 ring-[#A78BFA]/20" />
        </div>

        <div className="flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#E5C158]">
              <span>{movie.language}</span>
              <span aria-hidden="true">·</span>
              <span>{movie.releaseYear}</span>
              <span aria-hidden="true">·</span>
              <span>{movie.country}</span>
              <span aria-hidden="true">·</span>
              <span>{formatDuration(movie.durationMinutes)}</span>
              <span aria-hidden="true">·</span>
              <span>{movie.videoQuality}</span>
              <span aria-hidden="true">·</span>
              <span>{movie.sourceFormat}</span>
            </div>

            <h1 className="mt-2 font-display text-3xl font-bold leading-tight text-white sm:text-4xl">
              {movie.title}
            </h1>

            <p className="mt-4 max-w-3xl text-sm leading-relaxed text-[#DDD6FE] sm:text-base">
              {movie.description}
            </p>

            <div className="mt-5 grid grid-cols-1 gap-3 text-xs text-[#CBD5E1] sm:grid-cols-2">
              <div>
                <span className="text-[#A78BFA]">Director: </span>
                <span className="text-white">{movie.director}</span>
              </div>
              <div>
                <span className="text-[#A78BFA]">Cast: </span>
                <span className="text-white">{movie.actors.join(', ') || 'VJ Emma Ensemble'}</span>
              </div>
              <div>
                <span className="text-[#A78BFA]">Categories: </span>
                <span className="text-white capitalize">{movie.categories.map((c) => c.replace(/-/g, ' ')).join(', ')}</span>
              </div>
              <div>
                <span className="text-[#A78BFA]">Engagement: </span>
                <span className="tabular-nums text-white">
                  {movie.viewsCount.toLocaleString()} views · {movie.likesCount.toLocaleString()} likes · {sharesCount.toLocaleString()} shares
                </span>
              </div>
            </div>
          </div>

          <div className="mt-6 space-y-3">
            {statusMessage && (
              <div className="rounded-xl border border-[#D4AF37]/30 bg-[#241345] px-4 py-2.5 text-xs text-[#F3D98B]">
                {statusMessage}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                onClick={() => handleWatch()}
                className="flex items-center gap-2 rounded-xl bg-[#7C3AED] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#6D28D9]"
              >
                {user?.subscription ? <Play className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
                {resumePosition > 10 ? 'Continue Watching' : 'Watch Movie'}
              </button>

              <button
                onClick={() => setPlayMode('universal_demo')}
                className="flex items-center gap-2 rounded-xl border border-[#A78BFA]/35 bg-[#211142] px-4 py-3 text-sm font-medium text-white hover:bg-[#281450]"
              >
                <Tv className="h-4 w-4 text-[#E5C158]" />
                Preview Player
              </button>

              {movie.trailerUrl && (
                <button
                  onClick={() => setPlayMode('trailer')}
                  className="rounded-xl border border-[#A78BFA]/25 px-4 py-3 text-sm font-medium text-[#DDD6FE] hover:bg-[#211142]"
                >
                  YouTube Trailer
                </button>
              )}

              <button
                onClick={handleDownload}
                className="flex items-center gap-2 rounded-xl border border-[#D4AF37]/40 px-4 py-3 text-sm font-medium text-[#F3D98B] hover:bg-[#D4AF37]/10"
              >
                <Download className="h-4 w-4" />
                Download
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                onClick={() => (token ? onToggleLike(movie.id) : onRequireAuth())}
                className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
                  isLiked ? 'bg-[#7C3AED]/35 text-white' : 'bg-[#160B2C] text-[#C4B5FD] hover:bg-[#211142]'
                }`}
              >
                <Heart className={`h-4 w-4 ${isLiked ? 'fill-[#E5C158] text-[#E5C158]' : ''}`} />
                {isLiked ? 'Liked' : 'Like'} ({movie.likesCount.toLocaleString()})
              </button>

              <button
                onClick={() => (token ? onToggleWatchlist(movie.id) : onRequireAuth())}
                className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
                  isSaved ? 'bg-[#7C3AED]/35 text-white' : 'bg-[#160B2C] text-[#C4B5FD] hover:bg-[#211142]'
                }`}
              >
                <Bookmark className={`h-4 w-4 ${isSaved ? 'fill-[#E5C158] text-[#E5C158]' : ''}`} />
                {isSaved ? 'Saved' : 'Watchlist'}
              </button>

              <button
                onClick={() => setShareOpen(true)}
                className="flex items-center gap-1.5 rounded-lg bg-[#160B2C] px-3.5 py-2 text-xs font-medium text-[#C4B5FD] hover:bg-[#211142] hover:text-white"
              >
                <Share2 className="h-4 w-4 text-[#E5C158]" />
                Share ({sharesCount.toLocaleString()})
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Episodes list for series */}
      {movie.episodes && movie.episodes.length > 0 && (
        <section className="mt-10 border-t border-[#A78BFA]/15 pt-8">
          <h2 className="font-display text-xl font-bold text-white">Episodes</h2>
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
            {movie.episodes.map((ep) => (
              <button
                key={ep.id}
                onClick={() => handleWatch(ep)}
                className={`flex flex-col rounded-xl border p-4 text-left transition-colors ${
                  activeEpisode?.id === ep.id
                    ? 'border-[#7C3AED] bg-[#211142]'
                    : 'border-[#A78BFA]/20 bg-[#160B2C] hover:border-[#7C3AED]'
                }`}
              >
                <span className="text-xs text-[#E5C158]">
                  Season {ep.seasonNumber} · Episode {ep.episodeNumber} · {ep.durationMinutes}m
                </span>
                <span className="mt-1 font-display text-base font-semibold text-white">{ep.title}</span>
                <span className="mt-1 text-xs text-[#CBD5E1] line-clamp-2">{ep.description}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Comments Section */}
      <section className="mt-10 border-t border-[#A78BFA]/15 pt-8">
        <h2 className="font-display text-xl font-bold text-white">Viewer Comments ({comments.length})</h2>
        <form onSubmit={submitComment} className="mt-4 flex flex-col gap-2 sm:flex-row">
          <input
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            placeholder={token ? 'Share your thoughts about this movie...' : 'Sign in to leave a comment...'}
            className="flex-1 rounded-xl border border-[#A78BFA]/25 bg-[#160B2C] px-4 py-3 text-sm text-white placeholder-[#94A3B8] focus:border-[#7C3AED] focus:outline-none"
          />
          <button
            type="submit"
            disabled={commentBusy}
            className="rounded-xl bg-[#7C3AED] px-5 py-3 text-sm font-semibold text-white hover:bg-[#6D28D9] whitespace-nowrap shrink-0"
          >
            {commentBusy ? 'Posting...' : 'Post Comment'}
          </button>
        </form>

        <div className="mt-5 space-y-3">
          {comments.map((c) => (
            <div key={c.id} className="rounded-xl border border-[#A78BFA]/15 bg-[#160B2C] p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-white">{c.userName}</span>
                <div className="flex items-center gap-3">
                  <span className="text-[11px] text-[#94A3B8]">{formatKampalaDateTime(c.createdAt)}</span>
                  <button
                    onClick={() => reportComment(c.id)}
                    title="Report comment"
                    className="text-[#94A3B8] hover:text-amber-300"
                  >
                    <Flag className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <p className="mt-1.5 text-sm text-[#DDD6FE]">{c.body}</p>
            </div>
          ))}
          {comments.length === 0 && (
            <p className="text-sm text-[#94A3B8]">No comments yet. Be the first viewer to review this title.</p>
          )}
        </div>
      </section>

      {/* Related movies */}
      {relatedMovies.length > 0 && (
        <section className="mt-12 border-t border-[#A78BFA]/15 pt-8">
          <h2 className="mb-5 font-display text-xl font-bold text-white">Related Movies</h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            {relatedMovies.slice(0, 5).map((rel) => (
              <button
                key={rel.id}
                onClick={() => onSelectMovie(rel)}
                className="group text-left"
              >
                <MoviePoster movie={rel} />
                <p className="mt-2 truncate font-display text-sm font-semibold text-white group-hover:text-[#C4B5FD]">
                  {rel.title}
                </p>
                <p className="text-xs text-[#94A3B8]">{rel.releaseYear} · {rel.videoQuality}</p>
              </button>
            ))}
          </div>
        </section>
      )}

      {shareOpen && (
        <ShareMovieModal
          movie={movie}
          domain={domain}
          onClose={() => setShareOpen(false)}
          onShared={(platform) => {
            fetch(`/api/movies/${movie.id}/share`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ platform }),
            })
              .then((r) => r.json())
              .then((d) => {
                if (typeof d.sharesCount === 'number') setSharesCount(d.sharesCount);
              })
              .catch(() => {});
          }}
        />
      )}
    </div>
  );
}
