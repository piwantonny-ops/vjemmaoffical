export type ProcessingStatus = 'queued' | 'processing' | 'ready' | 'failed';
export type ContentType = 'movie' | 'series';
export type RequestStatus = 'pending' | 'under_review' | 'approved' | 'rejected' | 'completed';

export interface Category {
  id: string;
  name: string;
  slug: string;
  sortOrder: number;
  isVisible: boolean;
}

export interface SubtitleTrack {
  id: string;
  label: string;
  languageCode: string;
  url: string;
  format: 'vtt' | 'srt';
}

export interface VideoRendition {
  quality: '480p' | '720p' | '1080p' | 'Source' | 'Auto';
  format: 'HLS' | 'MP4' | 'WEBM' | 'DASH' | 'FLV' | 'TS' | 'MKV' | 'OGG' | 'MOV' | 'AVI' | 'YOUTUBE' | 'EXTERNAL';
  url: string;
  sizeLabel?: string;
}

export interface Episode {
  id: string;
  seasonNumber: number;
  episodeNumber: number;
  title: string;
  description: string;
  durationMinutes: number;
  thumbnailUrl?: string;
  renditions: VideoRendition[];
  processingStatus: ProcessingStatus;
}

export interface Movie {
  id: string;
  slug: string;
  title: string;
  description: string;
  contentType: ContentType;
  releaseYear: number;
  country: string;
  language: string;
  director: string;
  actors: string[];
  durationMinutes: number;
  videoQuality: string;
  sourceFormat: string;
  posterUrl?: string;
  bannerUrl?: string;
  trailerUrl?: string;
  categories: string[];
  isFeatured: boolean;
  isTrending: boolean;
  isPublished: boolean;
  viewsCount: number;
  likesCount: number;
  sharesCount: number;
  processingStatus: ProcessingStatus;
  subtitles: SubtitleTrack[];
  renditions: VideoRendition[];
  episodes?: Episode[];
  posterPalette?: [string, string, string];
  isLegacyR2?: boolean;
  r2Key?: string;
  createdAt: string;
}

export interface SubscriptionPlan {
  id: string;
  name: string;
  durationDays: number;
  priceUgx: number;
  description: string;
  allowDownloads: boolean;
  maxQuality: string;
  isEnabled: boolean;
}

export interface SubscriptionRecord {
  id: string;
  userId: string;
  planId: string;
  planName: string;
  status: 'active' | 'expired' | 'cancelled';
  startsAt: string;
  expiresAt: string;
  extendedByAdmin?: string;
  extensionReason?: string;
}

export interface PolicyConsentRecord {
  termsVersion: number;
  privacyVersion: number;
  acceptedAt: string;
  marketingOptIn: boolean;
}

export interface UserProfile {
  id: string;
  name: string;
  phone: string;
  email: string;
  status: 'active' | 'suspended';
  createdAt: string;
  subscription: SubscriptionRecord | null;
  policyConsent?: PolicyConsentRecord | null;
}

export interface PaymentRecord {
  id: string;
  userId: string;
  userName?: string;
  planId: string;
  planName: string;
  gatewayKey: string;
  providerRef: string;
  phone: string;
  amountUgx: number;
  currency: string;
  status: 'pending' | 'successful' | 'failed' | 'cancelled';
  failureReason?: string;
  verifiedServerSide: boolean;
  createdAt: string;
}

export interface PaymentGatewayConfig {
  id: string;
  providerKey: 'intesapay' | 'gosentepay' | 'intasend' | 'pesapal' | 'flutterwave';
  displayName: string;
  mode: 'sandbox' | 'live';
  isEnabled: boolean;
  baseUrl: string;
  collectionPath?: string;
  statusPath?: string;
  merchantId: string;
  hasApiKey: boolean;
  hasSecretKey: boolean;
  hasWebhookSecret: boolean;
  maskedApiKey: string;
  supportedMethods: string[];
  lastTestStatus: string | null;
  lastTestAt: string | null;
  docsUrl: string;
}

export interface CommentItem {
  id: string;
  movieId: string;
  userId: string;
  userName: string;
  body: string;
  status: 'visible' | 'hidden' | 'flagged';
  createdAt: string;
}

export interface MovieRequest {
  id: string;
  userId: string;
  userName: string;
  title: string;
  yearHint: string;
  notes: string;
  status: RequestStatus;
  adminNote: string;
  createdAt: string;
  updatedAt: string;
}

export interface Advertisement {
  id: string;
  title: string;
  targetUrl: string;
  placement: 'home_banner' | 'catalog_inline' | 'details_sidebar';
  description: string;
  isEnabled: boolean;
  impressions: number;
  clicks: number;
  startsAt?: string;
  endsAt?: string;
}

