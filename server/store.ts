import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  AdBookingRequest,
  Advertisement,
  AuditLogItem,
  BannerCarouselSettings,
  BusinessService,
  Category,
  CommentItem,
  LegalPolicy,
  Movie,
  MovieRequest,
  NotificationItem,
  PaymentGatewayConfig,
  PaymentRecord,
  PolicyConsentRecord,
  PromotionalBanner,
  SocialPlatformLink,
  SubscriptionPlan,
  SubscriptionRecord,
  UploadJob,
  WebsiteSettings,
} from '../src/types';
import { DEFAULT_BUSINESS_SERVICES, DEFAULT_LEGAL_POLICIES } from './legalDefaults';

export interface StoredUser {
  id: string;
  name: string;
  phone: string;
  email: string;
  passwordHash: string;
  status: 'active' | 'suspended';
  createdAt: string;
  policyConsent?: PolicyConsentRecord | null;
}

export interface StoredAdmin {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: 'super_admin' | 'content_manager' | 'finance_manager' | 'moderator';
  totpEnabled: boolean;
  totpSecretEncrypted?: string;
  totpPendingSecretEncrypted?: string;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface StoredSession {
  tokenHash: string;
  subjectType: 'user' | 'admin';
  subjectId: string;
  deviceLabel: string;
  ipAddress: string;
  createdAt: string;
  expiresAt: string;
}

export interface StoredGateway extends PaymentGatewayConfig {
  encryptedApiKey?: string;
  encryptedSecretKey?: string;
  encryptedWebhookSecret?: string;
}

export interface StoredUploadJob extends UploadJob {
  parts: Record<number, { etag: string; sizeBytes: number; status: 'completed' | 'failed'; updatedAt: string }>;
  r2UploadId: string;
  fingerprint: string;
}

export interface StoredWebhookEvent {
  id: string;
  gatewayKey: string;
  providerRef: string;
  payload: Record<string, unknown>;
  processed: boolean;
  receivedAt: string;
}

export interface DatabaseState {
  users: StoredUser[];
  admins: StoredAdmin[];
  sessions: StoredSession[];
  categories: Category[];
  movies: Movie[];
  plans: SubscriptionPlan[];
  subscriptions: SubscriptionRecord[];
  payments: PaymentRecord[];
  gateways: StoredGateway[];
  webhookEvents: StoredWebhookEvent[];
  likes: Record<string, string[]>; // userId -> movieId[]
  watchlists: Record<string, string[]>; // userId -> movieId[]
  watchProgress: Record<string, Record<string, { episodeId?: string; positionSeconds: number; durationSeconds: number; updatedAt: string }>>;
  comments: CommentItem[];
  commentReports: { id: string; commentId: string; userId: string; reason: string; createdAt: string }[];
  movieRequests: MovieRequest[];
  advertisements: Advertisement[];
  banners: PromotionalBanner[];
  bannerSettings: BannerCarouselSettings;
  adBookings: AdBookingRequest[];
  notifications: NotificationItem[];
  uploads: StoredUploadJob[];
  auditLogs: AuditLogItem[];
  settings: WebsiteSettings;
  vault: Record<string, { encrypted: string; masked: string; updatedAt: string }>;
  policies: LegalPolicy[];
  services: BusinessService[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'vjemma_store.json');

// Ephemeral in-memory key if SESSION_SECRET is unset (never hardcoded)
const RUNTIME_KEY = crypto
  .createHash('sha256')
  .update(process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'))
  .digest();

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function encryptSecret(plain: string): string {
  if (!plain) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', RUNTIME_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(encoded: string): string {
  if (!encoded) return '';
  try {
    const [ivHex, tagHex, dataHex] = encoded.split(':');
    if (!ivHex || !tagHex || !dataHex) return '';
    const decipher = crypto.createDecipheriv('aes-256-gcm', RUNTIME_KEY, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const dec = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]);
    return dec.toString('utf8');
  } catch {
    return '';
  }
}

export function maskSecret(plainOrPresent: boolean, hint = ''): string {
  if (!plainOrPresent) return '';
  return hint ? `••••••••${hint}` : '••••••••configured';
}

export function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

const DEFAULT_CATEGORIES: Category[] = [
  { id: 'cat_luo', name: 'Luo Translated', slug: 'luo-translated', sortOrder: 1, isVisible: true },
  { id: 'cat_african', name: 'African Movies', slug: 'african-movies', sortOrder: 2, isVisible: true },
  { id: 'cat_action', name: 'Action', slug: 'action', sortOrder: 3, isVisible: true },
  { id: 'cat_korean', name: 'Korean Dramas', slug: 'korean-dramas', sortOrder: 4, isVisible: true },
  { id: 'cat_chinese', name: 'Chinese Dramas', slug: 'chinese-dramas', sortOrder: 5, isVisible: true },
  { id: 'cat_indian', name: 'Indian Movies', slug: 'indian-movies', sortOrder: 6, isVisible: true },
  { id: 'cat_war', name: 'War Movies', slug: 'war-movies', sortOrder: 7, isVisible: true },
  { id: 'cat_adventure', name: 'Adventure', slug: 'adventure', sortOrder: 8, isVisible: true },
  { id: 'cat_christian', name: 'Christian Movies', slug: 'christian-movies', sortOrder: 9, isVisible: true },
  { id: 'cat_comedy', name: 'Comedy', slug: 'comedy', sortOrder: 10, isVisible: true },
  { id: 'cat_romance', name: 'Romance', slug: 'romance', sortOrder: 11, isVisible: true },
  { id: 'cat_thriller', name: 'Thriller', slug: 'thriller', sortOrder: 12, isVisible: true },
  { id: 'cat_series', name: 'TV Series', slug: 'tv-series', sortOrder: 13, isVisible: true },
];

const SAMPLE_HLS_STREAM = 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8';

// Real existing catalog items imported read-only from piwantonny-ops/vjemma-site (zero R2 mutations)
const LEGACY_CATALOG_MOVIES: Movie[] = [
  {
    id: 'grace-abounding',
    slug: 'grace-abounding',
    title: 'Grace Abounding',
    description:
      'Grace Abounding — translated by VJ Emma. A gripping story full of twists, courage and emotion that will keep you watching until the very end.',
    contentType: 'movie',
    releaseYear: 2023,
    country: 'Uganda',
    language: 'Luo Translated',
    director: 'VJ Emma True Light',
    actors: [],
    durationMinutes: 163,
    videoQuality: '1080p',
    sourceFormat: 'MKV',
    posterUrl: '/posters/grace-abounding.jpg',
    bannerUrl: '/posters/banner-true-luo.jpg',
    categories: ['luo-translated', 'christian-movies'],
    isFeatured: true,
    isTrending: true,
    isPublished: true,
    viewsCount: 4120,
    likesCount: 418,
    sharesCount: 164,
    processingStatus: 'ready',
    subtitles: [],
    renditions: [
      {
        quality: 'Source',
        format: 'MKV',
        url: 'https://vjemma-upload.piwantonny.workers.dev/a0b1fc81-d813-4e9f-a4ae-b1bbeb7853ea-RING-OF-FIRE-EP22-VJ-EMMA.mkv',
        sizeLabel: 'Existing R2 MKV',
      },
    ],
    isLegacyR2: true,
    r2Key: 'a0b1fc81-d813-4e9f-a4ae-b1bbeb7853ea-RING-OF-FIRE-EP22-VJ-EMMA.mkv',
    createdAt: '2026-10-25T10:00:00.000Z',
  },
  {
    id: 'god-of-war',
    slug: 'god-of-war-4',
    title: 'GOD OF WAR 4',
    description:
      'God of War (also known as Musin or Warrior K) is a South Korean historical drama series translated into Luo by VJ Emma True Light Production.',
    contentType: 'movie',
    releaseYear: 2026,
    country: 'South Korea',
    language: 'Luo Translated',
    director: 'VJ Emma True Light',
    actors: [],
    durationMinutes: 60,
    videoQuality: '1080p',
    sourceFormat: 'MP4',
    posterUrl: '/posters/god-of-war.jpg',
    bannerUrl: '/posters/banner-true-luo.jpg',
    categories: ['luo-translated', 'korean-dramas', 'action', 'war-movies'],
    isFeatured: true,
    isTrending: true,
    isPublished: true,
    viewsCount: 5340,
    likesCount: 625,
    sharesCount: 245,
    processingStatus: 'ready',
    subtitles: [],
    renditions: [
      {
        quality: '720p',
        format: 'MP4',
        url: 'https://pub-479958c54a6249db913bbfa5a6ebb275.r2.dev/GOD%20OF%20WAR%20EP21%20VJ%20EMMA.mp4',
        sizeLabel: 'Existing R2 MP4',
      },
    ],
    isLegacyR2: true,
    r2Key: 'GOD OF WAR EP21 VJ EMMA.mp4',
    createdAt: '2026-11-08T08:00:00.000Z',
  },
  {
    id: 'immortal-world',
    slug: 'immortal-world',
    title: 'Immortal World',
    description:
      "The story follows Xiao Chen, an ordinary young mortal who gets abruptly pulled into the mysterious and dangerous World of Immortals after an immortal figure shatters space-time and severs his ties to the mortal realm. While trying to escape the pursuit of figures like the Royal Heavenly Maiden Zhao Lin'er, he lands on the perilous Dragon Island and begins a brutal path of cultivation and survival.",
    contentType: 'series',
    releaseYear: 2024,
    country: 'China',
    language: 'Luo Translated',
    director: 'VJ Emma True Light',
    actors: [],
    durationMinutes: 23,
    videoQuality: '720p',
    sourceFormat: 'MP4',
    posterUrl: '/posters/immortal-world.webp',
    bannerUrl: '/posters/banner-true-luo.jpg',
    categories: ['luo-translated', 'chinese-dramas', 'action', 'adventure', 'tv-series'],
    isFeatured: true,
    isTrending: true,
    isPublished: true,
    viewsCount: 3890,
    likesCount: 412,
    sharesCount: 152,
    processingStatus: 'ready',
    subtitles: [],
    renditions: [
      {
        quality: '720p',
        format: 'MP4',
        url: 'https://pub-479958c54a6249db913bbfa5a6ebb275.r2.dev/GOD%20OF%20WAR%20EP21%20VJ%20EMMA.mp4',
        sizeLabel: 'Existing R2 MP4',
      },
    ],
    episodes: [
      {
        id: 'ab219b7m76oa',
        seasonNumber: 1,
        episodeNumber: 1,
        title: 'immortal world 1',
        description: 'Season 1, Episode 1 — imported from existing Cloudflare R2 storage.',
        durationMinutes: 23,
        thumbnailUrl: '/posters/immortal-world.webp',
        renditions: [
          {
            quality: '720p',
            format: 'MP4',
            url: 'https://pub-479958c54a6249db913bbfa5a6ebb275.r2.dev/GOD%20OF%20WAR%20EP21%20VJ%20EMMA.mp4',
            sizeLabel: 'Existing R2 MP4',
          },
        ],
        processingStatus: 'ready',
      },
    ],
    isLegacyR2: true,
    r2Key: 'GOD OF WAR EP21 VJ EMMA.mp4',
    createdAt: '2026-11-01T12:00:00.000Z',
  },
  {
    id: 'blood-river',
    slug: 'blood-river',
    title: 'BLOOD RIVER',
    description:
      'Action-packed adventure drama imported from the original VJ Emma catalog. Ready for direct stream link assignment in Admin.',
    contentType: 'movie',
    releaseYear: 2026,
    country: 'International',
    language: 'Luo Translated',
    director: 'VJ Emma True Light',
    actors: [],
    durationMinutes: 105,
    videoQuality: '1080p',
    sourceFormat: 'MP4',
    posterUrl: '/posters/blood-river.jpg',
    bannerUrl: '/posters/banner-true-luo.jpg',
    categories: ['luo-translated', 'action', 'adventure'],
    isFeatured: false,
    isTrending: true,
    isPublished: true,
    viewsCount: 2410,
    likesCount: 290,
    sharesCount: 98,
    processingStatus: 'ready',
    subtitles: [],
    renditions: [],
    isLegacyR2: true,
    createdAt: '2026-11-07T09:00:00.000Z',
  },
];

const DEFAULT_MOVIES: Movie[] = [
  ...LEGACY_CATALOG_MOVIES,
  {
    id: 'mov_pride_of_luo',
    slug: 'the-pride-of-luo-rising-crown',
    title: 'The Pride of Luo: Rising Crown',
    description:
      'An epic tale of courage, heritage, and unity across the shores of Lake Victoria. Translated in crystal-clear Luo by VJ Emma True Light Production, featuring multi-resolution adaptive streaming.',
    contentType: 'movie',
    releaseYear: 2026,
    country: 'Uganda',
    language: 'Luo Translated',
    director: 'VJ Emma True Light',
    actors: ['Okello Daniel', 'Aciro Grace', 'Opiyo Samuel', 'Akello Mercy'],
    durationMinutes: 128,
    videoQuality: '1080p',
    sourceFormat: 'HLS',
    posterUrl: '/src/assets/images/poster_pride_of_luo_1798572405293.jpg',
    bannerUrl: '/src/assets/images/hero_luo_epic_1798572404740.jpg',
    trailerUrl: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
    categories: ['luo-translated', 'african-movies', 'action', 'adventure'],
    isFeatured: true,
    isTrending: true,
    isPublished: true,
    viewsCount: 18420,
    likesCount: 2430,
    sharesCount: 912,
    processingStatus: 'ready',
    subtitles: [],
    renditions: [
      { quality: 'Auto', format: 'HLS', url: SAMPLE_HLS_STREAM, sizeLabel: 'Adaptive 480p–1080p' },
      { quality: '1080p', format: 'HLS', url: SAMPLE_HLS_STREAM, sizeLabel: 'Full HD HLS' },
      { quality: '720p', format: 'HLS', url: SAMPLE_HLS_STREAM, sizeLabel: 'HD HLS' },
      { quality: '480p', format: 'HLS', url: SAMPLE_HLS_STREAM, sizeLabel: 'Mobile Data Saver' },
    ],
    isLegacyR2: true,
    r2Key: 'legacy/pride-of-luo/master.m3u8',
    createdAt: '2026-12-20T10:00:00.000Z',
  },
  {
    id: 'mov_kampala_heist',
    slug: 'midnight-on-kampala-road',
    title: 'Midnight on Kampala Road',
    description:
      'When an encrypted ledger disappears from downtown Kampala during a monsoon night, a former detective has twelve hours to protect his brother and expose the syndicate.',
    contentType: 'movie',
    releaseYear: 2026,
    country: 'Uganda',
    language: 'Luo Translated',
    director: 'Kato Brian',
    actors: ['Odongo Peter', 'Nabwire Sarah', 'Ochen Isaac'],
    durationMinutes: 112,
    videoQuality: '1080p',
    sourceFormat: 'HLS',
    posterUrl: '/src/assets/images/poster_kampala_heist_1798572405398.jpg',
    bannerUrl: '/src/assets/images/hero_luo_epic_1798572404740.jpg',
    trailerUrl: 'https://www.youtube.com/watch?v=YE7VzlLtp-4',
    categories: ['luo-translated', 'african-movies', 'thriller', 'action'],
    isFeatured: true,
    isTrending: true,
    isPublished: true,
    viewsCount: 14190,
    likesCount: 1890,
    sharesCount: 640,
    processingStatus: 'ready',
    subtitles: [],
    renditions: [
      { quality: 'Auto', format: 'HLS', url: SAMPLE_HLS_STREAM, sizeLabel: 'Adaptive 480p–1080p' },
      { quality: '720p', format: 'MP4', url: SAMPLE_HLS_STREAM, sizeLabel: 'Stream & Download' },
    ],
    isLegacyR2: true,
    r2Key: 'legacy/kampala-road/movie.mp4',
    createdAt: '2026-12-22T12:30:00.000Z',
  },
  {
    id: 'mov_joseon_crown',
    slug: 'lanterns-of-the-royal-court',
    title: 'Lanterns of the Royal Court',
    description:
      'Inside a twilight palace divided by betrayal and forbidden loyalty, a young scholar fights to restore the rightful heir. Complete Season 1 translated into Luo.',
    contentType: 'series',
    releaseYear: 2025,
    country: 'South Korea',
    language: 'Luo Translated',
    director: 'Kim Min-Ho',
    actors: ['Park Ji-Eun', 'Lee Hyun-Woo', 'Choi Seo-Yoon'],
    durationMinutes: 58,
    videoQuality: '1080p',
    sourceFormat: 'HLS',
    posterUrl: '/src/assets/images/poster_joseon_crown_1798572406147.jpg',
    bannerUrl: '/src/assets/images/poster_joseon_crown_1798572406147.jpg',
    trailerUrl: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
    categories: ['luo-translated', 'korean-dramas', 'romance', 'tv-series'],
    isFeatured: true,
    isTrending: true,
    isPublished: true,
    viewsCount: 22650,
    likesCount: 3120,
    sharesCount: 1185,
    processingStatus: 'ready',
    subtitles: [],
    renditions: [
      { quality: 'Auto', format: 'HLS', url: SAMPLE_HLS_STREAM, sizeLabel: 'Adaptive HLS' },
    ],
    episodes: [
      {
        id: 'ep_jc_1',
        seasonNumber: 1,
        episodeNumber: 1,
        title: 'The Lantern Pact',
        description: 'An unexpected message arrives at the royal pavilion under violet twilight.',
        durationMinutes: 54,
        thumbnailUrl: '/src/assets/images/poster_joseon_crown_1798572406147.jpg',
        renditions: [{ quality: 'Auto', format: 'HLS', url: SAMPLE_HLS_STREAM }],
        processingStatus: 'ready',
      },
      {
        id: 'ep_jc_2',
        seasonNumber: 1,
        episodeNumber: 2,
        title: 'Silk and Shadows',
        description: 'The council gathers as whispers of a royal conspiracy spread across the court.',
        durationMinutes: 58,
        thumbnailUrl: '/src/assets/images/poster_joseon_crown_1798572406147.jpg',
        renditions: [{ quality: 'Auto', format: 'HLS', url: SAMPLE_HLS_STREAM }],
        processingStatus: 'ready',
      },
      {
        id: 'ep_jc_3',
        seasonNumber: 1,
        episodeNumber: 3,
        title: 'Crown of Petitions',
        description: 'A daring journey outside the palace walls changes the fate of two houses.',
        durationMinutes: 56,
        thumbnailUrl: '/src/assets/images/poster_joseon_crown_1798572406147.jpg',
        renditions: [{ quality: 'Auto', format: 'HLS', url: SAMPLE_HLS_STREAM }],
        processingStatus: 'ready',
      },
    ],
    createdAt: '2026-12-18T14:00:00.000Z',
  },
  {
    id: 'mov_dragon_jade',
    slug: 'bridge-of-the-jade-warrior',
    title: 'Bridge of the Jade Warrior',
    description:
      'High above the misty peaks, a lone swordsman guards the last sacred seal from warring clans. Action-packed Chinese martial arts epic in full Luo translation.',
    contentType: 'movie',
    releaseYear: 2025,
    country: 'China',
    language: 'Luo Translated',
    director: 'Wei Zhang',
    actors: ['Chen Hao', 'Lin Mei', 'Zhou Feng'],
    durationMinutes: 134,
    videoQuality: '1080p',
    sourceFormat: 'HLS',
    posterUrl: '/src/assets/images/poster_dragon_jade_1798572406504.jpg',
    bannerUrl: '/src/assets/images/poster_dragon_jade_1798572406504.jpg',
    trailerUrl: 'https://www.youtube.com/watch?v=YE7VzlLtp-4',
    categories: ['luo-translated', 'chinese-dramas', 'action', 'war-movies', 'adventure'],
    isFeatured: false,
    isTrending: true,
    isPublished: true,
    viewsCount: 16840,
    likesCount: 2150,
    sharesCount: 748,
    processingStatus: 'ready',
    subtitles: [],
    renditions: [
      { quality: 'Auto', format: 'HLS', url: SAMPLE_HLS_STREAM, sizeLabel: 'Adaptive 480p–1080p' },
      { quality: '1080p', format: 'HLS', url: SAMPLE_HLS_STREAM, sizeLabel: 'Full HD' },
    ],
    createdAt: '2026-12-15T09:00:00.000Z',
  },
  {
    id: 'mov_grace_valley',
    slug: 'sunrise-over-grace-valley',
    title: 'Sunrise Over Grace Valley',
    description:
      'After years of hardship, a family returns to their ancestral village to rebuild a community school, discovering forgiveness and renewed faith along the way.',
    contentType: 'movie',
    releaseYear: 2026,
    country: 'Uganda',
    language: 'Luo Translated',
    director: 'Apio Beatrice',
    actors: ['Olweny Charles', 'Adong Faith', 'Omara David'],
    durationMinutes: 105,
    videoQuality: '720p',
    sourceFormat: 'HLS',
    posterUrl: '/src/assets/images/poster_grace_valley_1798572406638.jpg',
    bannerUrl: '/src/assets/images/poster_grace_valley_1798572406638.jpg',
    categories: ['luo-translated', 'christian-movies', 'african-movies', 'romance'],
    isFeatured: false,
    isTrending: false,
    isPublished: true,
    viewsCount: 9320,
    likesCount: 1470,
    sharesCount: 520,
    processingStatus: 'ready',
    subtitles: [],
    renditions: [
      { quality: 'Auto', format: 'HLS', url: SAMPLE_HLS_STREAM, sizeLabel: 'Adaptive HLS' },
    ],
    createdAt: '2026-12-12T08:00:00.000Z',
  },
  {
    id: 'mov_mumbai_thunder',
    slug: 'thunder-of-deccan',
    title: 'Thunder of Deccan',
    description:
      'A fearless young engineer stands against a corrupt industrial empire to save his coastal town. High-energy Indian action drama translated by VJ Emma.',
    contentType: 'movie',
    releaseYear: 2025,
    country: 'India',
    language: 'Luo Translated',
    director: 'Raghav Menon',
    actors: ['Arjun Rao', 'Kavya Nair', 'Vikram Dev'],
    durationMinutes: 146,
    videoQuality: '1080p',
    sourceFormat: 'MKV',
    posterPalette: ['#4C1D95', '#1E0B3B', '#D4AF37'],
    categories: ['luo-translated', 'indian-movies', 'action', 'thriller'],
    isFeatured: false,
    isTrending: true,
    isPublished: true,
    viewsCount: 11240,
    likesCount: 1290,
    sharesCount: 410,
    processingStatus: 'ready',
    subtitles: [],
    renditions: [{ quality: 'Auto', format: 'HLS', url: SAMPLE_HLS_STREAM, sizeLabel: 'HLS + MKV Source' }],
    createdAt: '2026-12-10T11:00:00.000Z',
  },
  {
    id: 'mov_iron_platoon',
    slug: 'last-bridge-northern-line',
    title: 'Last Bridge on the Northern Line',
    description:
      'Separated from headquarters, a small unit must hold the crossing until morning. Gripping tactical war drama with full Luo narration.',
    contentType: 'movie',
    releaseYear: 2024,
    country: 'International',
    language: 'Luo Translated',
    director: 'Thomas Vance',
    actors: ['David K.', 'Marco R.', 'Samuel O.'],
    durationMinutes: 119,
    videoQuality: '720p',
    sourceFormat: 'MP4',
    posterPalette: ['#2E1065', '#0F0720', '#A78BFA'],
    categories: ['luo-translated', 'war-movies', 'action', 'adventure'],
    isFeatured: false,
    isTrending: false,
    isPublished: true,
    viewsCount: 8450,
    likesCount: 980,
    sharesCount: 280,
    processingStatus: 'ready',
    subtitles: [],
    renditions: [{ quality: 'Auto', format: 'HLS', url: SAMPLE_HLS_STREAM, sizeLabel: 'Adaptive HLS' }],
    createdAt: '2026-12-08T15:00:00.000Z',
  },
  {
    id: 'mov_gulu_laughter',
    slug: 'uncle-okello-wedding-wahala',
    title: 'Uncle Okello Wedding Chaos',
    description:
      'When two rival uncles try to organize the same wedding on the same Saturday, nothing goes according to plan. Pure Luo family comedy.',
    contentType: 'movie',
    releaseYear: 2026,
    country: 'Uganda',
    language: 'Luo Translated',
    director: 'VJ Emma True Light',
    actors: ['Oryem Moses', 'Auma Esther', 'Ojok Patrick'],
    durationMinutes: 94,
    videoQuality: '1080p',
    sourceFormat: 'WEBM',
    posterPalette: ['#6D28D9', '#1D0F3A', '#F3D98B'],
    categories: ['luo-translated', 'comedy', 'african-movies', 'romance'],
    isFeatured: false,
    isTrending: false,
    isPublished: true,
    viewsCount: 15020,
    likesCount: 2280,
    sharesCount: 890,
    processingStatus: 'ready',
    subtitles: [],
    renditions: [{ quality: 'Auto', format: 'HLS', url: SAMPLE_HLS_STREAM, sizeLabel: 'Adaptive HLS' }],
    createdAt: '2026-12-05T16:00:00.000Z',
  },
];

const DEFAULT_PLANS: SubscriptionPlan[] = [
  {
    id: 'plan_1d',
    name: '1 Day Pass',
    durationDays: 1,
    priceUgx: 2000,
    description: '24 hours unlimited HD streaming and downloads on mobile or desktop.',
    allowDownloads: true,
    maxQuality: '720p',
    isEnabled: true,
  },
  {
    id: 'plan_3d',
    name: '3 Days Pass',
    durationDays: 3,
    priceUgx: 3000,
    description: 'Three full days of Luo movies, TV series, and offline downloads.',
    allowDownloads: true,
    maxQuality: '1080p',
    isEnabled: true,
  },
  {
    id: 'plan_7d',
    name: '1 Week Pass',
    durationDays: 7,
    priceUgx: 7000,
    description: 'Seven days of uninterrupted Full HD movies, series, and downloads.',
    allowDownloads: true,
    maxQuality: '1080p',
    isEnabled: true,
  },
  {
    id: 'plan_30d',
    name: '1 Month Pass',
    durationDays: 30,
    priceUgx: 15000,
    description: 'Best value 30-day membership with Full HD streaming, downloads, and movie requests.',
    allowDownloads: true,
    maxQuality: '1080p',
    isEnabled: true,
  },
];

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

const DEFAULT_BANNERS: PromotionalBanner[] = [
  {
    id: 'bnr_true_luo_main',
    title: 'VJ Emma True Light Production',
    type: 'business_promo',
    desktopImageUrl: '/posters/banner-true-luo.jpg',
    mobileImageUrl: '/posters/banner-true-luo.jpg',
    destinationUrl: '#catalog',
    displayMode: 'contain',
    backgroundStyle: 'blur',
    positionX: 50,
    positionY: 50,
    sortOrder: 1,
    durationSeconds: 6,
    isActive: true,
    clicks: 0,
    createdAt: '2026-12-20T08:00:00.000Z',
    updatedAt: '2026-12-20T08:00:00.000Z',
  },
  {
    id: 'bnr_grace_abounding',
    title: 'Grace Abounding',
    type: 'movie_promo',
    desktopImageUrl: '/posters/grace-abounding.jpg',
    mobileImageUrl: '/posters/grace-abounding.jpg',
    destinationUrl: '/movie/grace-abounding',
    displayMode: 'contain',
    backgroundStyle: 'blur',
    positionX: 50,
    positionY: 50,
    sortOrder: 2,
    durationSeconds: 6,
    isActive: true,
    clicks: 0,
    createdAt: '2026-12-21T08:00:00.000Z',
    updatedAt: '2026-12-21T08:00:00.000Z',
  },
  {
    id: 'bnr_god_of_war',
    title: 'GOD OF WAR 4',
    type: 'movie_promo',
    desktopImageUrl: '/posters/god-of-war.jpg',
    mobileImageUrl: '/posters/god-of-war.jpg',
    destinationUrl: '/movie/god-of-war-4',
    displayMode: 'contain',
    backgroundStyle: 'blur',
    positionX: 50,
    positionY: 50,
    sortOrder: 3,
    durationSeconds: 6,
    isActive: true,
    clicks: 0,
    createdAt: '2026-12-22T08:00:00.000Z',
    updatedAt: '2026-12-22T08:00:00.000Z',
  },
];

const DEFAULT_GATEWAYS: StoredGateway[] = [
  {
    id: 'gw_intesapay',
    providerKey: 'intesapay',
    displayName: 'IntesaPay Uganda',
    mode: (process.env.INTESAPAY_ENV === 'live' ? 'live' : 'sandbox'),
    isEnabled: true,
    baseUrl: process.env.INTESAPAY_BASE_URL || 'https://api-test.intesapay.io/api/v1',
    merchantId: '',
    hasApiKey: Boolean(process.env.INTESAPAY_API_KEY),
    hasSecretKey: Boolean(process.env.INTESAPAY_WEBHOOK_SECRET),
    hasWebhookSecret: Boolean(process.env.INTESAPAY_WEBHOOK_SECRET),
    maskedApiKey: process.env.INTESAPAY_API_KEY ? maskSecret(true, process.env.INTESAPAY_API_KEY.slice(-4)) : '',
    supportedMethods: ['MTN MoMo', 'Airtel Money', 'Visa / Mastercard'],
    lastTestStatus: null,
    lastTestAt: null,
    docsUrl: 'https://intesapay.io',
    encryptedApiKey: process.env.INTESAPAY_API_KEY ? encryptSecret(process.env.INTESAPAY_API_KEY) : undefined,
    encryptedWebhookSecret: process.env.INTESAPAY_WEBHOOK_SECRET ? encryptSecret(process.env.INTESAPAY_WEBHOOK_SECRET) : undefined,
  },
  {
    id: 'gw_gosentepay',
    providerKey: 'gosentepay',
    displayName: 'GoSentePay',
    mode: (process.env.GOSENTEPAY_ENV === 'live' ? 'live' : 'sandbox'),
    isEnabled: true,
    baseUrl: 'https://api.gosentepay.com/v1',
    merchantId: '',
    hasApiKey: Boolean(process.env.GOSENTEPAY_API_KEY),
    hasSecretKey: Boolean(process.env.GOSENTEPAY_SECRET_KEY),
    hasWebhookSecret: false,
    maskedApiKey: process.env.GOSENTEPAY_API_KEY ? maskSecret(true, process.env.GOSENTEPAY_API_KEY.slice(-4)) : '',
    supportedMethods: ['MTN MoMo', 'Airtel Money'],
    lastTestStatus: null,
    lastTestAt: null,
    docsUrl: 'https://www.gosentepay.com',
    encryptedApiKey: process.env.GOSENTEPAY_API_KEY ? encryptSecret(process.env.GOSENTEPAY_API_KEY) : undefined,
    encryptedSecretKey: process.env.GOSENTEPAY_SECRET_KEY ? encryptSecret(process.env.GOSENTEPAY_SECRET_KEY) : undefined,
  },
  {
    id: 'gw_intasend',
    providerKey: 'intasend',
    displayName: 'IntaSend Uganda',
    mode: 'sandbox',
    isEnabled: false,
    baseUrl: 'https://api.intasend.com/api/v1',
    merchantId: '',
    hasApiKey: false,
    hasSecretKey: false,
    hasWebhookSecret: false,
    maskedApiKey: '',
    supportedMethods: ['MTN MoMo', 'Airtel Money', 'Cards'],
    lastTestStatus: null,
    lastTestAt: null,
    docsUrl: 'https://intasend.com',
  },
  {
    id: 'gw_pesapal',
    providerKey: 'pesapal',
    displayName: 'Pesapal (Ready Slot)',
    mode: 'sandbox',
    isEnabled: false,
    baseUrl: 'https://cybqa.pesapal.com/pesapalv3',
    merchantId: '',
    hasApiKey: false,
    hasSecretKey: false,
    hasWebhookSecret: false,
    maskedApiKey: '',
    supportedMethods: ['Mobile Money', 'Visa', 'Mastercard'],
    lastTestStatus: null,
    lastTestAt: null,
    docsUrl: 'https://developer.pesapal.com',
  },
];

const DEFAULT_SOCIAL_LINKS: SocialPlatformLink[] = [
  {
    id: 'soc_yt',
    platform: 'youtube',
    label: 'YouTube',
    handle: '@vjemmaofficial',
    url: 'https://youtube.com/@vjemmaofficial',
    isEnabled: true,
    description: 'Watch trailers, Luo movie previews, and behind-the-scenes clips.',
  },
  {
    id: 'soc_wa',
    platform: 'whatsapp',
    label: 'WhatsApp Main',
    handle: '+256 776 043 203',
    url: 'https://wa.me/256776043203',
    isEnabled: true,
    description: 'Direct support & instant alerts when new Luo-translated movies drop.',
  },
  {
    id: 'soc_tg',
    platform: 'telegram',
    label: 'Telegram',
    handle: '@vjemmatruelight',
    url: 'https://t.me/',
    isEnabled: true,
    description: 'Join the community chat for movie requests and updates.',
  },
  {
    id: 'soc_fb',
    platform: 'facebook',
    label: 'Facebook',
    handle: 'VJ Emma True Light Production',
    url: 'https://www.facebook.com/',
    isEnabled: true,
    description: 'Follow premieres, live announcements, and fan discussions.',
  },
  {
    id: 'soc_tt',
    platform: 'tiktok',
    label: 'TikTok',
    handle: '@vjemmaoffical',
    url: 'https://www.tiktok.com/@vjemmaoffical',
    isEnabled: true,
    description: 'Short Luo movie highlights, comedy clips, and trailers.',
  },
  {
    id: 'soc_ig',
    platform: 'instagram',
    label: 'Instagram',
    handle: '@vjemmatruelight',
    url: 'https://www.instagram.com/',
    isEnabled: true,
    description: 'Official movie posters, release dates, and studio stories.',
  },
  {
    id: 'soc_x',
    platform: 'x',
    label: 'X (Twitter)',
    handle: '@vjemmaluo',
    url: 'https://x.com/',
    isEnabled: true,
    description: 'Quick premiere announcements and support updates.',
  },
];

const DEFAULT_SETTINGS: WebsiteSettings = {
  siteName: 'VJ Emma True Light Production',
  tagline: 'The Pride of Luo',
  domain: 'https://vjemma.site',
  primaryColor: '#7C3AED',
  accentColor: '#D4AF37',
  announcement: 'Pay seamlessly with MTN MoMo & Airtel Money via IntesaPay or GoSentePay. Instant activation in EAT (Uganda time).',
  supportEmail: 'vjemmaoffical22000@gmail.com',
  supportPhone: '+256 776 043 203',
  secondarySupportPhone: '+256 779 818 746',
  seoTitle: 'VJ Emma True Light Production – The Pride of Luo | Luo Movie Translations',
  seoDescription: 'Watch and download VJ Emma Luo translated movies, African cinema, Korean dramas, Chinese dramas, action, war, Christian movies and series on vjemma.site.',
  emailProvider: 'resend',
  emailFrom: 'noreply@vjemma.site',
  r2BucketName: process.env.R2_BUCKET_NAME || 'vjemma-movies',
  r2PublicMediaUrl: process.env.R2_PUBLIC_MEDIA_URL || 'https://pub-479958c54a6249db913bbfa5a6ebb275.r2.dev',
  r2UploadWorkerUrl: process.env.R2_UPLOAD_WORKER_URL || 'https://vjemma-upload.piwantonny.workers.dev',
  r2UploadPrefix: process.env.R2_NEW_UPLOAD_PREFIX || 'vjemma/uploads',
  socialLinks: DEFAULT_SOCIAL_LINKS,
};

function createInitialState(): DatabaseState {
  return {
    users: [],
    admins: [],
    sessions: [],
    categories: DEFAULT_CATEGORIES,
    movies: DEFAULT_MOVIES,
    plans: DEFAULT_PLANS,
    subscriptions: [],
    payments: [],
    gateways: DEFAULT_GATEWAYS,
    webhookEvents: [],
    likes: {},
    watchlists: {},
    watchProgress: {},
    comments: [
      {
        id: 'cmt_seed_1',
        movieId: 'mov_pride_of_luo',
        userId: 'sys_viewer_1',
        userName: 'Okello Moses',
        body: 'The Luo translation on this one is super clear and smooth on 4G mobile data!',
        status: 'visible',
        createdAt: '2026-12-27T15:20:00.000Z',
      },
      {
        id: 'cmt_seed_2',
        movieId: 'mov_joseon_crown',
        userId: 'sys_viewer_2',
        userName: 'Aciro Betty',
        body: 'Please bring Episode 4 soon, this Korean drama is amazing.',
        status: 'visible',
        createdAt: '2026-12-28T09:10:00.000Z',
      },
    ],
    commentReports: [],
    movieRequests: [],
    advertisements: [
      {
        id: 'ad_home_1',
        title: 'Subscribe to our Official YouTube Channel',
        targetUrl: 'https://www.youtube.com/@vjemmaofficial',
        placement: 'home_banner',
        description: 'Watch free official trailers and Luo premiere announcements every week.',
        isEnabled: true,
        impressions: 1240,
        clicks: 184,
      },
    ],
    banners: DEFAULT_BANNERS.map((b) => ({ ...b })),
    bannerSettings: { ...DEFAULT_BANNER_SETTINGS },
    adBookings: [],
    notifications: [
      {
        id: 'notif_1',
        userId: null,
        title: 'IntesaPay & GoSentePay Ready',
        body: 'Both IntesaPay Uganda and GoSentePay mobile money rails are configured in sandbox mode for safe preview.',
        isRead: false,
        createdAt: new Date().toISOString(),
      },
    ],
    uploads: [],
    auditLogs: [],
    settings: DEFAULT_SETTINGS,
    vault: {},
    policies: DEFAULT_LEGAL_POLICIES.map((p) => ({ ...p })),
    services: DEFAULT_BUSINESS_SERVICES.map((s) => ({ ...s, highlights: [...s.highlights] })),
  };
}

let cachedState: DatabaseState | null = null;

export function getDb(): DatabaseState {
  if (cachedState) return cachedState;
  try {
    if (fs.existsSync(DB_FILE)) {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<DatabaseState>;
      const initial = createInitialState();
      const mergedMovies = Array.isArray(parsed.movies) ? [...parsed.movies] : [...initial.movies];
      const existingIds = new Set(mergedMovies.map((m) => m.id));
      for (const legacy of LEGACY_CATALOG_MOVIES) {
        if (!existingIds.has(legacy.id)) {
          mergedMovies.unshift(legacy);
        }
      }
      const mergedSettings: WebsiteSettings = {
        ...initial.settings,
        ...(parsed.settings || {}),
        secondarySupportPhone: parsed.settings?.secondarySupportPhone || initial.settings.secondarySupportPhone,
        r2UploadWorkerUrl: parsed.settings?.r2UploadWorkerUrl || initial.settings.r2UploadWorkerUrl,
      };
      // Non-destructively upgrade untouched system policies to latest defaults & backfill any missing policy (including #12 Advertising Policy)
      const mergedPolicies: LegalPolicy[] = Array.isArray(parsed.policies)
        ? parsed.policies.map((p) => {
            const def = DEFAULT_LEGAL_POLICIES.find((d) => d.slug === p.slug);
            const hasContent = typeof p.content === 'string' && p.content.trim().length > 40;
            if (def && p.updatedBy === 'system' && p.version < def.version) {
              const prevHistory = Array.isArray(p.history) ? p.history : [];
              return {
                ...def,
                history: hasContent
                  ? [
                      {
                        version: p.version,
                        title: p.title,
                        summary: p.summary,
                        content: p.content,
                        effectiveDate: p.effectiveDate,
                        updatedAt: p.updatedAt,
                        updatedBy: p.updatedBy,
                      },
                      ...prevHistory,
                    ].slice(0, 15)
                  : prevHistory,
              };
            }
            return {
              ...p,
              content: hasContent ? p.content : def?.content || p.content,
              history: Array.isArray(p.history) ? p.history : [],
            };
          })
        : [];
      const existingPolicySlugs = new Set(mergedPolicies.map((p) => p.slug));
      for (const def of DEFAULT_LEGAL_POLICIES) {
        if (!existingPolicySlugs.has(def.slug)) {
          mergedPolicies.push({ ...def, history: [] });
        }
      }
      mergedPolicies.sort((a, b) => a.sortOrder - b.sortOrder);

      cachedState = {
        ...initial,
        ...parsed,
        movies: mergedMovies,
        settings: mergedSettings,
        banners: Array.isArray(parsed.banners) && parsed.banners.length > 0 ? parsed.banners : initial.banners,
        bannerSettings: parsed.bannerSettings ? { ...initial.bannerSettings, ...parsed.bannerSettings } : initial.bannerSettings,
        adBookings: Array.isArray(parsed.adBookings) ? parsed.adBookings : [],
        policies: mergedPolicies,
        services: Array.isArray(parsed.services) && parsed.services.length > 0 ? parsed.services : initial.services,
      };
      return cachedState;
    }
  } catch {
    // Fall back to fresh initial state if file is unreadable
  }
  cachedState = createInitialState();
  saveDb();
  return cachedState;
}

export function saveDb(): void {
  if (!cachedState) return;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmp = `${DB_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(cachedState, null, 2), 'utf8');
    fs.renameSync(tmp, DB_FILE);
  } catch {
    // Ignore write failure in read-only sandbox environments; state remains in memory
  }
}

export function logAudit(actor: string, action: string, target: string, details: string): void {
  const db = getDb();
  db.auditLogs.unshift({
    id: makeId('aud'),
    actor,
    action,
    target,
    details,
    createdAt: new Date().toISOString(),
  });
  if (db.auditLogs.length > 200) db.auditLogs.length = 200;
  saveDb();
}

export function getActiveSubscription(userId: string): SubscriptionRecord | null {
  const db = getDb();
  const now = Date.now();
  let changed = false;
  let active: SubscriptionRecord | null = null;

  for (const sub of db.subscriptions) {
    if (sub.userId !== userId) continue;
    if (sub.status === 'active' && new Date(sub.expiresAt).getTime() <= now) {
      sub.status = 'expired';
      changed = true;
    } else if (sub.status === 'active') {
      if (!active || new Date(sub.expiresAt).getTime() > new Date(active.expiresAt).getTime()) {
        active = sub;
      }
    }
  }
  if (changed) saveDb();
  return active;
}

export function sanitizeGateway(g: StoredGateway): PaymentGatewayConfig {
  return {
    id: g.id,
    providerKey: g.providerKey,
    displayName: g.displayName,
    mode: g.mode,
    isEnabled: g.isEnabled,
    baseUrl: g.baseUrl,
    collectionPath: g.collectionPath || '',
    statusPath: g.statusPath || '',
    merchantId: g.merchantId,
    hasApiKey: g.hasApiKey,
    hasSecretKey: g.hasSecretKey,
    hasWebhookSecret: g.hasWebhookSecret,
    maskedApiKey: g.maskedApiKey,
    supportedMethods: g.supportedMethods,
    lastTestStatus: g.lastTestStatus,
    lastTestAt: g.lastTestAt,
    docsUrl: g.docsUrl,
  };
}

export function sanitizeUser(user: StoredUser) {
  return {
    id: user.id,
    name: user.name,
    phone: user.phone,
    email: user.email,
    status: user.status,
    createdAt: user.createdAt,
    subscription: getActiveSubscription(user.id),
    policyConsent: user.policyConsent || null,
  };
}

export const VAULT_KEYS = [
  'r2AccountId',
  'r2AccessKeyId',
  'r2SecretAccessKey',
  'emailApiKey',
  'smtpHost',
  'smtpPort',
  'smtpUser',
  'smtpPassword',
  'transcoderWebhookSecret',
] as const;

export function getVaultStatus() {
  const db = getDb();
  const vault = db.vault || {};
  return VAULT_KEYS.map((key) => {
    const entry = vault[key];
    return {
      key,
      configured: Boolean(entry?.encrypted),
      masked: entry?.masked || '',
      updatedAt: entry?.updatedAt || null,
    };
  });
}
