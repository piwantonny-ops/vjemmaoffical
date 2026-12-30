import type {
  BannerCarouselSettings,
  Category,
  Movie,
  PaymentGatewayConfig,
  PromotionalBanner,
  SocialPlatformLink,
  SubscriptionPlan,
  SubscriptionRecord,
  WebsiteSettings,
} from '../src/types';
import { DEFAULT_BUSINESS_SERVICES, DEFAULT_LEGAL_POLICIES } from '../server/legalDefaults';
import { encryptSecret, makeId, maskSecret } from './crypto';
import type { DatabaseState, StoredGateway, StoredUser, WorkerEnv } from './types';
import { VAULT_KEYS } from './types';

export const DEFAULT_CATEGORIES: Category[] = [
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

// Real existing catalog items preserved read-only from piwantonny-ops/vjemma-site (zero R2 mutations)
export const LEGACY_CATALOG_MOVIES: Movie[] = [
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

export const DEFAULT_MOVIES: Movie[] = [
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
    renditions: [{ quality: 'Auto', format: 'HLS', url: SAMPLE_HLS_STREAM, sizeLabel: 'Adaptive HLS' }],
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
    renditions: [{ quality: 'Auto', format: 'HLS', url: SAMPLE_HLS_STREAM, sizeLabel: 'Adaptive HLS' }],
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

export const DEFAULT_PLANS: SubscriptionPlan[] = [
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

export const DEFAULT_BANNER_SETTINGS: BannerCarouselSettings = {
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

export const DEFAULT_BANNERS: PromotionalBanner[] = [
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

export const DEFAULT_SOCIAL_LINKS: SocialPlatformLink[] = [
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

function buildDefaultSettings(env: WorkerEnv): WebsiteSettings {
  return {
    siteName: 'VJ Emma True Light Production',
    tagline: 'The Pride of Luo',
    domain: (env.APP_URL || 'https://vjemma.site').replace(/\/$/, ''),
    primaryColor: '#7C3AED',
    accentColor: '#D4AF37',
    announcement:
      'Pay seamlessly with MTN MoMo & Airtel Money via IntesaPay or GoSentePay. Instant activation in EAT (Uganda time).',
    supportEmail: 'vjemmaoffical22000@gmail.com',
    supportPhone: '+256 776 043 203',
    secondarySupportPhone: '+256 779 818 746',
    seoTitle: 'VJ Emma True Light Production – The Pride of Luo | Luo Movie Translations',
    seoDescription:
      'Watch and download VJ Emma Luo translated movies, African cinema, Korean dramas, Chinese dramas, action, war, Christian movies and series on vjemma.site.',
    emailProvider: (env.EMAIL_PROVIDER === 'brevo' || env.EMAIL_PROVIDER === 'smtp' ? env.EMAIL_PROVIDER : 'resend'),
    emailFrom: env.EMAIL_FROM || 'noreply@vjemma.site',
    r2BucketName: env.R2_BUCKET_NAME || 'vjemma-movies',
    r2PublicMediaUrl: env.R2_PUBLIC_MEDIA_URL || 'https://pub-479958c54a6249db913bbfa5a6ebb275.r2.dev',
    r2UploadWorkerUrl: env.R2_UPLOAD_WORKER_URL || 'https://vjemma-upload.piwantonny.workers.dev',
    r2UploadPrefix: env.R2_NEW_UPLOAD_PREFIX || 'vjemma/uploads',
    socialLinks: DEFAULT_SOCIAL_LINKS.map((s) => ({ ...s })),
  };
}

async function buildDefaultGateways(env: WorkerEnv): Promise<StoredGateway[]> {
  const intesaKey = env.INTESAPAY_API_KEY?.trim() || '';
  const intesaHook = env.INTESAPAY_WEBHOOK_SECRET?.trim() || '';
  const gspKey = env.GOSENTEPAY_API_KEY?.trim() || '';
  const gspSecret = env.GOSENTEPAY_SECRET_KEY?.trim() || '';
  const sess = env.SESSION_SECRET;

  return [
    {
      id: 'gw_intesapay',
      providerKey: 'intesapay',
      displayName: 'IntesaPay Uganda',
      mode: env.INTESAPAY_ENV === 'live' ? 'live' : 'sandbox',
      isEnabled: true,
      baseUrl: env.INTESAPAY_BASE_URL || 'https://api-test.intesapay.io/api/v1',
      merchantId: '',
      hasApiKey: Boolean(intesaKey),
      hasSecretKey: Boolean(intesaHook),
      hasWebhookSecret: Boolean(intesaHook),
      maskedApiKey: intesaKey ? maskSecret(true, intesaKey.slice(-4)) : '',
      supportedMethods: ['MTN MoMo', 'Airtel Money', 'Visa / Mastercard'],
      lastTestStatus: null,
      lastTestAt: null,
      docsUrl: 'https://intesapay.io',
      encryptedApiKey: intesaKey ? await encryptSecret(intesaKey, sess) : undefined,
      encryptedWebhookSecret: intesaHook ? await encryptSecret(intesaHook, sess) : undefined,
    },
    {
      id: 'gw_gosentepay',
      providerKey: 'gosentepay',
      displayName: 'GoSentePay',
      mode: env.GOSENTEPAY_ENV === 'live' ? 'live' : 'sandbox',
      isEnabled: true,
      baseUrl: 'https://api.gosentepay.com/v1',
      merchantId: '',
      hasApiKey: Boolean(gspKey),
      hasSecretKey: Boolean(gspSecret),
      hasWebhookSecret: false,
      maskedApiKey: gspKey ? maskSecret(true, gspKey.slice(-4)) : '',
      supportedMethods: ['MTN MoMo', 'Airtel Money'],
      lastTestStatus: null,
      lastTestAt: null,
      docsUrl: 'https://www.gosentepay.com',
      encryptedApiKey: gspKey ? await encryptSecret(gspKey, sess) : undefined,
      encryptedSecretKey: gspSecret ? await encryptSecret(gspSecret, sess) : undefined,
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
}

export async function createInitialState(env: WorkerEnv): Promise<DatabaseState> {
  return {
    users: [],
    admins: [],
    sessions: [],
    categories: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
    movies: DEFAULT_MOVIES.map((m) => ({ ...m, categories: [...m.categories], renditions: [...m.renditions] })),
    plans: DEFAULT_PLANS.map((p) => ({ ...p })),
    subscriptions: [],
    payments: [],
    gateways: await buildDefaultGateways(env),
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
        body: 'Both IntesaPay Uganda and GoSentePay mobile money rails are configured in sandbox mode until you save live credentials.',
        isRead: false,
        createdAt: new Date().toISOString(),
      },
    ],
    uploads: [],
    auditLogs: [],
    settings: buildDefaultSettings(env),
    vault: {},
    policies: DEFAULT_LEGAL_POLICIES.map((p) => ({ ...p, history: [] })),
    services: DEFAULT_BUSINESS_SERVICES.map((s) => ({ ...s, highlights: [...s.highlights] })),
    passwordResets: {},
  };
}

function mergeHydratedState(parsed: Partial<DatabaseState>, initial: DatabaseState): DatabaseState {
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
    r2PublicMediaUrl: parsed.settings?.r2PublicMediaUrl || initial.settings.r2PublicMediaUrl,
    r2BucketName: parsed.settings?.r2BucketName || initial.settings.r2BucketName,
    r2UploadPrefix: parsed.settings?.r2UploadPrefix || initial.settings.r2UploadPrefix,
  };

  // Non-destructively upgrade untouched system policies to latest v2 defaults & backfill missing #12 Advertising Policy
  const mergedPolicies = Array.isArray(parsed.policies)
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

  return {
    ...initial,
    ...parsed,
    movies: mergedMovies,
    settings: mergedSettings,
    banners: Array.isArray(parsed.banners) && parsed.banners.length > 0 ? parsed.banners : initial.banners,
    bannerSettings: parsed.bannerSettings ? { ...initial.bannerSettings, ...parsed.bannerSettings } : initial.bannerSettings,
    adBookings: Array.isArray(parsed.adBookings) ? parsed.adBookings : [],
    policies: mergedPolicies,
    services: Array.isArray(parsed.services) && parsed.services.length > 0 ? parsed.services : initial.services,
    passwordResets: parsed.passwordResets && typeof parsed.passwordResets === 'object' ? parsed.passwordResets : {},
  };
}

export async function loadState(env: WorkerEnv): Promise<DatabaseState> {
  const initial = await createInitialState(env);
  const row = await env.DB.prepare('SELECT value_json FROM app_state_store WHERE state_key = ?1 LIMIT 1')
    .bind('main')
    .first<{ value_json: string }>();

  if (row?.value_json) {
    try {
      const parsed = JSON.parse(row.value_json) as Partial<DatabaseState>;
      const merged = mergeHydratedState(parsed, initial);
      return applyGatewayEnvFallbacks(merged, env);
    } catch {
      // Fall through to safe seed if row JSON is corrupted
    }
  }

  await saveState(env, initial);
  return initial;
}

/**
 * Reflect Worker secret bindings (`wrangler secret put`) in gateway status flags
 * without ever writing plaintext secrets into D1.
 */
function applyGatewayEnvFallbacks(db: DatabaseState, env: WorkerEnv): DatabaseState {
  for (const gw of db.gateways) {
    if (gw.providerKey === 'intesapay') {
      const k = env.INTESAPAY_API_KEY?.trim();
      const wh = env.INTESAPAY_WEBHOOK_SECRET?.trim();
      if (k && !gw.hasApiKey) {
        gw.hasApiKey = true;
        gw.maskedApiKey = maskSecret(true, k.slice(-4));
      }
      if (wh && !gw.hasWebhookSecret) {
        gw.hasWebhookSecret = true;
        gw.hasSecretKey = true;
      }
    }
    if (gw.providerKey === 'gosentepay') {
      const k = env.GOSENTEPAY_API_KEY?.trim();
      const sk = env.GOSENTEPAY_SECRET_KEY?.trim();
      if (k && !gw.hasApiKey) {
        gw.hasApiKey = true;
        gw.maskedApiKey = maskSecret(true, k.slice(-4));
      }
      if (sk && !gw.hasSecretKey) {
        gw.hasSecretKey = true;
      }
    }
  }
  return db;
}

export async function saveState(env: WorkerEnv, db: DatabaseState): Promise<void> {
  const nowIso = new Date().toISOString();
  const payloadJson = JSON.stringify(db);

  await env.DB.prepare(
    'INSERT INTO app_state_store (state_key, value_json, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(state_key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at'
  )
    .bind('main', payloadJson, nowIso)
    .run();

  // Best-effort parameterized sync into relational D1 tables so SQL queries/dashboards stay fresh.
  // Never fails the main request if an older migration subset is active.
  try {
    const stmts: D1PreparedStatement[] = [];

    stmts.push(
      env.DB.prepare(
        'INSERT INTO website_settings (setting_key, setting_value_json, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(setting_key) DO UPDATE SET setting_value_json = excluded.setting_value_json, updated_at = excluded.updated_at'
      ).bind('main', JSON.stringify(db.settings), nowIso)
    );

    stmts.push(
      env.DB.prepare(
        'INSERT INTO banner_carousel_settings (id, settings_json, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(id) DO UPDATE SET settings_json = excluded.settings_json, updated_at = excluded.updated_at'
      ).bind('default', JSON.stringify(db.bannerSettings), nowIso)
    );

    for (const c of db.categories) {
      stmts.push(
        env.DB.prepare(
          'INSERT INTO categories (id, name, slug, sort_order, is_visible, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT(id) DO UPDATE SET name = excluded.name, slug = excluded.slug, sort_order = excluded.sort_order, is_visible = excluded.is_visible'
        ).bind(c.id, c.name, c.slug, c.sortOrder, c.isVisible ? 1 : 0, nowIso)
      );
    }

    for (const p of db.plans) {
      stmts.push(
        env.DB.prepare(
          'INSERT INTO subscription_plans (id, name, duration_days, price_ugx, description, allow_downloads, max_quality, is_enabled, sort_order, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10) ON CONFLICT(id) DO UPDATE SET name = excluded.name, duration_days = excluded.duration_days, price_ugx = excluded.price_ugx, description = excluded.description, allow_downloads = excluded.allow_downloads, max_quality = excluded.max_quality, is_enabled = excluded.is_enabled, updated_at = excluded.updated_at'
        ).bind(p.id, p.name, p.durationDays, p.priceUgx, p.description, p.allowDownloads ? 1 : 0, p.maxQuality, p.isEnabled ? 1 : 0, p.durationDays, nowIso)
      );
    }

    for (const b of db.banners) {
      stmts.push(
        env.DB.prepare(
          'INSERT INTO promotional_banners (id, title, type, desktop_image_url, mobile_image_url, destination_url, display_mode, background_style, position_x, position_y, sort_order, duration_seconds, starts_at, ends_at, is_active, advertiser_name, business_name, ad_request_id, clicks, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21) ON CONFLICT(id) DO UPDATE SET title = excluded.title, type = excluded.type, desktop_image_url = excluded.desktop_image_url, mobile_image_url = excluded.mobile_image_url, destination_url = excluded.destination_url, display_mode = excluded.display_mode, background_style = excluded.background_style, position_x = excluded.position_x, position_y = excluded.position_y, sort_order = excluded.sort_order, duration_seconds = excluded.duration_seconds, starts_at = excluded.starts_at, ends_at = excluded.ends_at, is_active = excluded.is_active, clicks = excluded.clicks, updated_at = excluded.updated_at'
        ).bind(
          b.id,
          b.title,
          b.type,
          b.desktopImageUrl,
          b.mobileImageUrl || null,
          b.destinationUrl || '',
          b.displayMode,
          b.backgroundStyle,
          Math.round(b.positionX ?? 50),
          Math.round(b.positionY ?? 50),
          b.sortOrder,
          b.durationSeconds,
          b.startsAt || null,
          b.endsAt || null,
          b.isActive ? 1 : 0,
          b.advertiserName || null,
          b.businessName || null,
          b.adRequestId || null,
          b.clicks || 0,
          b.createdAt,
          b.updatedAt
        )
      );
    }

    for (const pol of db.policies) {
      stmts.push(
        env.DB.prepare(
          'INSERT INTO legal_policies (id, slug, title, category, summary, content, effective_date, version, is_published, sort_order, updated_at, updated_by) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12) ON CONFLICT(id) DO UPDATE SET title = excluded.title, summary = excluded.summary, content = excluded.content, effective_date = excluded.effective_date, version = excluded.version, is_published = excluded.is_published, sort_order = excluded.sort_order, updated_at = excluded.updated_at, updated_by = excluded.updated_by'
        ).bind(pol.id, pol.slug, pol.title, pol.category, pol.summary, pol.content, pol.effectiveDate, pol.version, pol.isPublished ? 1 : 0, pol.sortOrder, pol.updatedAt, pol.updatedBy)
      );
    }

    for (const s of db.services) {
      stmts.push(
        env.DB.prepare(
          'INSERT INTO business_services (id, slug, title, tagline, description, highlights_json, pricing_note, turnaround, contact_cta, is_enabled, sort_order) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11) ON CONFLICT(id) DO UPDATE SET title = excluded.title, tagline = excluded.tagline, description = excluded.description, highlights_json = excluded.highlights_json, pricing_note = excluded.pricing_note, turnaround = excluded.turnaround, contact_cta = excluded.contact_cta, is_enabled = excluded.is_enabled, sort_order = excluded.sort_order'
        ).bind(s.id, s.slug, s.title, s.tagline, s.description, JSON.stringify(s.highlights), s.pricingNote, s.turnaround, s.contactCta, s.isEnabled ? 1 : 0, s.sortOrder)
      );
    }

    if (stmts.length > 0 && typeof env.DB.batch === 'function') {
      await env.DB.batch(stmts);
    }
  } catch {
    // Relational mirror is best-effort; app_state_store holds the authoritative snapshot.
  }
}

export function logAudit(db: DatabaseState, actor: string, action: string, target: string, details: string): void {
  db.auditLogs.unshift({
    id: makeId('aud'),
    actor,
    action,
    target,
    details,
    createdAt: new Date().toISOString(),
  });
  if (db.auditLogs.length > 200) db.auditLogs.length = 200;
}

export function getActiveSubscription(db: DatabaseState, userId: string): { subscription: SubscriptionRecord | null; changed: boolean } {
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
  return { subscription: active, changed };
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

export function sanitizeUser(db: DatabaseState, user: StoredUser) {
  const { subscription } = getActiveSubscription(db, user.id);
  return {
    id: user.id,
    name: user.name,
    phone: user.phone,
    email: user.email,
    status: user.status,
    createdAt: user.createdAt,
    subscription,
    policyConsent: user.policyConsent || null,
  };
}

export function getVaultStatus(db: DatabaseState, env: WorkerEnv) {
  const vault = db.vault || {};
  const envPresence: Record<string, boolean> = {
    r2AccountId: Boolean(env.R2_ACCOUNT_ID),
    r2AccessKeyId: Boolean(env.R2_ACCESS_KEY_ID),
    r2SecretAccessKey: Boolean(env.R2_SECRET_ACCESS_KEY),
    emailApiKey: Boolean(env.EMAIL_API_KEY),
  };
  return VAULT_KEYS.map((key) => {
    const entry = vault[key];
    const fromEnv = Boolean(envPresence[key]);
    return {
      key,
      configured: Boolean(entry?.encrypted) || fromEnv,
      masked: entry?.masked || (fromEnv ? '••••••••worker-secret' : ''),
      updatedAt: entry?.updatedAt || null,
    };
  });
}

export function isSafeDestinationUrl(url: string): boolean {
  const trimmed = String(url || '').trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('/') || trimmed.startsWith('#')) return true;
  try {
    const u = new URL(trimmed);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isSafeImageSource(url: string): boolean {
  const trimmed = String(url || '').trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/')) return true;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)) {
    return trimmed.length <= 3_500_000;
  }
  try {
    const u = new URL(trimmed);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export function getGatewayEnvFallback(env: WorkerEnv, providerKey: string) {
  if (providerKey === 'intesapay') {
    return {
      apiKey: env.INTESAPAY_API_KEY?.trim() || undefined,
      webhookSecret: env.INTESAPAY_WEBHOOK_SECRET?.trim() || undefined,
    };
  }
  if (providerKey === 'gosentepay') {
    return {
      apiKey: env.GOSENTEPAY_API_KEY?.trim() || undefined,
      secretKey: env.GOSENTEPAY_SECRET_KEY?.trim() || undefined,
    };
  }
  return {};
}
