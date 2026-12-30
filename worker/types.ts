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
  SubscriptionPlan,
  SubscriptionRecord,
  UploadJob,
  WebsiteSettings,
} from '../src/types';

export interface WorkerEnv {
  ASSETS: Fetcher;
  DB: D1Database;
  MOVIES_BUCKET?: R2Bucket;

  // Plain variables (wrangler.jsonc "vars")
  APP_URL?: string;
  R2_BUCKET_NAME?: string;
  R2_PUBLIC_MEDIA_URL?: string;
  R2_UPLOAD_WORKER_URL?: string;
  R2_NEW_UPLOAD_PREFIX?: string;
  GOSENTEPAY_ENV?: string;
  INTESAPAY_ENV?: string;
  INTESAPAY_BASE_URL?: string;
  EMAIL_PROVIDER?: string;
  EMAIL_FROM?: string;

  // Encrypted secrets (wrangler secret put)
  SESSION_SECRET?: string;
  ADMIN_PASSCODE?: string;
  R2_ACCOUNT_ID?: string;
  R2_ACCESS_KEY_ID?: string;
  R2_SECRET_ACCESS_KEY?: string;
  INTESAPAY_API_KEY?: string;
  INTESAPAY_WEBHOOK_SECRET?: string;
  GOSENTEPAY_API_KEY?: string;
  GOSENTEPAY_SECRET_KEY?: string;
  EMAIL_API_KEY?: string;
}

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
  parts: Record<
    number,
    { etag: string; sizeBytes: number; status: 'completed' | 'failed'; updatedAt: string }
  >;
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
  likes: Record<string, string[]>;
  watchlists: Record<string, string[]>;
  watchProgress: Record<
    string,
    Record<string, { episodeId?: string; positionSeconds: number; durationSeconds: number; updatedAt: string }>
  >;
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
  passwordResets?: Record<string, { userId: string; expiresAt: string; usedAt?: string; createdAt: string }>;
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
