export type DetectedPlaybackEngine =
  | 'hls'
  | 'dash'
  | 'mpegts'
  | 'flv'
  | 'native'
  | 'youtube'
  | 'vimeo'
  | 'facebook'
  | 'tiktok'
  | 'dailymotion'
  | 'transcode_recommended';

export interface FormatInfo {
  engine: DetectedPlaybackEngine;
  formatLabel: string;
  embedUrl?: string;
  browserNote?: string;
  mimeHint?: string;
}

export function detectMediaFormat(url: string, filename?: string): FormatInfo {
  const source = (filename || url || '').trim();
  const lower = source.toLowerCase();

  // Check social / external video platforms first
  const ytMatch = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/);
  if (ytMatch) {
    return {
      engine: 'youtube',
      formatLabel: 'YouTube Embed',
      embedUrl: `https://www.youtube-nocookie.com/embed/${ytMatch[1]}?rel=0&modestbranding=1`,
    };
  }

  const vimeoMatch = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
  if (vimeoMatch) {
    return {
      engine: 'vimeo',
      formatLabel: 'Vimeo Embed',
      embedUrl: `https://player.vimeo.com/video/${vimeoMatch[1]}`,
    };
  }

  const dmMatch = url.match(/dailymotion\.com\/video\/([A-Za-z0-9]+)/);
  if (dmMatch) {
    return {
      engine: 'dailymotion',
      formatLabel: 'Dailymotion Embed',
      embedUrl: `https://www.dailymotion.com/embed/video/${dmMatch[1]}`,
    };
  }

  if (url.includes('facebook.com/') || url.includes('fb.watch/')) {
    return {
      engine: 'facebook',
      formatLabel: 'Facebook Video',
      embedUrl: `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(url)}&show_text=false`,
    };
  }

  const tiktokMatch = url.match(/tiktok\.com\/.*\/video\/(\d+)/);
  if (tiktokMatch) {
    return {
      engine: 'tiktok',
      formatLabel: 'TikTok Embed',
      embedUrl: `https://www.tiktok.com/embed/v2/${tiktokMatch[1]}`,
    };
  }

  // Strip query strings for extension checks
  const cleanPath = lower.split('?')[0].split('#')[0];

  if (cleanPath.endsWith('.m3u8')) {
    return { engine: 'hls', formatLabel: 'HLS Adaptive Stream (.m3u8)', mimeHint: 'application/vnd.apple.mpegurl' };
  }
  if (cleanPath.endsWith('.mpd')) {
    return { engine: 'dash', formatLabel: 'MPEG-DASH Adaptive (.mpd)', mimeHint: 'application/dash+xml' };
  }
  if (cleanPath.endsWith('.flv')) {
    return { engine: 'flv', formatLabel: 'Flash Video (.flv via MSE)', mimeHint: 'video/x-flv' };
  }
  if (cleanPath.endsWith('.ts') || cleanPath.endsWith('.m2ts') || cleanPath.endsWith('.mts')) {
    return { engine: 'mpegts', formatLabel: 'MPEG-TS Transport (.ts)', mimeHint: 'video/mp2t' };
  }
  if (cleanPath.endsWith('.mp4') || cleanPath.endsWith('.m4v')) {
    return { engine: 'native', formatLabel: 'MP4 Video (H.264/AAC)', mimeHint: 'video/mp4' };
  }
  if (cleanPath.endsWith('.webm')) {
    return { engine: 'native', formatLabel: 'WebM Video (VP9/AV1)', mimeHint: 'video/webm' };
  }
  if (cleanPath.endsWith('.ogg') || cleanPath.endsWith('.ogv')) {
    return { engine: 'native', formatLabel: 'Ogg Theora Video (.ogv)', mimeHint: 'video/ogg' };
  }
  if (cleanPath.endsWith('.mov')) {
    return {
      engine: 'native',
      formatLabel: 'QuickTime (.mov)',
      mimeHint: 'video/quicktime',
      browserNote: 'Plays directly when encoded in H.264/AAC. ProRes or HEVC streams may require HLS transcoding.',
    };
  }
  if (cleanPath.endsWith('.mkv')) {
    return {
      engine: 'native',
      formatLabel: 'Matroska (.mkv)',
      mimeHint: 'video/x-matroska',
      browserNote: 'Chromium browsers play H.264/VP9 MKV directly. AC3/DTS audio tracks should be transcoded to AAC/HLS.',
    };
  }
  if (cleanPath.endsWith('.3gp')) {
    return { engine: 'native', formatLabel: '3GPP Mobile (.3gp)', mimeHint: 'video/3gpp' };
  }
  if (cleanPath.endsWith('.avi') || cleanPath.endsWith('.wmv') || cleanPath.endsWith('.divx') || cleanPath.endsWith('.mpg') || cleanPath.endsWith('.mpeg') || cleanPath.endsWith('.rmvb')) {
    return {
      engine: 'transcode_recommended',
      formatLabel: 'Legacy Container (.avi/.wmv/.mpeg)',
      browserNote: 'Browsers do not natively decode legacy AVI/WMV/RMVB codecs. Attempted playback will run below, or convert this title to HLS/MP4 in Admin for universal mobile playback.',
    };
  }

  return {
    engine: 'native',
    formatLabel: 'Universal Stream / Auto-Detect',
  };
}

/** Convert SRT subtitle text to WebVTT text so <track> plays both .srt and .vtt natively */
export function convertSrtToVtt(srtText: string): string {
  const normalized = srtText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (normalized.startsWith('WEBVTT')) return normalized;
  const converted = normalized.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
  return `WEBVTT\n\n${converted}\n`;
}

export function isSafeHttpOrLocalUrl(url: string): boolean {
  if (!url) return false;
  if (url.startsWith('blob:') || url.startsWith('/')) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
