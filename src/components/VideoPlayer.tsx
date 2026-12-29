import { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import mpegts from 'mpegts.js';
import * as dashjs from 'dashjs';
import {
  AlertTriangle,
  Captions,
  FileVideo,
  Link2,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Settings,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { convertSrtToVtt, detectMediaFormat, isSafeHttpOrLocalUrl } from '../utils/mediaFormats';
import type { SubtitleTrack, VideoRendition } from '../types';

interface VideoPlayerProps {
  title: string;
  renditions: VideoRendition[];
  poster?: string;
  subtitles?: SubtitleTrack[];
  initialPosition?: number;
  onProgress?: (positionSeconds: number, durationSeconds: number) => void;
  allowUniversalTestInput?: boolean;
}

export function VideoPlayer({
  title,
  renditions,
  poster,
  subtitles = [],
  initialPosition = 0,
  onProgress,
  allowUniversalTestInput = true,
}: VideoPlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const dashRef = useRef<dashjs.MediaPlayerClass | null>(null);
  const mpegtsRef = useRef<mpegts.Player | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const subObjectUrlRef = useRef<string | null>(null);

  const [selectedUrl, setSelectedUrl] = useState(renditions[0]?.url || '');
  const [selectedFilename, setSelectedFilename] = useState<string | undefined>(undefined);
  const [customUrlInput, setCustomUrlInput] = useState('');
  const [showSourceBar, setShowSourceBar] = useState(false);

  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [hlsLevels, setHlsLevels] = useState<{ index: number; label: string }[]>([]);
  const [activeLevel, setActiveLevel] = useState<number>(-1);
  const [localSubUrl, setLocalSubUrl] = useState<string | null>(null);
  const [localSubLabel, setLocalSubLabel] = useState<string>('Custom Subtitles');
  const [subsEnabled, setSubsEnabled] = useState(true);
  const [showSettings, setShowSettings] = useState(false);

  const formatInfo = detectMediaFormat(selectedUrl, selectedFilename);

  // Clean up previous stream instances
  const destroyEngines = () => {
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    if (dashRef.current) {
      try {
        dashRef.current.reset();
      } catch {
        // ignore teardown errors
      }
      dashRef.current = null;
    }
    if (mpegtsRef.current) {
      try {
        mpegtsRef.current.pause();
        mpegtsRef.current.unload();
        mpegtsRef.current.detachMediaElement();
        mpegtsRef.current.destroy();
      } catch {
        // ignore teardown errors
      }
      mpegtsRef.current = null;
    }
    setHlsLevels([]);
    setActiveLevel(-1);
  };

  useEffect(() => {
    if (renditions[0]?.url && !selectedUrl) {
      setSelectedUrl(renditions[0].url);
    }
  }, [renditions, selectedUrl]);

  useEffect(() => {
    setErrorMsg(null);
    destroyEngines();

    if (!selectedUrl || !isSafeHttpOrLocalUrl(selectedUrl)) {
      return;
    }

    // Embedded social video platforms render inside iframe instead of <video>
    if (['youtube', 'vimeo', 'facebook', 'tiktok', 'dailymotion'].includes(formatInfo.engine)) {
      return;
    }

    const video = videoRef.current;
    if (!video) return;

    const resumeIfNeeded = () => {
      if (initialPosition > 5 && video.duration > initialPosition + 5) {
        video.currentTime = initialPosition;
      }
    };

    if (formatInfo.engine === 'hls') {
      if (Hls.isSupported()) {
        const hls = new Hls({
          enableWorker: true,
          lowLatencyMode: false,
          startLevel: -1,
        });
        hlsRef.current = hls;
        hls.loadSource(selectedUrl);
        hls.attachMedia(video);
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          const levels = hls.levels.map((lvl, idx) => ({
            index: idx,
            label: lvl.height ? `${lvl.height}p` : `Level ${idx + 1}`,
          }));
          setHlsLevels(levels);
          resumeIfNeeded();
        });
        hls.on(Hls.Events.ERROR, (_evt, data) => {
          if (data.fatal) {
            if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
              hls.startLoad();
            } else {
              setErrorMsg('Unable to decode this HLS stream. Try switching source format or quality.');
            }
          }
        });
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = selectedUrl;
        video.addEventListener('loadedmetadata', resumeIfNeeded, { once: true });
      } else {
        setErrorMsg('Your browser does not support HLS playback.');
      }
    } else if (formatInfo.engine === 'dash') {
      const player = dashjs.MediaPlayer().create();
      dashRef.current = player;
      player.initialize(video, selectedUrl, false);
      video.addEventListener('loadedmetadata', resumeIfNeeded, { once: true });
    } else if (formatInfo.engine === 'flv' || formatInfo.engine === 'mpegts') {
      if (mpegts.getFeatureList().mseLivePlayback) {
        const player = mpegts.createPlayer({
          type: formatInfo.engine === 'flv' ? 'flv' : 'mpegts',
          url: selectedUrl,
          isLive: false,
        });
        mpegtsRef.current = player;
        player.attachMediaElement(video);
        player.load();
        player.on(mpegts.Events.ERROR, () => {
          setErrorMsg(`Could not decode this ${formatInfo.formatLabel} stream directly. Check CORS or transcode to HLS.`);
        });
      } else {
        video.src = selectedUrl;
      }
    } else {
      video.src = selectedUrl;
      video.load();
      video.addEventListener('loadedmetadata', resumeIfNeeded, { once: true });
    }

    return () => {
      destroyEngines();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedUrl, selectedFilename]);

  useEffect(() => {
    return () => {
      destroyEngines();
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
      if (subObjectUrlRef.current) URL.revokeObjectURL(subObjectUrlRef.current);
    };
  }, []);

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play().catch(() => setErrorMsg('Playback blocked or format unsupported in this browser.'));
    } else {
      v.pause();
    }
  };

  const skip = (delta: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = Math.max(0, Math.min(v.duration || 0, v.currentTime + delta));
  };

  const handleVolume = (val: number) => {
    setVolume(val);
    setMuted(val === 0);
    if (videoRef.current) {
      videoRef.current.volume = val;
      videoRef.current.muted = val === 0;
    }
  };

  const handleLevelChange = (levelIndex: number) => {
    setActiveLevel(levelIndex);
    if (hlsRef.current) {
      hlsRef.current.currentLevel = levelIndex;
    }
    setShowSettings(false);
  };

  const handleSpeedChange = (rate: number) => {
    setPlaybackRate(rate);
    if (videoRef.current) videoRef.current.playbackRate = rate;
    setShowSettings(false);
  };

  const toggleFullscreen = () => {
    const el = containerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen?.().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

  const handleLocalFile = (file: File | undefined) => {
    if (!file) return;
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    const url = URL.createObjectURL(file);
    objectUrlRef.current = url;
    setSelectedFilename(file.name);
    setSelectedUrl(url);
    setShowSourceBar(false);
  };

  const handleSubtitleFile = async (file: File | undefined) => {
    if (!file) return;
    const raw = await file.text();
    const vtt = convertSrtToVtt(raw);
    if (subObjectUrlRef.current) URL.revokeObjectURL(subObjectUrlRef.current);
    const url = URL.createObjectURL(new Blob([vtt], { type: 'text/vtt' }));
    subObjectUrlRef.current = url;
    setLocalSubUrl(url);
    setLocalSubLabel(file.name);
    setSubsEnabled(true);
  };

  const handleCustomUrlSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = customUrlInput.trim();
    if (!isSafeHttpOrLocalUrl(cleaned)) {
      setErrorMsg('Please enter a valid https:// video URL (HLS, MP4, MKV, WebM, DASH, FLV, TS, YouTube, Vimeo, TikTok, or Facebook).');
      return;
    }
    setSelectedFilename(undefined);
    setSelectedUrl(cleaned);
    setShowSourceBar(false);
  };

  const formatTime = (s: number) => {
    if (!Number.isFinite(s) || s < 0) return '0:00';
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = Math.floor(s % 60);
    return hrs > 0
      ? `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
      : `${mins}:${String(secs).padStart(2, '0')}`;
  };

  const isEmbed = Boolean(formatInfo.embedUrl);

  return (
    <div className="space-y-3">
      <div
        ref={containerRef}
        className="group relative aspect-video w-full overflow-hidden rounded-2xl border border-[#A78BFA]/25 bg-[#090312]"
      >
        {isEmbed ? (
          <iframe
            src={formatInfo.embedUrl}
            title={title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
            sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
            className="h-full w-full border-0"
          />
        ) : (
          <video
            ref={videoRef}
            poster={poster}
            playsInline
            crossOrigin="anonymous"
            onClick={togglePlay}
            onPlay={() => setPlaying(true)}
            onPause={() => {
              setPlaying(false);
              if (videoRef.current && onProgress) {
                onProgress(videoRef.current.currentTime, videoRef.current.duration || 0);
              }
            }}
            onTimeUpdate={() => {
              const v = videoRef.current;
              if (!v) return;
              setCurrentTime(v.currentTime);
              if (onProgress && Math.floor(v.currentTime) % 10 === 0 && v.currentTime > 2) {
                onProgress(v.currentTime, v.duration || 0);
              }
            }}
            onLoadedMetadata={() => setDuration(videoRef.current?.duration || 0)}
            onError={() =>
              setErrorMsg(
                `This browser could not natively decode ${formatInfo.formatLabel}. Convert legacy formats (AVI/WMV/AC3) to HLS/MP4 in Admin or try Chromium.`
              )
            }
            className="h-full w-full cursor-pointer bg-black object-contain"
          >
            {subsEnabled && localSubUrl && (
              <track kind="subtitles" src={localSubUrl} label={localSubLabel} default />
            )}
            {subsEnabled &&
              subtitles.map((sub, i) => (
                <track key={sub.id} kind="subtitles" src={sub.url} srcLang={sub.languageCode} label={sub.label} default={i === 0 && !localSubUrl} />
              ))}
          </video>
        )}

        {/* Top-left quiet format indicator */}
        <div className="pointer-events-none absolute left-3 top-3 rounded-md bg-[#0D061A]/80 px-2.5 py-1 text-xs font-medium text-[#DDD6FE] backdrop-blur-sm">
          {formatInfo.formatLabel}
        </div>

        {/* Play/Error overlay for <video> */}
        {!isEmbed && errorMsg && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#0D061A]/90 p-6 text-center">
            <AlertTriangle className="h-9 w-9 text-[#E5C158]" />
            <p className="max-w-md text-sm text-[#F8FAFC]">{errorMsg}</p>
            <button
              onClick={() => setShowSourceBar(true)}
              className="rounded-lg bg-[#7C3AED] px-4 py-2 text-xs font-semibold text-white hover:bg-[#6D28D9]"
            >
              Switch Format or Open Local File
            </button>
          </div>
        )}

        {/* Custom purple-themed controls for native/HLS/DASH/FLV/TS */}
        {!isEmbed && !errorMsg && (
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#0D061A]/95 via-[#0D061A]/65 to-transparent p-3 pt-10 transition-opacity duration-200">
            {/* Seek slider */}
            <input
              type="range"
              min={0}
              max={duration || 100}
              step={0.1}
              value={currentTime}
              onChange={(e) => {
                const val = Number(e.target.value);
                if (videoRef.current) videoRef.current.currentTime = val;
                setCurrentTime(val);
              }}
              aria-label="Playback progress"
              className="mb-2 h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/20 accent-[#7C3AED]"
            />

            <div className="flex flex-wrap items-center justify-between gap-2 text-white">
              <div className="flex items-center gap-1.5 sm:gap-2">
                <button
                  onClick={togglePlay}
                  aria-label={playing ? 'Pause' : 'Play'}
                  className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#7C3AED] text-white hover:bg-[#6D28D9]"
                >
                  {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                </button>
                <button
                  onClick={() => skip(-10)}
                  aria-label="Back 10 seconds"
                  className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-white/10"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
                <button
                  onClick={() => skip(10)}
                  aria-label="Forward 10 seconds"
                  className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-white/10"
                >
                  <RotateCw className="h-4 w-4" />
                </button>
                <button
                  onClick={() => handleVolume(muted ? 1 : 0)}
                  aria-label="Toggle mute"
                  className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-white/10"
                >
                  {muted || volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  onChange={(e) => handleVolume(Number(e.target.value))}
                  aria-label="Volume"
                  className="hidden h-1 w-16 cursor-pointer accent-[#A78BFA] sm:block"
                />
                <span className="ml-1 font-mono text-xs tabular-nums text-[#DDD6FE]">
                  {formatTime(currentTime)} / {formatTime(duration)}
                </span>
              </div>

              <div className="relative flex items-center gap-1.5">
                <label
                  title="Load .srt or .vtt subtitle file"
                  className="flex h-8 cursor-pointer items-center gap-1 rounded-lg px-2 text-xs hover:bg-white/10"
                >
                  <Captions className={`h-4 w-4 ${subsEnabled ? 'text-[#E5C158]' : 'text-white/70'}`} />
                  <span className="hidden sm:inline">Subs</span>
                  <input
                    type="file"
                    accept=".vtt,.srt"
                    className="hidden"
                    onChange={(e) => handleSubtitleFile(e.target.files?.[0])}
                  />
                </label>

                <button
                  onClick={() => setShowSettings((prev) => !prev)}
                  className="flex h-8 items-center gap-1 rounded-lg px-2 text-xs hover:bg-white/10"
                >
                  <Settings className="h-4 w-4" />
                  <span className="hidden sm:inline">
                    {activeLevel === -1 ? 'Auto' : hlsLevels.find((l) => l.index === activeLevel)?.label || 'Auto'} · {playbackRate}x
                  </span>
                </button>

                {showSettings && (
                  <div className="absolute bottom-10 right-0 z-20 w-48 rounded-xl border border-[#A78BFA]/25 bg-[#160B2C] p-3 text-xs shadow-2xl">
                    <p className="mb-1.5 font-semibold text-[#C4B5FD]">Quality</p>
                    <div className="mb-3 flex flex-wrap gap-1">
                      <button
                        onClick={() => handleLevelChange(-1)}
                        className={`rounded px-2 py-1 ${activeLevel === -1 ? 'bg-[#7C3AED] text-white' : 'bg-white/10 text-white/80'}`}
                      >
                        Auto
                      </button>
                      {hlsLevels.map((lvl) => (
                        <button
                          key={lvl.index}
                          onClick={() => handleLevelChange(lvl.index)}
                          className={`rounded px-2 py-1 ${activeLevel === lvl.index ? 'bg-[#7C3AED] text-white' : 'bg-white/10 text-white/80'}`}
                        >
                          {lvl.label}
                        </button>
                      ))}
                    </div>
                    <p className="mb-1.5 font-semibold text-[#C4B5FD]">Speed</p>
                    <div className="flex flex-wrap gap-1">
                      {[0.75, 1, 1.25, 1.5, 2].map((r) => (
                        <button
                          key={r}
                          onClick={() => handleSpeedChange(r)}
                          className={`rounded px-2 py-1 ${playbackRate === r ? 'bg-[#7C3AED] text-white' : 'bg-white/10 text-white/80'}`}
                        >
                          {r}x
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <button
                  onClick={toggleFullscreen}
                  aria-label="Toggle fullscreen"
                  className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-white/10"
                >
                  {isFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Browser compatibility notice for MKV/MOV/AVI/WMV */}
      {formatInfo.browserNote && (
        <div className="flex items-start gap-2 rounded-xl border border-[#D4AF37]/30 bg-[#241345] px-3.5 py-2.5 text-xs text-[#F3D98B]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>{formatInfo.browserNote}</p>
        </div>
      )}

      {/* Universal format bar: play ANY local file, stream URL, or YouTube/TikTok/Facebook/Vimeo */}
      {allowUniversalTestInput && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#A78BFA]/20 bg-[#160B2C] px-3.5 py-2.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#C4B5FD]">
            <span>Supports: HLS · DASH · MP4 · WebM · MKV · MOV · FLV · TS · OGG · YouTube · Vimeo · TikTok · Facebook</span>
          </div>
          <div className="flex items-center gap-2">
            <label className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#281450] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#4C1D95] whitespace-nowrap shrink-0">
              <FileVideo className="h-3.5 w-3.5 text-[#E5C158]" />
              Play Local File
              <input
                type="file"
                accept="video/*,.mkv,.flv,.ts,.m2ts,.m3u8,.mpd,.avi,.wmv,.mov,.3gp"
                className="hidden"
                onChange={(e) => handleLocalFile(e.target.files?.[0])}
              />
            </label>
            <button
              onClick={() => setShowSourceBar((s) => !s)}
              className="flex items-center gap-1.5 rounded-lg border border-[#A78BFA]/30 px-3 py-1.5 text-xs font-medium text-[#DDD6FE] hover:bg-[#281450] whitespace-nowrap shrink-0"
            >
              <Link2 className="h-3.5 w-3.5" />
              Paste URL / YouTube
            </button>
          </div>

          {showSourceBar && (
            <form onSubmit={handleCustomUrlSubmit} className="mt-2 flex w-full flex-col gap-2 sm:flex-row">
              <input
                type="url"
                value={customUrlInput}
                onChange={(e) => setCustomUrlInput(e.target.value)}
                placeholder="Paste .m3u8, .mpd, .mp4, .mkv, .flv, .ts, YouTube, TikTok, Vimeo, or Facebook link..."
                className="flex-1 rounded-lg border border-[#A78BFA]/30 bg-[#0D061A] px-3 py-2 text-xs text-white placeholder-[#94A3B8] focus:border-[#7C3AED] focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-lg bg-[#7C3AED] px-4 py-2 text-xs font-semibold text-white hover:bg-[#6D28D9] whitespace-nowrap shrink-0"
              >
                Load Stream
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