export type BannerDisplayMode = 'contain' | 'cover' | 'custom';
export type BannerBackgroundStyle = 'blur' | 'solid_purple' | 'solid_dark';
export type BannerType = 'movie_promo' | 'business_promo' | 'announcement' | 'paid_ad';
export type BannerHeightPreset = 'standard' | 'large' | 'cinema';

export interface PromotionalBanner {
  id: string;
  title: string;
  type: BannerType;
  desktopImageUrl: string;
  mobileImageUrl?: string;
  destinationUrl: string;
  displayMode: BannerDisplayMode;
  backgroundStyle: BannerBackgroundStyle;
  positionX: number; // 0-100 (%)
  positionY: number; // 0-100 (%)
  sortOrder: number;
  durationSeconds: number;
  startsAt?: string;
  endsAt?: string;
  isActive: boolean;
  advertiserName?: string;
  businessName?: string;
  adRequestId?: string;
  clicks: number;
  createdAt: string;
  updatedAt: string;
}

export interface BannerCarouselSettings {
  heightPreset: BannerHeightPreset;
  autoSlide: boolean;
  slideIntervalSeconds: number;
  showArrows: boolean;
  showDots: boolean;
  transition: 'slide' | 'fade';
  defaultDisplayMode: BannerDisplayMode;
  defaultBackgroundStyle: BannerBackgroundStyle;
  weeklyAdPriceUgx: number;
}

export interface AdBookingRequest {
  id: string;
  advertiserName: string;
  businessName: string;
  phone: string;
  email: string;
  imageUrl: string;
  destinationUrl: string;
  startDate: string;
  durationWeeks: number;
  weeklyPriceUgx: number;
  totalPriceUgx: number;
  description: string;
  status: 'pending' | 'approved' | 'rejected' | 'expired';
  paymentStatus: 'unpaid' | 'confirmed';
  paymentRef: string;
  adminNote: string;
  bannerId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SocialPlatformLink {
  id: string;
  platform: 'youtube' | 'tiktok' | 'facebook' | 'instagram' | 'telegram' | 'whatsapp' | 'x';
  label: string;
  handle: string;
  url: string;
  isEnabled: boolean;
  description: string;
}

export interface WatchProgressItem {
  movieId: string;
  episodeId?: string;
  positionSeconds: number;
  durationSeconds: number;
  updatedAt: string;
}

export interface NotificationItem {
  id: string;
  userId: string | null;
  title: string;
  body: string;
  isRead: boolean;
  createdAt: string;
}

export interface WebsiteSettings {
  siteName: string;
  tagline: string;
  domain: string;
  primaryColor: string;
  accentColor: string;
  announcement: string;
  supportEmail: string;
  supportPhone: string;
  secondarySupportPhone?: string;
  seoTitle: string;
  seoDescription: string;
  emailProvider: 'resend' | 'brevo' | 'smtp';
  emailFrom: string;
  r2BucketName: string;
  r2PublicMediaUrl: string;
  r2UploadWorkerUrl?: string;
  r2UploadPrefix: string;
  socialLinks: SocialPlatformLink[];
}

export interface VaultSecretStatus {
  key: string;
  configured: boolean;
  masked: string;
  updatedAt: string | null;
}

export interface UploadJob {
  id: string;
  filename: string;
  fileSizeBytes: number;
  chunkSizeBytes: number;
  totalParts: number;
  completedParts: number;
  failedParts: number;
  r2Key: string;
  status: 'pending' | 'uploading' | 'paused' | 'completed' | 'failed' | 'aborted';
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogItem {
  id: string;
  actor: string;
  action: string;
  target: string;
  details: string;
  createdAt: string;
}

export interface PolicyVersionSnapshot {
  version: number;
  title: string;
  summary: string;
  content: string;
  effectiveDate: string;
  updatedAt: string;
  updatedBy: string;
}

export interface LegalPolicy {
  id: string;
  slug: string;
  title: string;
  category: 'privacy' | 'commercial' | 'content' | 'support';
  summary: string;
  content: string;
  effectiveDate: string;
  version: number;
  isPublished: boolean;
  sortOrder: number;
  updatedAt: string;
  updatedBy: string;
  history?: PolicyVersionSnapshot[];
}

export interface BusinessService {
  id: string;
  slug: string;
  title: string;
  tagline: string;
  description: string;
  highlights: string[];
  pricingNote: string;
  turnaround: string;
  contactCta: string;
  isEnabled: boolean;
  sortOrder: number;
}


