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

export interface UserProfile {
  id: string;
  name: string;
  phone: string;
  email: string;
  status: 'active' | 'suspended';
  createdAt: string;
  subscription: SubscriptionRecord | null;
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
  seoTitle: string;
  seoDescription: string;
  emailProvider: 'resend' | 'brevo' | 'smtp';
  emailFrom: string;
  r2BucketName: string;
  r2PublicMediaUrl: string;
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
