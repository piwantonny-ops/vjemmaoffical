import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import {
  decryptSecret,
  encryptSecret,
  getActiveSubscription,
  getDb,
  getVaultStatus,
  hashPassword,
  hashToken,
  logAudit,
  makeId,
  maskSecret,
  sanitizeGateway,
  sanitizeUser,
  saveDb,
  type StoredAdmin,
  type StoredSession,
  type StoredUser,
  VAULT_KEYS,
  verifyPassword,
} from './server/store';
import { buildOtpAuthUri, generateBase32Secret, verifyTotpCode } from './server/totp';
import {
  initiateGatewayDeposit,
  testGatewayConnection,
  verifyGatewayTransaction,
  verifyIntesaPayWebhookSignature,
} from './server/payments';
import {
  createPresignedR2DownloadUrl,
  extractR2KeyFromUrl,
  type R2S3Config,
  testR2S3Connection,
} from './server/r2S3';
import type { PaymentRecord } from './src/types';

const PORT = Number(process.env.PORT) || 3000;
const app = express();

app.set('trust proxy', 1);
app.use(
  express.json({
    limit: '4mb',
    verify: (req, _res, buf) => {
      (req as Request & { rawBody?: Buffer }).rawBody = buf;
    },
  })
);

function getConfiguredR2Config(): R2S3Config | null {
  const db = getDb();
  const vault = db.vault || {};
  const accountId = decryptSecret(vault.r2AccountId?.encrypted || '') || process.env.R2_ACCOUNT_ID || '';
  const accessKeyId = decryptSecret(vault.r2AccessKeyId?.encrypted || '') || process.env.R2_ACCESS_KEY_ID || '';
  const secretAccessKey = decryptSecret(vault.r2SecretAccessKey?.encrypted || '') || process.env.R2_SECRET_ACCESS_KEY || '';
  const bucketName = (db.settings.r2BucketName || process.env.R2_BUCKET_NAME || 'vjemma-movies').trim();
  const publicUrl = (db.settings.r2PublicMediaUrl || process.env.R2_PUBLIC_MEDIA_URL || '').trim();
  if (!accountId || !accessKeyId || !secretAccessKey || !bucketName) return null;
  return { accountId, accessKeyId, secretAccessKey, bucketName, publicUrl };
}

// Security headers (no X-Frame-Options to stay compatible with AI Studio preview iframe)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

// Lightweight in-memory rate limiter for auth & payment endpoints
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimit(keyPrefix: string, maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${keyPrefix}:${req.ip || 'anon'}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (bucket.count >= maxRequests) {
      return res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
    }
    bucket.count += 1;
    next();
  };
}

function extractBearer(req: Request): string | null {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) return auth.slice(7).trim();
  return null;
}

function findSession(req: Request, expectedType?: 'user' | 'admin'): StoredSession | null {
  const token = extractBearer(req);
  if (!token) return null;
  const db = getDb();
  const hash = hashToken(token);
  const sess = db.sessions.find((s) => s.tokenHash === hash);
  if (!sess) return null;
  if (new Date(sess.expiresAt).getTime() <= Date.now()) {
    db.sessions = db.sessions.filter((s) => s.tokenHash !== hash);
    saveDb();
    return null;
  }
  if (expectedType && sess.subjectType !== expectedType) return null;
  return sess;
}

function createSession(subjectType: 'user' | 'admin', subjectId: string, req: Request): string {
  const db = getDb();
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const ua = String(req.headers['user-agent'] || 'Web Browser');
  const deviceLabel = /Android/i.test(ua)
    ? 'Android Mobile'
    : /iPhone|iPad/i.test(ua)
    ? 'iOS Device'
    : /Windows/i.test(ua)
    ? 'Windows Desktop'
    : /Mac/i.test(ua)
    ? 'Mac Desktop'
    : 'Web Browser';

  db.sessions.push({
    tokenHash: hashToken(rawToken),
    subjectType,
    subjectId,
    deviceLabel,
    ipAddress: req.ip || 'unknown',
    createdAt: new Date().toISOString(),
    expiresAt,
  });
  saveDb();
  return rawToken;
}

function requireUser(req: Request, res: Response, next: NextFunction) {
  const sess = findSession(req, 'user');
  if (!sess) return res.status(401).json({ error: 'Please sign in to continue.' });
  const user = getDb().users.find((u) => u.id === sess.subjectId);
  if (!user || user.status === 'suspended') {
    return res.status(403).json({ error: 'Account unavailable or suspended.' });
  }
  (req as Request & { authUser: StoredUser; authSession: StoredSession }).authUser = user;
  (req as Request & { authUser: StoredUser; authSession: StoredSession }).authSession = sess;
  next();
}

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const sess = findSession(req, 'admin');
  if (!sess) return res.status(401).json({ error: 'Administrator authentication required.' });
  const admin = getDb().admins.find((a) => a.id === sess.subjectId);
  if (!admin) return res.status(403).json({ error: 'Administrator access denied.' });
  (req as Request & { authAdmin: StoredAdmin }).authAdmin = admin;
  next();
}

// ---------- PUBLIC SEO & CRAWLER ENDPOINTS ----------

app.get('/robots.txt', (_req, res) => {
  res.type('text/plain').send(
    [
      'User-agent: *',
      'Allow: /',
      'Disallow: /admin',
      'Disallow: /api/admin',
      'Disallow: /api/stream',
      'Sitemap: https://vjemma.site/sitemap.xml',
    ].join('\n')
  );
});

app.get('/sitemap.xml', (_req, res) => {
  const db = getDb();
  const base = db.settings.domain.replace(/\/$/, '') || 'https://vjemma.site';
  const urls = [
    `<url><loc>${base}/</loc><changefreq>daily</changefreq><priority>1.0</priority></url>`,
    `<url><loc>${base}/services</loc><changefreq>monthly</changefreq><priority>0.7</priority></url>`,
    `<url><loc>${base}/advertise</loc><changefreq>monthly</changefreq><priority>0.7</priority></url>`,
    ...db.movies
      .filter((m) => m.isPublished)
      .map(
        (m) =>
          `<url><loc>${base}/movie/${encodeURIComponent(m.slug)}</loc><changefreq>weekly</changefreq><priority>0.8</priority></url>`
      ),
    ...db.policies
      .filter((p) => p.isPublished)
      .map(
        (p) =>
          `<url><loc>${base}/legal/${encodeURIComponent(p.slug)}</loc><changefreq>monthly</changefreq><priority>0.5</priority></url>`
      ),
  ];
  res
    .type('application/xml')
    .send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}</urlset>`);
});

// ---------- PUBLIC BOOTSTRAP & CATALOG ----------

app.get('/api/bootstrap', (_req, res) => {
  const db = getDb();
  const publishedMovies = db.movies.filter((m) => m.isPublished);
  const nowMs = Date.now();
  const activeBanners = [...(db.banners || [])]
    .filter((b) => {
      if (!b.isActive) return false;
      if (b.startsAt && new Date(b.startsAt).getTime() > nowMs) return false;
      if (b.endsAt && new Date(b.endsAt).getTime() < nowMs) return false;
      return true;
    })
    .sort((a, b) => a.sortOrder - b.sortOrder);

  res.json({
    settings: db.settings,
    categories: db.categories.filter((c) => c.isVisible).sort((a, b) => a.sortOrder - b.sortOrder),
    plans: db.plans.filter((p) => p.isEnabled),
    gateways: db.gateways.filter((g) => g.isEnabled).map(sanitizeGateway),
    movies: publishedMovies,
    advertisements: db.advertisements.filter((a) => a.isEnabled),
    banners: activeBanners,
    bannerSettings: db.bannerSettings,
    publicNotifications: db.notifications.filter((n) => n.userId === null).slice(0, 5),
    policies: [...db.policies].filter((p) => p.isPublished).sort((a, b) => a.sortOrder - b.sortOrder),
    services: [...db.services].filter((s) => s.isEnabled).sort((a, b) => a.sortOrder - b.sortOrder),
  });
});

app.get('/api/policies/:slug', (req, res) => {
  const db = getDb();
  const policy = db.policies.find((p) => p.slug === req.params.slug && p.isPublished);
  if (!policy) return res.status(404).json({ error: 'Policy page not found.' });
  res.json({ policy });
});

app.get('/api/movies/:slug', (req, res) => {
  const db = getDb();
  const movie = db.movies.find((m) => m.slug === req.params.slug || m.id === req.params.slug);
  if (!movie) return res.status(404).json({ error: 'Movie not found.' });
  const comments = db.comments.filter((c) => c.movieId === movie.id && c.status === 'visible');
  res.json({ movie, comments });
});

app.post('/api/movies/:id/share', (req, res) => {
  const schema = z.object({ platform: z.string().min(1).max(40) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid share platform.' });
  const db = getDb();
  const movie = db.movies.find((m) => m.id === req.params.id);
  if (!movie) return res.status(404).json({ error: 'Movie not found.' });
  movie.sharesCount += 1;
  saveDb();
  res.json({ sharesCount: movie.sharesCount });
});

app.post('/api/ads/:id/click', (req, res) => {
  const db = getDb();
  const ad = db.advertisements.find((a) => a.id === req.params.id);
  if (ad) {
    ad.clicks += 1;
    saveDb();
  }
  res.json({ ok: true });
});

app.post('/api/banners/:id/click', (req, res) => {
  const db = getDb();
  const banner = (db.banners || []).find((b) => b.id === req.params.id);
  if (banner) {
    banner.clicks = (banner.clicks || 0) + 1;
    saveDb();
  }
  res.json({ ok: true });
});

function isSafeDestinationUrl(url: string): boolean {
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

function isSafeImageSource(url: string): boolean {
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

// Public Paid Banner Advertising Booking Enquiry (manual review & payment confirmation required)
app.post('/api/ads/bookings', rateLimit('ad_booking', 8, 60_000), (req, res) => {
  const schema = z.object({
    advertiserName: z.string().min(2).max(120),
    businessName: z.string().min(2).max(140),
    phone: z.string().min(7).max(24),
    email: z.string().email().max(120).optional().or(z.literal('')),
    imageUrl: z.string().max(3_600_000).optional().default(''),
    destinationUrl: z.string().max(500).optional().default(''),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    durationWeeks: z.number().int().min(1).max(52),
    description: z.string().min(5).max(1000),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Please complete all required advertising booking fields (valid start date & duration in weeks).' });
  }
  if (parsed.data.imageUrl && !isSafeImageSource(parsed.data.imageUrl)) {
    return res.status(400).json({ error: 'Invalid banner image format or size (use PNG, JPG, or WebP up to 2.5 MB).' });
  }
  if (!isSafeDestinationUrl(parsed.data.destinationUrl)) {
    return res.status(400).json({ error: 'Destination link must start with https://, http://, or /' });
  }

  const db = getDb();
  const weeklyPrice = db.bannerSettings?.weeklyAdPriceUgx || 15000;
  const totalPrice = weeklyPrice * parsed.data.durationWeeks;
  const now = new Date().toISOString();

  const booking = {
    id: makeId('adb'),
    advertiserName: parsed.data.advertiserName.trim(),
    businessName: parsed.data.businessName.trim(),
    phone: parsed.data.phone.trim(),
    email: (parsed.data.email || '').trim().toLowerCase(),
    imageUrl: parsed.data.imageUrl.trim(),
    destinationUrl: parsed.data.destinationUrl.trim(),
    startDate: parsed.data.startDate,
    durationWeeks: parsed.data.durationWeeks,
    weeklyPriceUgx: weeklyPrice,
    totalPriceUgx: totalPrice,
    description: parsed.data.description.trim(),
    status: 'pending' as const,
    paymentStatus: 'unpaid' as const,
    paymentRef: '',
    adminNote: '',
    createdAt: now,
    updatedAt: now,
  };
  if (!db.adBookings) db.adBookings = [];
  db.adBookings.unshift(booking);
  logAudit('public_enquiry', 'AD_BOOKING_CREATED', booking.id, `${booking.businessName} requested ${booking.durationWeeks}w (UGX ${totalPrice.toLocaleString()})`);
  saveDb();

  res.status(201).json({
    booking: {
      id: booking.id,
      status: booking.status,
      paymentStatus: booking.paymentStatus,
      totalPriceUgx: booking.totalPriceUgx,
      weeklyPriceUgx: booking.weeklyPriceUgx,
    },
    message: `Booking enquiry received (${booking.durationWeeks} week(s) · UGX ${totalPrice.toLocaleString()}). Our team will review your advert and confirm payment before publishing.`,
  });
});

// ---------- CUSTOMER AUTHENTICATION ----------

app.post('/api/auth/register', rateLimit('register', 10, 60_000), (req, res) => {
  const schema = z.object({
    name: z.string().min(2).max(80),
    phone: z.string().min(9).max(20),
    email: z.string().email().max(120),
    password: z.string().min(6).max(120),
    termsAccepted: z.boolean().refine((v) => v === true, {
      message: 'Please read and accept the Terms and Conditions and Privacy Policy to create an account.',
    }),
    marketingOptIn: z.boolean().optional().default(false),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message;
    return res.status(400).json({
      error: firstIssue || 'Please fill in a valid name, phone number, email, password (6+ characters), and accept the Terms & Conditions.',
    });
  }
  const db = getDb();
  const emailLower = parsed.data.email.trim().toLowerCase();
  const phoneClean = parsed.data.phone.trim();
  if (db.users.some((u) => u.email === emailLower)) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }
  if (db.users.some((u) => u.phone === phoneClean)) {
    return res.status(409).json({ error: 'An account with this phone number already exists.' });
  }

  const termsPol = db.policies.find((p) => p.slug === 'terms-and-conditions');
  const privacyPol = db.policies.find((p) => p.slug === 'privacy-policy');
  const nowIso = new Date().toISOString();

  const user: StoredUser = {
    id: makeId('usr'),
    name: parsed.data.name.trim(),
    phone: phoneClean,
    email: emailLower,
    passwordHash: hashPassword(parsed.data.password),
    status: 'active',
    createdAt: nowIso,
    policyConsent: {
      termsVersion: termsPol?.version || 1,
      privacyVersion: privacyPol?.version || 1,
      acceptedAt: nowIso,
      marketingOptIn: Boolean(parsed.data.marketingOptIn),
    },
  };
  db.users.push(user);
  db.notifications.unshift({
    id: makeId('ntf'),
    userId: user.id,
    title: 'Welcome to VJ Emma True Light Production',
    body: 'Choose any subscription plan using IntesaPay or GoSentePay mobile money to stream & download in HD.',
    isRead: false,
    createdAt: new Date().toISOString(),
  });
  saveDb();

  const token = createSession('user', user.id, req);
  res.status(201).json({ token, user: sanitizeUser(user) });
});

app.post('/api/auth/login', rateLimit('login', 15, 60_000), (req, res) => {
  const schema = z.object({
    identifier: z.string().min(3).max(120),
    password: z.string().min(1).max(120),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter your email/phone and password.' });
  const db = getDb();
  const idLower = parsed.data.identifier.trim().toLowerCase();
  const user = db.users.find((u) => u.email === idLower || u.phone === parsed.data.identifier.trim());
  if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
    return res.status(401).json({ error: 'Incorrect email/phone or password.' });
  }
  if (user.status === 'suspended') {
    return res.status(403).json({ error: 'This account is suspended. Please contact support.' });
  }
  const token = createSession('user', user.id, req);
  res.json({ token, user: sanitizeUser(user) });
});

app.post('/api/auth/logout', (req, res) => {
  const token = extractBearer(req);
  if (token) {
    const db = getDb();
    const h = hashToken(token);
    db.sessions = db.sessions.filter((s) => s.tokenHash !== h);
    saveDb();
  }
  res.json({ ok: true });
});

app.get('/api/auth/me', requireUser, (req, res) => {
  const { authUser } = req as Request & { authUser: StoredUser };
  const db = getDb();
  const sessions = db.sessions
    .filter((s) => s.subjectType === 'user' && s.subjectId === authUser.id)
    .map((s) => ({
      id: s.tokenHash.slice(0, 12),
      deviceLabel: s.deviceLabel,
      ipAddress: s.ipAddress,
      createdAt: s.createdAt,
      expiresAt: s.expiresAt,
    }));

  res.json({
    user: sanitizeUser(authUser),
    likes: db.likes[authUser.id] || [],
    watchlist: db.watchlists[authUser.id] || [],
    watchProgress: db.watchProgress[authUser.id] || {},
    payments: db.payments.filter((p) => p.userId === authUser.id),
    requests: db.movieRequests.filter((r) => r.userId === authUser.id),
    notifications: db.notifications.filter((n) => n.userId === null || n.userId === authUser.id),
    sessions,
  });
});

app.patch('/api/auth/profile', requireUser, (req, res) => {
  const schema = z.object({
    name: z.string().min(2).max(80).optional(),
    phone: z.string().min(9).max(20).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid profile details.' });
  const { authUser } = req as Request & { authUser: StoredUser };
  if (parsed.data.name) authUser.name = parsed.data.name.trim();
  if (parsed.data.phone) authUser.phone = parsed.data.phone.trim();
  saveDb();
  res.json({ user: sanitizeUser(authUser) });
});

app.post('/api/auth/change-password', requireUser, (req, res) => {
  const schema = z.object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(6).max(120),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'New password must be at least 6 characters.' });
  const { authUser } = req as Request & { authUser: StoredUser };
  if (!verifyPassword(parsed.data.currentPassword, authUser.passwordHash)) {
    return res.status(400).json({ error: 'Current password is incorrect.' });
  }
  authUser.passwordHash = hashPassword(parsed.data.newPassword);
  saveDb();
  res.json({ ok: true });
});

app.post('/api/auth/sessions/revoke', requireUser, (req, res) => {
  const { authUser } = req as Request & { authUser: StoredUser };
  const schema = z.object({ sessionIdPrefix: z.string().min(6) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid session.' });
  const db = getDb();
  db.sessions = db.sessions.filter(
    (s) => !(s.subjectType === 'user' && s.subjectId === authUser.id && s.tokenHash.startsWith(parsed.data.sessionIdPrefix))
  );
  saveDb();
  res.json({ ok: true });
});

// ---------- USER INTERACTIONS (LIKES, WATCHLIST, COMMENTS, PROGRESS, REQUESTS) ----------

app.post('/api/movies/:id/like', requireUser, (req, res) => {
  const { authUser } = req as Request & { authUser: StoredUser };
  const db = getDb();
  const movie = db.movies.find((m) => m.id === req.params.id);
  if (!movie) return res.status(404).json({ error: 'Movie not found.' });
  const list = db.likes[authUser.id] || [];
  let liked = false;
  if (list.includes(movie.id)) {
    db.likes[authUser.id] = list.filter((id) => id !== movie.id);
    movie.likesCount = Math.max(0, movie.likesCount - 1);
  } else {
    db.likes[authUser.id] = [...list, movie.id];
    movie.likesCount += 1;
    liked = true;
  }
  saveDb();
  res.json({ liked, likesCount: movie.likesCount, likes: db.likes[authUser.id] });
});

app.post('/api/movies/:id/watchlist', requireUser, (req, res) => {
  const { authUser } = req as Request & { authUser: StoredUser };
  const db = getDb();
  const movie = db.movies.find((m) => m.id === req.params.id);
  if (!movie) return res.status(404).json({ error: 'Movie not found.' });
  const list = db.watchlists[authUser.id] || [];
  let saved = false;
  if (list.includes(movie.id)) {
    db.watchlists[authUser.id] = list.filter((id) => id !== movie.id);
  } else {
    db.watchlists[authUser.id] = [...list, movie.id];
    saved = true;
  }
  saveDb();
  res.json({ saved, watchlist: db.watchlists[authUser.id] });
});

app.post('/api/movies/:id/comments', requireUser, rateLimit('comment', 8, 60_000), (req, res) => {
  const schema = z.object({ body: z.string().min(2).max(500) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Comment must be between 2 and 500 characters.' });
  const { authUser } = req as Request & { authUser: StoredUser };
  const db = getDb();
  const movie = db.movies.find((m) => m.id === req.params.id);
  if (!movie) return res.status(404).json({ error: 'Movie not found.' });
  const comment = {
    id: makeId('cmt'),
    movieId: movie.id,
    userId: authUser.id,
    userName: authUser.name,
    body: parsed.data.body.trim(),
    status: 'visible' as const,
    createdAt: new Date().toISOString(),
  };
  db.comments.unshift(comment);
  saveDb();
  res.status(201).json({ comment });
});

app.post('/api/comments/:id/report', requireUser, (req, res) => {
  const schema = z.object({ reason: z.string().min(3).max(200) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Please provide a brief reason.' });
  const { authUser } = req as Request & { authUser: StoredUser };
  const db = getDb();
  const comment = db.comments.find((c) => c.id === req.params.id);
  if (!comment) return res.status(404).json({ error: 'Comment not found.' });
  comment.status = 'flagged';
  db.commentReports.push({
    id: makeId('rep'),
    commentId: comment.id,
    userId: authUser.id,
    reason: parsed.data.reason.trim(),
    createdAt: new Date().toISOString(),
  });
  saveDb();
  res.json({ ok: true });
});

app.post('/api/progress', requireUser, (req, res) => {
  const schema = z.object({
    movieId: z.string().min(1),
    episodeId: z.string().optional(),
    positionSeconds: z.number().min(0),
    durationSeconds: z.number().min(0),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid progress payload.' });
  const { authUser } = req as Request & { authUser: StoredUser };
  const db = getDb();
  if (!db.watchProgress[authUser.id]) db.watchProgress[authUser.id] = {};
  db.watchProgress[authUser.id][parsed.data.movieId] = {
    episodeId: parsed.data.episodeId,
    positionSeconds: Math.floor(parsed.data.positionSeconds),
    durationSeconds: Math.floor(parsed.data.durationSeconds),
    updatedAt: new Date().toISOString(),
  };
  saveDb();
  res.json({ ok: true });
});

app.post('/api/requests', requireUser, (req, res) => {
  const schema = z.object({
    title: z.string().min(2).max(120),
    yearHint: z.string().max(10).optional(),
    notes: z.string().max(400).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Please provide the movie title.' });
  const { authUser } = req as Request & { authUser: StoredUser };
  const db = getDb();
  const reqItem = {
    id: makeId('req'),
    userId: authUser.id,
    userName: authUser.name,
    title: parsed.data.title.trim(),
    yearHint: (parsed.data.yearHint || '').trim(),
    notes: (parsed.data.notes || '').trim(),
    status: 'pending' as const,
    adminNote: '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  db.movieRequests.unshift(reqItem);
  saveDb();
  res.status(201).json({ request: reqItem });
});

// ---------- PROTECTED STREAMING & DOWNLOAD AUTHORIZATION ----------

app.post('/api/stream/authorize', requireUser, async (req, res) => {
  const schema = z.object({
    movieId: z.string().min(1),
    episodeId: z.string().optional(),
    action: z.enum(['stream', 'download']).default('stream'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid request.' });
  const { authUser } = req as Request & { authUser: StoredUser };
  const sub = getActiveSubscription(authUser.id);
  if (!sub) {
    return res.status(402).json({ error: 'An active subscription is required to stream or download this movie.' });
  }
  const db = getDb();
  const movie = db.movies.find((m) => m.id === parsed.data.movieId);
  if (!movie) return res.status(404).json({ error: 'Movie not found.' });

  const plan = db.plans.find((p) => p.id === sub.planId);
  if (parsed.data.action === 'download' && plan && !plan.allowDownloads) {
    return res.status(403).json({ error: 'Your current plan does not include downloads.' });
  }

  movie.viewsCount += parsed.data.action === 'stream' ? 1 : 0;
  saveDb();

  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  const accessToken = crypto.randomBytes(16).toString('hex');
  const episode = parsed.data.episodeId ? movie.episodes?.find((e) => e.id === parsed.data.episodeId) : undefined;
  const renditions = episode?.renditions || movie.renditions;

  let downloadUrl: string | undefined;
  let downloadNotice: string | undefined;
  if (parsed.data.action === 'download') {
    const r2Cfg = getConfiguredR2Config();
    const rawTarget = movie.r2Key || renditions[0]?.url || '';
    const r2Key = rawTarget ? extractR2KeyFromUrl(rawTarget, db.settings.r2PublicMediaUrl) : '';
    if (r2Cfg && r2Key && !/^https?:\/\//i.test(r2Key)) {
      try {
        downloadUrl = await createPresignedR2DownloadUrl(r2Cfg, {
          key: r2Key,
          fileName: `${movie.title}${episode ? ` - S${episode.seasonNumber}E${episode.episodeNumber}` : ''}`,
          expiresSeconds: 900,
        });
        downloadNotice = 'Secure 15-minute Cloudflare R2 download link generated.';
      } catch {
        downloadNotice = 'Authorized for download. Direct R2 signing failed — verify R2 Vault credentials in /admin.';
      }
    } else {
      downloadNotice =
        'Short-lived download link authorized (valid 15 minutes). Add Cloudflare R2 API keys in /admin → R2 & Secrets Vault for signed private object downloads.';
    }
  }

  res.json({
    authorized: true,
    expiresAt,
    accessToken,
    action: parsed.data.action,
    renditions,
    downloadUrl,
    downloadNotice,
  });
});

// ---------- PAYMENTS (INTESAPAY + GOSENTEPAY + PLUGGABLE GATEWAYS) ----------

function activateSubscriptionForPayment(paymentId: string): void {
  const db = getDb();
  const payment = db.payments.find((p) => p.id === paymentId);
  if (!payment || payment.status === 'successful') return;
  const plan = db.plans.find((pl) => pl.id === payment.planId);
  if (!plan) return;

  payment.status = 'successful';
  payment.verifiedServerSide = true;

  const existing = getActiveSubscription(payment.userId);
  const baseMs = existing ? Math.max(Date.now(), new Date(existing.expiresAt).getTime()) : Date.now();
  const startsAt = new Date(baseMs).toISOString();
  const expiresAt = new Date(baseMs + plan.durationDays * 24 * 60 * 60 * 1000).toISOString();

  db.subscriptions.push({
    id: makeId('sub'),
    userId: payment.userId,
    planId: plan.id,
    planName: plan.name,
    status: 'active',
    startsAt,
    expiresAt,
  });

  db.notifications.unshift({
    id: makeId('ntf'),
    userId: payment.userId,
    title: 'Subscription Activated',
    body: `${plan.name} verified via ${payment.gatewayKey.toUpperCase()} (${payment.providerRef}). Enjoy streaming!`,
    isRead: false,
    createdAt: new Date().toISOString(),
  });
  saveDb();
}

app.post('/api/payments/initiate', requireUser, rateLimit('pay', 12, 60_000), async (req, res) => {
  const schema = z.object({
    planId: z.string().min(1),
    gatewayKey: z.enum(['intesapay', 'gosentepay', 'intasend', 'pesapal', 'flutterwave']),
    phone: z.string().min(9).max(20),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Please select a plan, gateway, and valid Uganda phone number.' });

  const { authUser } = req as Request & { authUser: StoredUser };
  const db = getDb();
  const plan = db.plans.find((p) => p.id === parsed.data.planId && p.isEnabled);
  if (!plan) return res.status(404).json({ error: 'Selected plan is unavailable.' });
  const gateway = db.gateways.find((g) => g.providerKey === parsed.data.gatewayKey && g.isEnabled);
  if (!gateway) return res.status(400).json({ error: 'Selected payment gateway is disabled.' });

  const ref = `VJE-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const payment: PaymentRecord = {
    id: makeId('pay'),
    userId: authUser.id,
    userName: authUser.name,
    planId: plan.id,
    planName: plan.name,
    gatewayKey: gateway.providerKey,
    providerRef: ref,
    phone: parsed.data.phone.trim(),
    amountUgx: plan.priceUgx,
    currency: 'UGX',
    status: 'pending',
    verifiedServerSide: false,
    createdAt: new Date().toISOString(),
  };
  db.payments.unshift(payment);
  saveDb();

  const origin = process.env.APP_URL?.replace(/\/$/, '') || `${req.protocol}://${req.get('host') || 'vjemma.site'}`;
  const callbackUrl = `${origin}/api/payments/webhooks/${gateway.providerKey}`;

  // When gateway is switched to Live mode, call the real server-side provider adapter — never simulate live payments.
  if (gateway.mode === 'live') {
    const result = await initiateGatewayDeposit(gateway, {
      amountUgx: payment.amountUgx,
      phone: payment.phone,
      email: authUser.email,
      ref: payment.providerRef,
      callbackUrl,
    });
    if (!result.ok) {
      payment.status = 'failed';
      payment.failureReason = result.message;
      saveDb();
    }
    return res.status(result.ok ? 201 : 400).json({
      payment,
      mode: result.mode,
      ok: result.ok,
      message: result.message,
      endpointPreview: result.endpointUsed || gateway.baseUrl,
    });
  }

  // Explicit Sandbox Preview mode only (no real money charged)
  res.status(201).json({
    payment,
    mode: 'sandbox',
    ok: true,
    message: `${gateway.displayName} is running in Sandbox Preview Mode (no real money charged). Add your live credentials and switch to Live inside /admin → Payments & Plans to charge real phones.`,
    endpointPreview:
      gateway.providerKey === 'intesapay'
        ? `${gateway.baseUrl}${gateway.collectionPath ? `/${gateway.collectionPath.replace(/^\//, '')}` : ' (set collection path in /admin)'} · X-API-Key`
        : gateway.providerKey === 'gosentepay'
        ? `${gateway.baseUrl}/deposit · Bearer + secret_key`
        : gateway.baseUrl,
  });
});

// Sandbox verification endpoint (mimics server-side webhook + transaction-status cross-check)
app.post('/api/payments/:id/sandbox-verify', requireUser, (req, res) => {
  const schema = z.object({ outcome: z.enum(['successful', 'failed']) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid outcome.' });
  const { authUser } = req as Request & { authUser: StoredUser };
  const db = getDb();
  const payment = db.payments.find((p) => p.id === req.params.id && p.userId === authUser.id);
  if (!payment) return res.status(404).json({ error: 'Transaction not found.' });
  if (payment.status === 'successful') {
    return res.json({ payment, subscription: getActiveSubscription(authUser.id), alreadyProcessed: true });
  }

  db.webhookEvents.unshift({
    id: makeId('wh'),
    gatewayKey: payment.gatewayKey,
    providerRef: payment.providerRef,
    payload: { ref: payment.providerRef, status: parsed.data.outcome, amount: payment.amountUgx, source: 'sandbox_verifier' },
    processed: true,
    receivedAt: new Date().toISOString(),
  });

  if (parsed.data.outcome === 'successful') {
    activateSubscriptionForPayment(payment.id);
  } else {
    payment.status = 'failed';
    payment.failureReason = 'Customer declined or cancelled mobile money prompt (sandbox).';
    saveDb();
  }

  res.json({ payment, subscription: getActiveSubscription(authUser.id) });
});

// Official webhook receivers (idempotent, HMAC check for IntesaPay when secret configured, respond HTTP 200 promptly, then cross-verify via provider API)
function handlePaymentWebhook(req: Request, res: Response, providerOverride?: string): void {
  const provider = String(providerOverride || req.params.provider || '').toLowerCase();
  const db = getDb();
  const body = (req.body || {}) as Record<string, unknown>;
  const nested = body.data && typeof body.data === 'object' ? (body.data as Record<string, unknown>) : {};
  const ref = String(
    body.merchantReference || nested.merchantReference || body.ref || body.reference || body.api_ref || ''
  ).trim();

  const gwConfig = db.gateways.find((g) => g.providerKey === provider);
  if (provider === 'intesapay' && gwConfig?.encryptedWebhookSecret) {
    const signingSecret = decryptSecret(gwConfig.encryptedWebhookSecret);
    const sigHeader = String(
      req.headers['x-intesapay-signature'] ||
        req.headers['x-webhook-signature'] ||
        req.headers['intesapay-signature'] ||
        ''
    );
    const rawBody = (req as Request & { rawBody?: Buffer }).rawBody || JSON.stringify(body);
    if (signingSecret && sigHeader && !verifyIntesaPayWebhookSignature(rawBody, sigHeader, signingSecret)) {
      logAudit('webhook_verifier', 'WEBHOOK_SIGNATURE_REJECTED', ref || provider, 'Invalid IntesaPay HMAC-SHA256 signature.');
      res.status(401).json({ error: 'Invalid webhook signature.' });
      return;
    }
  }

  const eventId = makeId('wh');
  db.webhookEvents.unshift({
    id: eventId,
    gatewayKey: provider,
    providerRef: ref,
    payload: body,
    processed: false,
    receivedAt: new Date().toISOString(),
  });
  saveDb();

  // Respond HTTP 200 immediately as required by GoSentePay, IntesaPay & standard mobile money webhooks
  res.status(200).json({ received: true });

  // Asynchronous server-side cross-verification — never trust webhook payload alone
  if (ref) {
    setImmediate(async () => {
      try {
        const currentDb = getDb();
        const payment = currentDb.payments.find((p) => p.providerRef === ref && p.gatewayKey === provider);
        const gw = currentDb.gateways.find((g) => g.providerKey === provider);
        if (!payment || !gw || payment.status === 'successful') return;
        const verify = await verifyGatewayTransaction(gw, ref);
        const ev = currentDb.webhookEvents.find((e) => e.id === eventId);
        if (verify.verified && verify.transactionStatus === 'successful') {
          const amountOk =
            typeof verify.amount !== 'number' || Number.isNaN(verify.amount) || Math.round(verify.amount) >= payment.amountUgx;
          if (amountOk) {
            activateSubscriptionForPayment(payment.id);
            if (ev) ev.processed = true;
            logAudit('webhook_verifier', 'PAYMENT_VERIFIED', payment.providerRef, `Verified ${payment.gatewayKey} UGX ${payment.amountUgx}`);
          } else {
            payment.status = 'failed';
            payment.failureReason = 'Provider verified amount did not match plan price.';
            logAudit('webhook_verifier', 'PAYMENT_AMOUNT_MISMATCH', payment.providerRef, `Expected ${payment.amountUgx}, got ${verify.amount}`);
          }
          saveDb();
        } else if (verify.verified === false && verify.transactionStatus === 'failed') {
          payment.status = 'failed';
          payment.failureReason = 'Provider confirmed transaction failed.';
          if (ev) ev.processed = true;
          saveDb();
        }
      } catch (err) {
        console.error('Webhook verification error:', err);
      }
    });
  }
}

app.post('/api/payments/webhooks/:provider', (req, res) => handlePaymentWebhook(req, res));
// Legacy callback aliases preserved from piwantonny-ops/vjemma-site
app.post('/api/gosentepay/callback', (req, res) => handlePaymentWebhook(req, res, 'gosentepay'));
app.post('/api/intesapay/callback', (req, res) => handlePaymentWebhook(req, res, 'intesapay'));

// ---------- ADMIN ACCESS (HIDDEN /admin ROUTE) ----------

app.get('/api/admin/status', (req, res) => {
  const db = getDb();
  const envPasscodeSet = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
  const needsSetup = !envPasscodeSet && db.admins.length === 0;
  const sess = findSession(req, 'admin');
  const admin = sess ? db.admins.find((a) => a.id === sess.subjectId) : null;
  res.json({
    needsSetup,
    envPasscodeSet,
    authenticated: Boolean(admin),
    admin: admin
      ? { id: admin.id, name: admin.name, email: admin.email, role: admin.role, totpEnabled: Boolean(admin.totpEnabled) }
      : null,
  });
});

// First-run one-time admin claim (locked once an admin exists or ADMIN_PASSCODE is configured)
app.post('/api/admin/setup', rateLimit('admin_setup', 6, 60_000), (req, res) => {
  const db = getDb();
  if (process.env.ADMIN_PASSCODE?.trim() || db.admins.length > 0) {
    return res.status(403).json({ error: 'Admin account is already configured.' });
  }
  const schema = z.object({
    name: z.string().min(2).max(80),
    email: z.string().email().max(120),
    password: z.string().min(8).max(120),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter a name, valid email, and strong password (8+ chars).' });

  const admin: StoredAdmin = {
    id: makeId('adm'),
    name: parsed.data.name.trim(),
    email: parsed.data.email.trim().toLowerCase(),
    passwordHash: hashPassword(parsed.data.password),
    role: 'super_admin',
    totpEnabled: false,
    lastLoginAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
  };
  db.admins.push(admin);
  logAudit(admin.email, 'ADMIN_SETUP', admin.id, 'Initial super administrator account claimed.');
  saveDb();

  const token = createSession('admin', admin.id, req);
  res.status(201).json({
    token,
    admin: { id: admin.id, name: admin.name, email: admin.email, role: admin.role },
  });
});

app.post('/api/admin/login', rateLimit('admin_login', 10, 60_000), (req, res) => {
  const schema = z.object({
    email: z.string().email().max(120),
    password: z.string().min(1).max(120),
    totpCode: z.string().max(12).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter administrator email and password.' });
  const db = getDb();
  const envPass = process.env.ADMIN_PASSCODE?.trim();
  const emailLower = parsed.data.email.trim().toLowerCase();

  let admin = db.admins.find((a) => a.email === emailLower);
  const envAuthorized = Boolean(envPass && parsed.data.password === envPass);

  if (envAuthorized && !admin) {
    admin = {
      id: makeId('adm'),
      name: 'Owner Admin',
      email: emailLower,
      passwordHash: hashPassword(envPass!),
      role: 'super_admin',
      totpEnabled: false,
      lastLoginAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    };
    db.admins.push(admin);
  } else if (!envAuthorized && (!admin || !verifyPassword(parsed.data.password, admin.passwordHash))) {
    return res.status(401).json({ error: 'Invalid administrator credentials.' });
  }

  // Enforce TOTP two-factor authentication when enabled on the admin account
  if (admin!.totpEnabled && admin!.totpSecretEncrypted) {
    const code = (parsed.data.totpCode || '').trim();
    if (!code) {
      return res.json({ totpRequired: true, message: 'Enter the 6-digit code from your authenticator app.' });
    }
    const secret = decryptSecret(admin!.totpSecretEncrypted);
    if (!secret || !verifyTotpCode(secret, code)) {
      logAudit(admin!.email, 'ADMIN_2FA_FAILED', admin!.id, `Invalid 2FA code from ${req.ip}`);
      saveDb();
      return res.status(401).json({ error: 'Invalid 6-digit authenticator code.', totpRequired: true });
    }
  }

  admin!.lastLoginAt = new Date().toISOString();
  logAudit(admin!.email, 'ADMIN_LOGIN', admin!.id, `Signed in from ${req.ip}${admin!.totpEnabled ? ' (2FA verified)' : ''}`);
  saveDb();
  const token = createSession('admin', admin!.id, req);
  res.json({
    token,
    admin: { id: admin!.id, name: admin!.name, email: admin!.email, role: admin!.role, totpEnabled: Boolean(admin!.totpEnabled) },
  });
});

// Admin TOTP Two-Factor Authentication (Google Authenticator / Authy compatible)
app.post('/api/admin/totp/setup', requireAdmin, (req, res) => {
  const { authAdmin } = req as Request & { authAdmin: StoredAdmin };
  const secret = generateBase32Secret(20);
  authAdmin.totpPendingSecretEncrypted = encryptSecret(secret);
  saveDb();
  const otpAuthUri = buildOtpAuthUri(authAdmin.email, secret, 'VJ Emma True Light Admin');
  res.json({ secret, otpAuthUri });
});

app.post('/api/admin/totp/enable', requireAdmin, (req, res) => {
  const { authAdmin } = req as Request & { authAdmin: StoredAdmin };
  const schema = z.object({ code: z.string().min(6).max(10) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter the 6-digit code from your authenticator app.' });
  const pending = decryptSecret(authAdmin.totpPendingSecretEncrypted || '');
  if (!pending) return res.status(400).json({ error: 'Start 2FA setup first to generate a secret key.' });
  if (!verifyTotpCode(pending, parsed.data.code)) {
    return res.status(400).json({ error: 'Code does not match. Check your phone clock and try again.' });
  }
  authAdmin.totpSecretEncrypted = authAdmin.totpPendingSecretEncrypted;
  authAdmin.totpPendingSecretEncrypted = undefined;
  authAdmin.totpEnabled = true;
  logAudit(authAdmin.email, 'ADMIN_2FA_ENABLED', authAdmin.id, 'Enabled TOTP two-factor authentication.');
  saveDb();
  res.json({ ok: true, totpEnabled: true });
});

app.post('/api/admin/totp/disable', requireAdmin, (req, res) => {
  const { authAdmin } = req as Request & { authAdmin: StoredAdmin };
  const schema = z.object({ code: z.string().min(6).max(10) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter your current 6-digit authenticator code to disable 2FA.' });
  const activeSecret = decryptSecret(authAdmin.totpSecretEncrypted || '');
  if (activeSecret && !verifyTotpCode(activeSecret, parsed.data.code)) {
    return res.status(401).json({ error: 'Invalid 6-digit authenticator code.' });
  }
  authAdmin.totpEnabled = false;
  authAdmin.totpSecretEncrypted = undefined;
  authAdmin.totpPendingSecretEncrypted = undefined;
  logAudit(authAdmin.email, 'ADMIN_2FA_DISABLED', authAdmin.id, 'Disabled TOTP two-factor authentication.');
  saveDb();
  res.json({ ok: true, totpEnabled: false });
});

app.get('/api/admin/overview', requireAdmin, (req, res) => {
  const { authAdmin } = req as Request & { authAdmin: StoredAdmin };
  const db = getDb();
  const activeSubs = db.users.filter((u) => getActiveSubscription(u.id) !== null).length;
  const expiredSubs = db.subscriptions.filter((s) => s.status === 'expired').length;
  const totalRevenueUgx = db.payments
    .filter((p) => p.status === 'successful')
    .reduce((sum, p) => sum + p.amountUgx, 0);
  const totalEpisodes = db.movies.reduce((sum, m) => sum + (m.episodes?.length || 0), 0);

  res.json({
    admin: {
      id: authAdmin.id,
      name: authAdmin.name,
      email: authAdmin.email,
      role: authAdmin.role,
      totpEnabled: Boolean(authAdmin.totpEnabled),
    },
    metrics: {
      totalCustomers: db.users.length,
      activeSubscribers: activeSubs,
      expiredSubscribers: expiredSubs,
      totalMovies: db.movies.filter((m) => m.contentType === 'movie').length,
      totalSeries: db.movies.filter((m) => m.contentType === 'series').length,
      totalEpisodes,
      totalRevenueUgx,
      pendingRequests: db.movieRequests.filter((r) => r.status === 'pending').length,
    },
    movies: db.movies,
    categories: db.categories.sort((a, b) => a.sortOrder - b.sortOrder),
    customers: db.users.map(sanitizeUser),
    plans: db.plans,
    payments: db.payments,
    gateways: db.gateways.map(sanitizeGateway),
    webhookEvents: db.webhookEvents.slice(0, 30),
    requests: db.movieRequests,
    comments: db.comments,
    advertisements: db.advertisements,
    banners: [...(db.banners || [])].sort((a, b) => a.sortOrder - b.sortOrder),
    bannerSettings: db.bannerSettings,
    adBookings: db.adBookings || [],
    uploads: db.uploads.map((u) => ({
      id: u.id,
      filename: u.filename,
      fileSizeBytes: u.fileSizeBytes,
      chunkSizeBytes: u.chunkSizeBytes,
      totalParts: u.totalParts,
      completedParts: Object.values(u.parts).filter((p) => p.status === 'completed').length,
      failedParts: Object.values(u.parts).filter((p) => p.status === 'failed').length,
      r2Key: u.r2Key,
      status: u.status,
      createdAt: u.createdAt,
      updatedAt: u.updatedAt,
    })),
    settings: db.settings,
    vaultStatus: getVaultStatus(),
    policies: [...db.policies].sort((a, b) => a.sortOrder - b.sortOrder),
    services: [...db.services].sort((a, b) => a.sortOrder - b.sortOrder),
    auditLogs: db.auditLogs.slice(0, 80),
  });
});

// Admin Movies CRUD
app.post('/api/admin/movies', requireAdmin, (req, res) => {
  const { authAdmin } = req as Request & { authAdmin: StoredAdmin };
  const schema = z.object({
    title: z.string().min(2).max(140),
    description: z.string().min(5).max(2000),
    contentType: z.enum(['movie', 'series']).default('movie'),
    releaseYear: z.number().int().min(1950).max(2035),
    country: z.string().max(60).default('Uganda'),
    language: z.string().max(60).default('Luo Translated'),
    director: z.string().max(100).default('VJ Emma True Light'),
    actors: z.array(z.string()).default([]),
    durationMinutes: z.number().int().min(1).max(600).default(110),
    videoQuality: z.string().default('1080p'),
    sourceFormat: z.string().default('HLS'),
    videoUrl: z.string().max(500).optional(),
    trailerUrl: z.string().max(500).optional(),
    categories: z.array(z.string()).default(['luo-translated']),
    isFeatured: z.boolean().default(false),
    isPublished: z.boolean().default(true),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Please complete all required movie details.' });
  const db = getDb();
  const slug =
    parsed.data.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') +
    '-' +
    crypto.randomBytes(2).toString('hex');

  const movie = {
    id: makeId('mov'),
    slug,
    title: parsed.data.title.trim(),
    description: parsed.data.description.trim(),
    contentType: parsed.data.contentType,
    releaseYear: parsed.data.releaseYear,
    country: parsed.data.country,
    language: parsed.data.language,
    director: parsed.data.director,
    actors: parsed.data.actors,
    durationMinutes: parsed.data.durationMinutes,
    videoQuality: parsed.data.videoQuality,
    sourceFormat: parsed.data.sourceFormat,
    trailerUrl: parsed.data.trailerUrl || '',
    categories: parsed.data.categories,
    isFeatured: parsed.data.isFeatured,
    isTrending: false,
    isPublished: parsed.data.isPublished,
    viewsCount: 0,
    likesCount: 0,
    sharesCount: 0,
    processingStatus: 'ready' as const,
    subtitles: [],
    renditions: parsed.data.videoUrl
      ? [{ quality: 'Auto' as const, format: (parsed.data.sourceFormat as 'HLS') || 'MP4', url: parsed.data.videoUrl }]
      : [{ quality: 'Auto' as const, format: 'HLS' as const, url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8' }],
    posterPalette: ['#6D28D9', '#160B2C', '#D4AF37'] as [string, string, string],
    createdAt: new Date().toISOString(),
  };
  db.movies.unshift(movie);
  logAudit(authAdmin.email, 'MOVIE_CREATE', movie.id, `Added "${movie.title}" (${movie.sourceFormat})`);
  saveDb();
  res.status(201).json({ movie });
});

app.patch('/api/admin/movies/:id', requireAdmin, (req, res) => {
  const { authAdmin } = req as Request & { authAdmin: StoredAdmin };
  const schema = z.object({
    title: z.string().min(2).max(160).optional(),
    description: z.string().min(2).max(3000).optional(),
    contentType: z.enum(['movie', 'series']).optional(),
    releaseYear: z.number().int().min(1950).max(2035).optional(),
    country: z.string().max(60).optional(),
    language: z.string().max(60).optional(),
    director: z.string().max(120).optional(),
    actors: z.array(z.string().max(80)).optional(),
    durationMinutes: z.number().int().min(1).max(1200).optional(),
    videoQuality: z.string().max(24).optional(),
    sourceFormat: z.string().max(24).optional(),
    videoUrl: z.string().max(600).optional(),
    trailerUrl: z.string().max(600).optional(),
    posterUrl: z.string().max(600).optional(),
    bannerUrl: z.string().max(600).optional(),
    categories: z.array(z.string().max(60)).optional(),
    isFeatured: z.boolean().optional(),
    isTrending: z.boolean().optional(),
    isPublished: z.boolean().optional(),
    processingStatus: z.enum(['queued', 'processing', 'ready', 'failed']).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid movie update fields.' });
  const db = getDb();
  const movie = db.movies.find((m) => m.id === req.params.id);
  if (!movie) return res.status(404).json({ error: 'Movie not found.' });

  const { videoUrl, ...rest } = parsed.data;
  Object.assign(movie, rest);
  if (typeof videoUrl === 'string' && videoUrl.trim()) {
    const cleanUrl = videoUrl.trim();
    const fmt = (parsed.data.sourceFormat || movie.sourceFormat || 'HLS') as 'HLS';
    if (movie.renditions.length > 0) {
      movie.renditions[0] = { ...movie.renditions[0], format: fmt, url: cleanUrl };
    } else {
      movie.renditions = [{ quality: 'Auto', format: fmt, url: cleanUrl }];
    }
  }
  logAudit(authAdmin.email, 'MOVIE_UPDATE', movie.id, `Updated "${movie.title}"`);
  saveDb();
  res.json({ movie });
});

app.post('/api/admin/movies/:id/episodes', requireAdmin, (req, res) => {
  const { authAdmin } = req as Request & { authAdmin: StoredAdmin };
  const schema = z.object({
    seasonNumber: z.number().int().min(1).max(100),
    episodeNumber: z.number().int().min(1).max(999),
    title: z.string().min(1).max(160),
    description: z.string().max(1000).default(''),
    durationMinutes: z.number().int().min(1).max(400).default(45),
    videoUrl: z.string().max(600).default(''),
    format: z.enum(['HLS', 'MP4', 'WEBM', 'DASH', 'FLV', 'TS', 'MKV', 'OGG', 'MOV', 'AVI', 'YOUTUBE', 'EXTERNAL']).default('HLS'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Please complete valid episode details.' });
  const db = getDb();
  const movie = db.movies.find((m) => m.id === req.params.id);
  if (!movie) return res.status(404).json({ error: 'Series/movie not found.' });
  if (!movie.episodes) movie.episodes = [];

  const episode = {
    id: makeId('ep'),
    seasonNumber: parsed.data.seasonNumber,
    episodeNumber: parsed.data.episodeNumber,
    title: parsed.data.title.trim(),
    description: parsed.data.description.trim(),
    durationMinutes: parsed.data.durationMinutes,
    renditions: parsed.data.videoUrl.trim()
      ? [{ quality: 'Auto' as const, format: parsed.data.format, url: parsed.data.videoUrl.trim() }]
      : [{ quality: 'Auto' as const, format: 'HLS' as const, url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8' }],
    processingStatus: 'ready' as const,
  };
  movie.episodes.push(episode);
  movie.episodes.sort((a, b) => a.seasonNumber - b.seasonNumber || a.episodeNumber - b.episodeNumber);
  movie.contentType = 'series';
  logAudit(authAdmin.email, 'EPISODE_CREATE', episode.id, `Added S${episode.seasonNumber}E${episode.episodeNumber} "${episode.title}" to "${movie.title}"`);
  saveDb();
  res.status(201).json({ episode, movie });
});

app.patch('/api/admin/movies/:id/episodes/:epId', requireAdmin, (req, res) => {
  const { authAdmin } = req as Request & { authAdmin: StoredAdmin };
  const schema = z.object({
    seasonNumber: z.number().int().min(1).max(100).optional(),
    episodeNumber: z.number().int().min(1).max(999).optional(),
    title: z.string().min(1).max(160).optional(),
    description: z.string().max(1000).optional(),
    durationMinutes: z.number().int().min(1).max(400).optional(),
    videoUrl: z.string().max(600).optional(),
    format: z.enum(['HLS', 'MP4', 'WEBM', 'DASH', 'FLV', 'TS', 'MKV', 'OGG', 'MOV', 'AVI', 'YOUTUBE', 'EXTERNAL']).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid episode details.' });
  const db = getDb();
  const movie = db.movies.find((m) => m.id === req.params.id);
  const episode = movie?.episodes?.find((e) => e.id === req.params.epId);
  if (!movie || !episode) return res.status(404).json({ error: 'Episode not found.' });

  if (parsed.data.seasonNumber !== undefined) episode.seasonNumber = parsed.data.seasonNumber;
  if (parsed.data.episodeNumber !== undefined) episode.episodeNumber = parsed.data.episodeNumber;
  if (parsed.data.title !== undefined) episode.title = parsed.data.title.trim();
  if (parsed.data.description !== undefined) episode.description = parsed.data.description.trim();
  if (parsed.data.durationMinutes !== undefined) episode.durationMinutes = parsed.data.durationMinutes;
  if (parsed.data.videoUrl !== undefined && parsed.data.videoUrl.trim()) {
    const fmt = parsed.data.format || episode.renditions[0]?.format || 'HLS';
    episode.renditions = [{ quality: 'Auto', format: fmt, url: parsed.data.videoUrl.trim() }];
  }
  movie.episodes!.sort((a, b) => a.seasonNumber - b.seasonNumber || a.episodeNumber - b.episodeNumber);
  logAudit(authAdmin.email, 'EPISODE_UPDATE', episode.id, `Updated S${episode.seasonNumber}E${episode.episodeNumber} of "${movie.title}"`);
  saveDb();
  res.json({ episode, movie });
});

app.delete('/api/admin/movies/:id/episodes/:epId', requireAdmin, (req, res) => {
  const { authAdmin } = req as Request & { authAdmin: StoredAdmin };
  const db = getDb();
  const movie = db.movies.find((m) => m.id === req.params.id);
  if (!movie || !movie.episodes) return res.status(404).json({ error: 'Episode not found.' });
  const ep = movie.episodes.find((e) => e.id === req.params.epId);
  if (!ep) return res.status(404).json({ error: 'Episode not found.' });
  movie.episodes = movie.episodes.filter((e) => e.id !== req.params.epId);
  logAudit(authAdmin.email, 'EPISODE_DELETE', ep.id, `Removed episode "${ep.title}" from "${movie.title}" (R2 untouched).`);
  saveDb();
  res.json({ ok: true, movie });
});

app.delete('/api/admin/movies/:id', requireAdmin, (req, res) => {
  const { authAdmin } = req as Request & { authAdmin: StoredAdmin };
  const db = getDb();
  const movie = db.movies.find((m) => m.id === req.params.id);
  if (!movie) return res.status(404).json({ error: 'Movie not found.' });
  db.movies = db.movies.filter((m) => m.id !== req.params.id);
  logAudit(authAdmin.email, 'MOVIE_DELETE', movie.id, `Deleted catalog entry "${movie.title}" (R2 object untouched).`);
  saveDb();
  res.json({ ok: true });
});

// Admin Plans
app.patch('/api/admin/plans/:id', requireAdmin, (req, res) => {
  const { authAdmin } = req as Request & { authAdmin: StoredAdmin };
  const schema = z.object({
    priceUgx: z.number().int().min(500).max(5_000_000).optional(),
    durationDays: z.number().int().min(1).max(365).optional(),
    isEnabled: z.boolean().optional(),
    allowDownloads: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid plan update.' });
  const db = getDb();
  const plan = db.plans.find((p) => p.id === req.params.id);
  if (!plan) return res.status(404).json({ error: 'Plan not found.' });
  Object.assign(plan, parsed.data);
  logAudit(authAdmin.email, 'PLAN_UPDATE', plan.id, `Updated ${plan.name} to UGX ${plan.priceUgx} / ${plan.durationDays}d`);
  saveDb();
  res.json({ plan });
});

// Admin Payment Gateways (IntesaPay, GoSentePay, IntaSend, Pesapal)
app.patch('/api/admin/gateways/:providerKey', requireAdmin, (req, res) => {
  const { authAdmin } = req as Request & { authAdmin: StoredAdmin };
  const schema = z.object({
    mode: z.enum(['sandbox', 'live']).optional(),
    isEnabled: z.boolean().optional(),
    baseUrl: z.string().max(250).optional(),
    collectionPath: z.string().max(200).optional(),
    statusPath: z.string().max(200).optional(),
    merchantId: z.string().max(120).optional(),
    apiKey: z.string().max(300).optional(),
    secretKey: z.string().max(300).optional(),
    webhookSecret: z.string().max(300).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid gateway configuration.' });
  const db = getDb();
  const gw = db.gateways.find((g) => g.providerKey === req.params.providerKey);
  if (!gw) return res.status(404).json({ error: 'Gateway not found.' });

  if (parsed.data.mode) gw.mode = parsed.data.mode;
  if (typeof parsed.data.isEnabled === 'boolean') gw.isEnabled = parsed.data.isEnabled;
  if (parsed.data.baseUrl) gw.baseUrl = parsed.data.baseUrl.trim();
  if (typeof parsed.data.collectionPath === 'string') {
    gw.collectionPath = parsed.data.collectionPath.trim().replace(/^https?:\/\/[^/]+/i, '');
  }
  if (typeof parsed.data.statusPath === 'string') {
    gw.statusPath = parsed.data.statusPath.trim().replace(/^https?:\/\/[^/]+/i, '');
  }
  if (typeof parsed.data.merchantId === 'string') gw.merchantId = parsed.data.merchantId.trim();
  if (parsed.data.apiKey && parsed.data.apiKey.trim()) {
    const raw = parsed.data.apiKey.trim();
    gw.encryptedApiKey = encryptSecret(raw);
    gw.hasApiKey = true;
    gw.maskedApiKey = maskSecret(true, raw.slice(-4));
  }
  if (parsed.data.secretKey && parsed.data.secretKey.trim()) {
    gw.encryptedSecretKey = encryptSecret(parsed.data.secretKey.trim());
    gw.hasSecretKey = true;
  }
  if (parsed.data.webhookSecret && parsed.data.webhookSecret.trim()) {
    gw.encryptedWebhookSecret = encryptSecret(parsed.data.webhookSecret.trim());
    gw.hasWebhookSecret = true;
  }

  logAudit(authAdmin.email, 'GATEWAY_UPDATE', gw.providerKey, `Updated ${gw.displayName} (${gw.mode}, enabled=${gw.isEnabled})`);
  saveDb();
  res.json({ gateway: sanitizeGateway(gw) });
});

app.post('/api/admin/gateways/:providerKey/test', requireAdmin, async (req, res) => {
  const { authAdmin } = req as Request & { authAdmin: StoredAdmin };
  const db = getDb();
  const gw = db.gateways.find((g) => g.providerKey === req.params.providerKey);
  if (!gw) return res.status(404).json({ error: 'Gateway not found.' });
  const result = await testGatewayConnection(gw);
  gw.lastTestAt = new Date().toISOString();
  gw.lastTestStatus = result.ok
    ? `✓ ${result.message}${result.details ? ` (${result.details})` : ''}`
    : result.message;
  logAudit(authAdmin.email, 'GATEWAY_TEST', gw.providerKey, `${result.ok ? 'OK' : 'WARN'}: ${result.message}`);
  saveDb();
  res.json({ ok: result.ok, gateway: sanitizeGateway(gw), message: gw.lastTestStatus });
});

app.post('/api/admin/gateways/:providerKey/disconnect', requireAdmin, (req, res) => {
  const { authAdmin } = req as Request & { authAdmin: StoredAdmin };
  const db = getDb();
  const gw = db.gateways.find((g) => g.providerKey === req.params.providerKey);
  if (!gw) return res.status(404).json({ error: 'Gateway not found.' });
  gw.encryptedApiKey = undefined;
  gw.encryptedSecretKey = undefined;
  gw.encryptedWebhookSecret = undefined;
  gw.hasApiKey = false;
  gw.hasSecretKey = false;
  gw.hasWebhookSecret = false;
  gw.maskedApiKey = '';
  gw.isEnabled = false;
  gw.mode = 'sandbox';
  gw.lastTestStatus = 'Disconnected — credentials removed from server';
  gw.lastTestAt = new Date().toISOString();
  logAudit(authAdmin.email, 'GATEWAY_DISCONNECT', gw.providerKey, `Cleared credentials for ${gw.displayName}`);
  saveDb();
  res.json({ gateway: sanitizeGateway(gw) });
});

// Admin Encrypted Secrets Vault (Cloudflare R2, Email/SMTP, Transcoder)
app.patch('/api/admin/vault', requireAdmin, (req, res) => {
  const { authAdmin } = req as Request & { authAdmin: StoredAdmin };
  const db = getDb();
  if (!db.vault) db.vault = {};
  const body = (req.body || {}) as Record<string, unknown>;
  const updated: string[] = [];

  for (const key of VAULT_KEYS) {
    const val = body[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      const clean = val.trim();
      db.vault[key] = {
        encrypted: encryptSecret(clean),
        masked: maskSecret(true, clean.length >= 4 ? clean.slice(-4) : ''),
        updatedAt: new Date().toISOString(),
      };
      updated.push(key);
    }
  }

  if (updated.length > 0) {
    logAudit(authAdmin.email, 'VAULT_UPDATE', 'secrets_vault', `Encrypted & saved: ${updated.join(', ')}`);
    saveDb();
  }
  res.json({ vaultStatus: getVaultStatus(), updated });
});

app.delete('/api/admin/vault/:key', requireAdmin, (req, res) => {
  const { authAdmin } = req as Request & { authAdmin: StoredAdmin };
  const key = req.params.key;
  if (!(VAULT_KEYS as readonly string[]).includes(key)) {
    return res.status(400).json({ error: 'Unknown secret key.' });
  }
  const db = getDb();
  if (db.vault && db.vault[key]) {
    delete db.vault[key];
    logAudit(authAdmin.email, 'VAULT_CLEAR', key, `Cleared encrypted secret ${key}`);
    saveDb();
  }
  res.json({ vaultStatus: getVaultStatus() });
});

app.post('/api/admin/r2/test', requireAdmin, async (req, res) => {
  const { authAdmin } = req as Request & { authAdmin: StoredAdmin };
  const cfg = getConfiguredR2Config();
  if (!cfg) {
    return res.status(400).json({
      ok: false,
      message: 'Save your Cloudflare R2 Account ID, Access Key ID, and Secret Access Key in the Secrets Vault below first.',
    });
  }
  const result = await testR2S3Connection(cfg);
  logAudit(authAdmin.email, 'R2_TEST', cfg.bucketName, `${result.ok ? 'OK' : 'FAIL'}: ${result.message}`);
  res.status(result.ok ? 200 : 400).json(result);
});

// Admin Customers & Subscriptions
app.patch('/api/admin/users/:id/status', requireAdmin, (req, res) => {
  const { authAdmin } = req as Request & { authAdmin: StoredAdmin };
  const schema = z.object({ status: z.enum(['active', 'suspended']) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid status.' });
  const db = getDb();
  const user = db.users.find((u) => u.id === req.params.id);
  if (!user) return res.status(404).json({ error: 'Customer not found.' });
  user.status = parsed.data.status;
  logAudit(authAdmin.email, 'CUSTOMER_STATUS', user.id, `Set ${user.email} to ${user.status}`);
  saveDb();
  res.json({ user: sanitizeUser(user) });
});

app.post('/api/admin/users/:id/extend', requireAdmin, (req, res) => {
  const { authAdmin } = req as Request & { authAdmin: StoredAdmin };
  const schema = z.object({ days: z.number().int().min(1).max(365), reason: z.string().min(3).max(200) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter days and reason.' });
  const db = getDb();
  const user = db.users.find((u) => u.id === req.params.id);
  if (!user) return res.status(404).json({ error: 'Customer not found.' });
  const active = getActiveSubscription(user.id);
  const startMs = active ? new Date(active.expiresAt).getTime() : Date.now();
  const expiresAt = new Date(startMs + parsed.data.days * 24 * 60 * 60 * 1000).toISOString();
  db.subscriptions.push({
    id: makeId('sub'),
    userId: user.id,
    planId: 'admin_comp',
    planName: `Admin Extension (${parsed.data.days}d)`,
    status: 'active',
    startsAt: new Date(startMs).toISOString(),
    expiresAt,
    extendedByAdmin: authAdmin.email,
    extensionReason: parsed.data.reason.trim(),
  });
  logAudit(authAdmin.email, 'SUB_EXTEND', user.id, `Extended ${user.email} by ${parsed.data.days}d: ${parsed.data.reason}`);
  saveDb();
  res.json({ user: sanitizeUser(user) });
});

// Admin Categories
app.post('/api/admin/categories', requireAdmin, (req, res) => {
  const schema = z.object({ name: z.string().min(2).max(50) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Category name required.' });
  const db = getDb();
  const slug = parsed.data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  const cat = {
    id: makeId('cat'),
    name: parsed.data.name.trim(),
    slug,
    sortOrder: db.categories.length + 1,
    isVisible: true,
  };
  db.categories.push(cat);
  saveDb();
  res.status(201).json({ category: cat });
});

app.delete('/api/admin/categories/:id', requireAdmin, (req, res) => {
  const db = getDb();
  db.categories = db.categories.filter((c) => c.id !== req.params.id);
  saveDb();
  res.json({ ok: true });
});

// Admin Movie Requests & Comments Moderation
app.patch('/api/admin/requests/:id', requireAdmin, (req, res) => {
  const { authAdmin } = req as Request & { authAdmin: StoredAdmin };
  const schema = z.object({
    status: z.enum(['pending', 'under_review', 'approved', 'rejected', 'completed']),
    adminNote: z.string().max(300).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid status update.' });
  const db = getDb();
  const item = db.movieRequests.find((r) => r.id === req.params.id);
  if (!item) return res.status(404).json({ error: 'Request not found.' });
  item.status = parsed.data.status;
  if (typeof parsed.data.adminNote === 'string') item.adminNote = parsed.data.adminNote.trim();
  item.updatedAt = new Date().toISOString();
  db.notifications.unshift({
    id: makeId('ntf'),
    userId: item.userId,
    title: `Movie Request Update: ${item.title}`,
    body: `Status changed to ${item.status.replace('_', ' ')}. ${item.adminNote}`,
    isRead: false,
    createdAt: new Date().toISOString(),
  });
  logAudit(authAdmin.email, 'REQUEST_UPDATE', item.id, `${item.title} -> ${item.status}`);
  saveDb();
  res.json({ request: item });
});

app.patch('/api/admin/comments/:id', requireAdmin, (req, res) => {
  const schema = z.object({ status: z.enum(['visible', 'hidden', 'flagged']) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid comment status.' });
  const db = getDb();
  const cmt = db.comments.find((c) => c.id === req.params.id);
  if (!cmt) return res.status(404).json({ error: 'Comment not found.' });
  cmt.status = parsed.data.status;
  saveDb();
  res.json({ comment: cmt });
});

// Admin Settings (including Social Platforms like YouTube, TikTok, Facebook, Telegram, WhatsApp)
app.patch('/api/admin/settings', requireAdmin, (req, res) => {
  const { authAdmin } = req as Request & { authAdmin: StoredAdmin };
  const db = getDb();
  const body = req.body as Partial<typeof db.settings>;
  const allowedKeys: (keyof typeof db.settings)[] = [
    'siteName',
    'tagline',
    'domain',
    'announcement',
    'supportEmail',
    'supportPhone',
    'secondarySupportPhone',
    'seoTitle',
    'seoDescription',
    'emailProvider',
    'emailFrom',
    'r2BucketName',
    'r2PublicMediaUrl',
    'r2UploadWorkerUrl',
    'r2UploadPrefix',
    'socialLinks',
  ];
  for (const key of allowedKeys) {
    if (body[key] !== undefined) {
      // @ts-expect-error validated partial assignment
      db.settings[key] = body[key];
    }
  }
  logAudit(authAdmin.email, 'SETTINGS_UPDATE', 'website_settings', 'Updated platform & social settings.');
  saveDb();
  res.json({ settings: db.settings });
});

// Admin Legal & Policies Editor (with Version History + Restore + Audit Log)
app.patch('/api/admin/policies/:id', requireAdmin, (req, res) => {
  const { authAdmin } = req as Request & { authAdmin: StoredAdmin };
  const schema = z.object({
    title: z.string().min(2).max(160).optional(),
    summary: z.string().min(5).max(400).optional(),
    content: z.string().min(10).max(30000).optional(),
    effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    isPublished: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Please enter valid policy details and YYYY-MM-DD effective date.' });
  const db = getDb();
  const policy = db.policies.find((p) => p.id === req.params.id);
  if (!policy) return res.status(404).json({ error: 'Policy not found.' });

  // Save previous version snapshot before applying edit
  if (!Array.isArray(policy.history)) policy.history = [];
  policy.history.unshift({
    version: policy.version,
    title: policy.title,
    summary: policy.summary,
    content: policy.content,
    effectiveDate: policy.effectiveDate,
    updatedAt: policy.updatedAt,
    updatedBy: policy.updatedBy,
  });
  if (policy.history.length > 20) policy.history.length = 20;

  if (parsed.data.title !== undefined) policy.title = parsed.data.title.trim();
  if (parsed.data.summary !== undefined) policy.summary = parsed.data.summary.trim();
  if (parsed.data.content !== undefined) policy.content = parsed.data.content.trim();
  if (parsed.data.effectiveDate !== undefined) policy.effectiveDate = parsed.data.effectiveDate;
  if (parsed.data.isPublished !== undefined) policy.isPublished = parsed.data.isPublished;
  policy.version += 1;
  policy.updatedAt = new Date().toISOString();
  policy.updatedBy = authAdmin.email;

  logAudit(authAdmin.email, 'POLICY_UPDATE', policy.slug, `Updated "${policy.title}" (v${policy.version}, published=${policy.isPublished})`);
  saveDb();
  res.json({ policy });
});

app.post('/api/admin/policies/:id/restore', requireAdmin, (req, res) => {
  const { authAdmin } = req as Request & { authAdmin: StoredAdmin };
  const schema = z.object({ version: z.number().int().min(1) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid version number.' });
  const db = getDb();
  const policy = db.policies.find((p) => p.id === req.params.id);
  if (!policy) return res.status(404).json({ error: 'Policy not found.' });
  const snapshot = (policy.history || []).find((h) => h.version === parsed.data.version);
  if (!snapshot) return res.status(404).json({ error: 'Selected version snapshot was not found.' });

  if (!Array.isArray(policy.history)) policy.history = [];
  policy.history.unshift({
    version: policy.version,
    title: policy.title,
    summary: policy.summary,
    content: policy.content,
    effectiveDate: policy.effectiveDate,
    updatedAt: policy.updatedAt,
    updatedBy: policy.updatedBy,
  });
  if (policy.history.length > 20) policy.history.length = 20;

  policy.title = snapshot.title;
  policy.summary = snapshot.summary;
  policy.content = snapshot.content;
  policy.effectiveDate = snapshot.effectiveDate;
  policy.version += 1;
  policy.updatedAt = new Date().toISOString();
  policy.updatedBy = authAdmin.email;

  logAudit(authAdmin.email, 'POLICY_RESTORE', policy.slug, `Restored v${snapshot.version} into new v${policy.version}`);
  saveDb();
  res.json({ policy });
});

// Admin Banner & Advertisement Management
app.patch('/api/admin/banner-settings', requireAdmin, (req, res) => {
  const { authAdmin } = req as Request & { authAdmin: StoredAdmin };
  const schema = z.object({
    heightPreset: z.enum(['standard', 'large', 'cinema']).optional(),
    autoSlide: z.boolean().optional(),
    slideIntervalSeconds: z.number().int().min(3).max(30).optional(),
    showArrows: z.boolean().optional(),
    showDots: z.boolean().optional(),
    transition: z.enum(['slide', 'fade']).optional(),
    defaultDisplayMode: z.enum(['contain', 'cover', 'custom']).optional(),
    defaultBackgroundStyle: z.enum(['blur', 'solid_purple', 'solid_dark']).optional(),
    weeklyAdPriceUgx: z.number().int().min(1000).max(5_000_000).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid banner carousel settings.' });
  const db = getDb();
  db.bannerSettings = { ...db.bannerSettings, ...parsed.data };
  logAudit(authAdmin.email, 'BANNER_SETTINGS_UPDATE', 'banner_settings', `Updated carousel settings (height=${db.bannerSettings.heightPreset}, auto=${db.bannerSettings.autoSlide}, weeklyPrice=${db.bannerSettings.weeklyAdPriceUgx})`);
  saveDb();
  res.json({ bannerSettings: db.bannerSettings });
});

app.post('/api/admin/banners', requireAdmin, (req, res) => {
  const { authAdmin } = req as Request & { authAdmin: StoredAdmin };
  const schema = z.object({
    title: z.string().min(1).max(160),
    type: z.enum(['movie_promo', 'business_promo', 'announcement', 'paid_ad']).default('movie_promo'),
    desktopImageUrl: z.string().min(1).max(3_600_000),
    mobileImageUrl: z.string().max(3_600_000).optional().default(''),
    destinationUrl: z.string().max(500).optional().default(''),
    displayMode: z.enum(['contain', 'cover', 'custom']).optional(),
    backgroundStyle: z.enum(['blur', 'solid_purple', 'solid_dark']).optional(),
    positionX: z.number().min(0).max(100).optional().default(50),
    positionY: z.number().min(0).max(100).optional().default(50),
    sortOrder: z.number().int().min(0).max(999).optional(),
    durationSeconds: z.number().int().min(3).max(60).optional(),
    startsAt: z.string().max(40).optional().default(''),
    endsAt: z.string().max(40).optional().default(''),
    isActive: z.boolean().optional().default(true),
    advertiserName: z.string().max(120).optional().default(''),
    businessName: z.string().max(140).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Please provide a banner title and image.' });
  if (!isSafeImageSource(parsed.data.desktopImageUrl)) {
    return res.status(400).json({ error: 'Desktop image must be a valid URL or PNG/JPG/WebP image under 2.5 MB.' });
  }
  if (parsed.data.mobileImageUrl && !isSafeImageSource(parsed.data.mobileImageUrl)) {
    return res.status(400).json({ error: 'Mobile image must be a valid URL or PNG/JPG/WebP image under 2.5 MB.' });
  }
  if (!isSafeDestinationUrl(parsed.data.destinationUrl)) {
    return res.status(400).json({ error: 'Destination link must start with https://, http://, /, or #.' });
  }

  const db = getDb();
  if (!db.banners) db.banners = [];
  const now = new Date().toISOString();
  const banner = {
    id: makeId('bnr'),
    title: parsed.data.title.trim(),
    type: parsed.data.type,
    desktopImageUrl: parsed.data.desktopImageUrl.trim(),
    mobileImageUrl: parsed.data.mobileImageUrl.trim() || undefined,
    destinationUrl: parsed.data.destinationUrl.trim(),
    displayMode: parsed.data.displayMode || db.bannerSettings.defaultDisplayMode || 'contain',
    backgroundStyle: parsed.data.backgroundStyle || db.bannerSettings.defaultBackgroundStyle || 'blur',
    positionX: parsed.data.positionX,
    positionY: parsed.data.positionY,
    sortOrder: parsed.data.sortOrder ?? db.banners.length + 1,
    durationSeconds: parsed.data.durationSeconds ?? db.bannerSettings.slideIntervalSeconds ?? 6,
    startsAt: parsed.data.startsAt.trim() || undefined,
    endsAt: parsed.data.endsAt.trim() || undefined,
    isActive: parsed.data.isActive,
    advertiserName: parsed.data.advertiserName.trim() || undefined,
    businessName: parsed.data.businessName.trim() || undefined,
    clicks: 0,
    createdAt: now,
    updatedAt: now,
  };
  db.banners.push(banner);
  logAudit(authAdmin.email, 'BANNER_CREATE', banner.id, `Created banner "${banner.title}" (${banner.type})`);
  saveDb();
  res.status(201).json({ banner });
});

app.patch('/api/admin/banners/:id', requireAdmin, (req, res) => {
  const { authAdmin } = req as Request & { authAdmin: StoredAdmin };
  const schema = z.object({
    title: z.string().min(1).max(160).optional(),
    type: z.enum(['movie_promo', 'business_promo', 'announcement', 'paid_ad']).optional(),
    desktopImageUrl: z.string().min(1).max(3_600_000).optional(),
    mobileImageUrl: z.string().max(3_600_000).optional(),
    destinationUrl: z.string().max(500).optional(),
    displayMode: z.enum(['contain', 'cover', 'custom']).optional(),
    backgroundStyle: z.enum(['blur', 'solid_purple', 'solid_dark']).optional(),
    positionX: z.number().min(0).max(100).optional(),
    positionY: z.number().min(0).max(100).optional(),
    sortOrder: z.number().int().min(0).max(999).optional(),
    durationSeconds: z.number().int().min(3).max(60).optional(),
    startsAt: z.string().max(40).optional(),
    endsAt: z.string().max(40).optional(),
    isActive: z.boolean().optional(),
    advertiserName: z.string().max(120).optional(),
    businessName: z.string().max(140).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid banner update fields.' });
  const db = getDb();
  const banner = (db.banners || []).find((b) => b.id === req.params.id);
  if (!banner) return res.status(404).json({ error: 'Banner not found.' });

  if (parsed.data.desktopImageUrl !== undefined && !isSafeImageSource(parsed.data.desktopImageUrl)) {
    return res.status(400).json({ error: 'Invalid desktop image source.' });
  }
  if (parsed.data.mobileImageUrl && !isSafeImageSource(parsed.data.mobileImageUrl)) {
    return res.status(400).json({ error: 'Invalid mobile image source.' });
  }
  if (parsed.data.destinationUrl !== undefined && !isSafeDestinationUrl(parsed.data.destinationUrl)) {
    return res.status(400).json({ error: 'Destination link must start with https://, http://, /, or #.' });
  }

  Object.assign(banner, {
    ...parsed.data,
    ...(parsed.data.startsAt !== undefined ? { startsAt: parsed.data.startsAt.trim() || undefined } : {}),
    ...(parsed.data.endsAt !== undefined ? { endsAt: parsed.data.endsAt.trim() || undefined } : {}),
    ...(parsed.data.mobileImageUrl !== undefined ? { mobileImageUrl: parsed.data.mobileImageUrl.trim() || undefined } : {}),
    updatedAt: new Date().toISOString(),
  });
  logAudit(authAdmin.email, 'BANNER_UPDATE', banner.id, `Updated banner "${banner.title}" (active=${banner.isActive})`);
  saveDb();
  res.json({ banner });
});

app.delete('/api/admin/banners/:id', requireAdmin, (req, res) => {
  const { authAdmin } = req as Request & { authAdmin: StoredAdmin };
  const db = getDb();
  const banner = (db.banners || []).find((b) => b.id === req.params.id);
  if (!banner) return res.status(404).json({ error: 'Banner not found.' });
  db.banners = db.banners.filter((b) => b.id !== req.params.id);
  logAudit(authAdmin.email, 'BANNER_DELETE', banner.id, `Deleted banner "${banner.title}" (R2 media untouched).`);
  saveDb();
  res.json({ ok: true });
});

// Admin Paid Advertising Bookings (Review, Manual Payment Confirmation, Schedule, Renew, Expire)
app.patch('/api/admin/ad-bookings/:id', requireAdmin, (req, res) => {
  const { authAdmin } = req as Request & { authAdmin: StoredAdmin };
  const schema = z.object({
    status: z.enum(['pending', 'approved', 'rejected', 'expired']).optional(),
    paymentStatus: z.enum(['unpaid', 'confirmed']).optional(),
    paymentRef: z.string().max(120).optional(),
    adminNote: z.string().max(600).optional(),
    imageUrl: z.string().max(3_600_000).optional(),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    durationWeeks: z.number().int().min(1).max(52).optional(),
    renewExtraWeeks: z.number().int().min(1).max(52).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid advertising booking update.' });
  const db = getDb();
  const booking = (db.adBookings || []).find((b) => b.id === req.params.id);
  if (!booking) return res.status(404).json({ error: 'Advertising booking not found.' });

  if (parsed.data.imageUrl !== undefined) {
    if (parsed.data.imageUrl && !isSafeImageSource(parsed.data.imageUrl)) {
      return res.status(400).json({ error: 'Invalid image URL or data.' });
    }
    booking.imageUrl = parsed.data.imageUrl.trim();
  }
  if (parsed.data.paymentStatus !== undefined) booking.paymentStatus = parsed.data.paymentStatus;
  if (parsed.data.paymentRef !== undefined) booking.paymentRef = parsed.data.paymentRef.trim();
  if (parsed.data.adminNote !== undefined) booking.adminNote = parsed.data.adminNote.trim();
  if (parsed.data.startDate !== undefined) booking.startDate = parsed.data.startDate;
  if (parsed.data.durationWeeks !== undefined) {
    booking.durationWeeks = parsed.data.durationWeeks;
    booking.totalPriceUgx = booking.weeklyPriceUgx * booking.durationWeeks;
  }
  if (parsed.data.renewExtraWeeks) {
    booking.durationWeeks += parsed.data.renewExtraWeeks;
    booking.totalPriceUgx = booking.weeklyPriceUgx * booking.durationWeeks;
    booking.status = 'approved';
  }
  if (parsed.data.status !== undefined) booking.status = parsed.data.status;

  // Enforce strict rule: NEVER auto-publish an ad unless approved AND payment is confirmed AND image exists
  if (booking.status === 'approved' && booking.paymentStatus !== 'confirmed') {
    return res.status(400).json({
      error: 'Confirm payment receipt first before approving and activating a paid customer advertisement.',
    });
  }

  booking.updatedAt = new Date().toISOString();

  // Compute start & expiry window
  const startMs = new Date(`${booking.startDate}T00:00:00+03:00`).getTime();
  const endMs = startMs + booking.durationWeeks * 7 * 24 * 60 * 60 * 1000;
  const startsAtIso = Number.isFinite(startMs) ? new Date(startMs).toISOString() : new Date().toISOString();
  const endsAtIso = Number.isFinite(endMs) ? new Date(endMs).toISOString() : new Date(Date.now() + 7 * 86400_000).toISOString();

  if (booking.status === 'approved' && booking.paymentStatus === 'confirmed' && booking.imageUrl) {
    const existingBanner = booking.bannerId ? db.banners.find((b) => b.id === booking.bannerId) : undefined;
    if (existingBanner) {
      existingBanner.desktopImageUrl = booking.imageUrl;
      existingBanner.destinationUrl = booking.destinationUrl;
      existingBanner.startsAt = startsAtIso;
      existingBanner.endsAt = endsAtIso;
      existingBanner.isActive = true;
      existingBanner.updatedAt = booking.updatedAt;
    } else {
      const newBanner = {
        id: makeId('bnr'),
        title: `${booking.businessName} (Sponsored)`,
        type: 'paid_ad' as const,
        desktopImageUrl: booking.imageUrl,
        destinationUrl: booking.destinationUrl,
        displayMode: db.bannerSettings.defaultDisplayMode || 'contain',
        backgroundStyle: db.bannerSettings.defaultBackgroundStyle || 'blur',
        positionX: 50,
        positionY: 50,
        sortOrder: db.banners.length + 1,
        durationSeconds: db.bannerSettings.slideIntervalSeconds || 6,
        startsAt: startsAtIso,
        endsAt: endsAtIso,
        isActive: true,
        advertiserName: booking.advertiserName,
        businessName: booking.businessName,
        adRequestId: booking.id,
        clicks: 0,
        createdAt: booking.updatedAt,
        updatedAt: booking.updatedAt,
      };
      db.banners.push(newBanner);
      booking.bannerId = newBanner.id;
    }
  } else if ((booking.status === 'rejected' || booking.status === 'expired') && booking.bannerId) {
    const linked = db.banners.find((b) => b.id === booking.bannerId);
    if (linked) {
      linked.isActive = false;
      linked.updatedAt = booking.updatedAt;
    }
  }

  logAudit(
    authAdmin.email,
    'AD_BOOKING_UPDATE',
    booking.id,
    `${booking.businessName}: status=${booking.status}, payment=${booking.paymentStatus}, ref=${booking.paymentRef || 'none'}`
  );
  saveDb();
  res.json({ booking });
});

// Admin Business Services Editor (Audio, Video, Computer Training, Secretarial)
app.patch('/api/admin/services/:id', requireAdmin, (req, res) => {
  const { authAdmin } = req as Request & { authAdmin: StoredAdmin };
  const schema = z.object({
    title: z.string().min(2).max(120).optional(),
    tagline: z.string().min(2).max(200).optional(),
    description: z.string().min(5).max(1200).optional(),
    highlights: z.array(z.string().min(1).max(160)).max(10).optional(),
    pricingNote: z.string().max(160).optional(),
    turnaround: z.string().max(160).optional(),
    contactCta: z.string().max(80).optional(),
    isEnabled: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid business service fields.' });
  const db = getDb();
  const service = db.services.find((s) => s.id === req.params.id);
  if (!service) return res.status(404).json({ error: 'Service not found.' });

  Object.assign(service, parsed.data);
  logAudit(authAdmin.email, 'SERVICE_UPDATE', service.slug, `Updated service "${service.title}"`);
  saveDb();
  res.json({ service });
});

// Admin 5 MiB Resumable Multipart Upload Coordination (R2-compatible)
const CHUNK_SIZE_5_MIB = 5 * 1024 * 1024;

app.post('/api/admin/uploads/init', requireAdmin, (req, res) => {
  const { authAdmin } = req as Request & { authAdmin: StoredAdmin };
  const schema = z.object({
    filename: z.string().min(1).max(200),
    fileSizeBytes: z.number().int().min(1),
    fingerprint: z.string().min(4).max(200),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid upload init request.' });

  const db = getDb();
  const existing = db.uploads.find((u) => u.fingerprint === parsed.data.fingerprint && u.status !== 'completed' && u.status !== 'aborted');
  if (existing) {
    existing.status = 'uploading';
    saveDb();
    return res.json({
      upload: {
        id: existing.id,
        r2Key: existing.r2Key,
        r2UploadId: existing.r2UploadId,
        chunkSizeBytes: existing.chunkSizeBytes,
        totalParts: existing.totalParts,
        completedPartNumbers: Object.entries(existing.parts)
          .filter(([, p]) => p.status === 'completed')
          .map(([n]) => Number(n)),
      },
      resumed: true,
    });
  }

  const totalParts = Math.max(1, Math.ceil(parsed.data.fileSizeBytes / CHUNK_SIZE_5_MIB));
  const safeName = parsed.data.filename.replace(/[^a-zA-Z0-9._-]/g, '_');
  const r2Key = `${db.settings.r2UploadPrefix.replace(/\/$/, '')}/${Date.now()}-${safeName}`;
  const job = {
    id: makeId('upl'),
    filename: parsed.data.filename,
    fileSizeBytes: parsed.data.fileSizeBytes,
    chunkSizeBytes: CHUNK_SIZE_5_MIB,
    totalParts,
    completedParts: 0,
    failedParts: 0,
    r2Key,
    r2UploadId: `mp_${crypto.randomBytes(12).toString('hex')}`,
    fingerprint: parsed.data.fingerprint,
    status: 'uploading' as const,
    parts: {},
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  db.uploads.unshift(job);
  logAudit(authAdmin.email, 'UPLOAD_INIT', job.id, `Initialized ${totalParts} × 5 MiB parts for ${job.filename}`);
  saveDb();
  res.status(201).json({
    upload: {
      id: job.id,
      r2Key: job.r2Key,
      r2UploadId: job.r2UploadId,
      chunkSizeBytes: job.chunkSizeBytes,
      totalParts: job.totalParts,
      completedPartNumbers: [],
    },
    resumed: false,
  });
});

app.post('/api/admin/uploads/:id/part', requireAdmin, (req, res) => {
  const schema = z.object({
    partNumber: z.number().int().min(1),
    sizeBytes: z.number().int().min(1),
    etag: z.string().min(4).max(128),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid part record.' });
  const db = getDb();
  const job = db.uploads.find((u) => u.id === req.params.id);
  if (!job) return res.status(404).json({ error: 'Upload job not found.' });
  job.parts[parsed.data.partNumber] = {
    etag: parsed.data.etag,
    sizeBytes: parsed.data.sizeBytes,
    status: 'completed',
    updatedAt: new Date().toISOString(),
  };
  job.completedParts = Object.values(job.parts).filter((p) => p.status === 'completed').length;
  job.updatedAt = new Date().toISOString();
  saveDb();
  res.json({ ok: true, completedParts: job.completedParts, totalParts: job.totalParts });
});

app.post('/api/admin/uploads/:id/complete', requireAdmin, (req, res) => {
  const { authAdmin } = req as Request & { authAdmin: StoredAdmin };
  const db = getDb();
  const job = db.uploads.find((u) => u.id === req.params.id);
  if (!job) return res.status(404).json({ error: 'Upload job not found.' });
  job.status = 'completed';
  job.updatedAt = new Date().toISOString();
  logAudit(authAdmin.email, 'UPLOAD_COMPLETE', job.id, `Completed multipart upload: ${job.r2Key}`);
  saveDb();
  res.json({ ok: true, r2Key: job.r2Key });
});

app.post('/api/admin/uploads/:id/abort', requireAdmin, (req, res) => {
  const db = getDb();
  const job = db.uploads.find((u) => u.id === req.params.id);
  if (!job) return res.status(404).json({ error: 'Upload job not found.' });
  job.status = 'aborted';
  job.updatedAt = new Date().toISOString();
  saveDb();
  res.json({ ok: true });
});

// Admin Backup Export
app.get('/api/admin/backup', requireAdmin, (_req, res) => {
  const db = getDb();
  res.setHeader('Content-Disposition', `attachment; filename="vjemma-backup-${Date.now()}.json"`);
  res.json({
    exportedAt: new Date().toISOString(),
    categories: db.categories,
    movies: db.movies,
    plans: db.plans,
    settings: db.settings,
    policies: db.policies,
    services: db.services,
    banners: db.banners,
    bannerSettings: db.bannerSettings,
    adBookings: db.adBookings,
    subscriptions: db.subscriptions,
    payments: db.payments,
  });
});

// ---------- SERVER-SIDE OPEN GRAPH INJECTION FOR /movie/:slug, /legal/:slug, /services ----------

function injectOpenGraph(html: string, reqPath: string): string {
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const applyMeta = (title: string, desc: string, img: string, url: string) =>
    html
      .replace(/<title>.*?<\/title>/i, `<title>${esc(title)}</title>`)
      .replace(/<meta property="og:title" content=".*?"\s*\/>/i, `<meta property="og:title" content="${esc(title)}" />`)
      .replace(/<meta property="og:description" content=".*?"\s*\/>/i, `<meta property="og:description" content="${esc(desc)}" />`)
      .replace(/<meta property="og:image" content=".*?"\s*\/>/i, `<meta property="og:image" content="${esc(img)}" />`)
      .replace(/<meta property="og:url" content=".*?"\s*\/>/i, `<meta property="og:url" content="${esc(url)}" />`);

  const movieMatch = reqPath.match(/^\/movie\/([^/?#]+)/);
  if (movieMatch) {
    const slug = decodeURIComponent(movieMatch[1]);
    const movie = getDb().movies.find((m) => m.slug === slug);
    if (movie) {
      return applyMeta(
        `${movie.title} (${movie.releaseYear}) — VJ Emma True Light Production`,
        movie.description.slice(0, 180),
        movie.posterUrl || movie.bannerUrl || '/assets/aistudio/VJ_EMMA_c90328c3.png',
        `https://vjemma.site/movie/${movie.slug}`
      );
    }
  }

  const legalMatch = reqPath.match(/^\/legal\/([^/?#]+)/);
  if (legalMatch) {
    const slug = decodeURIComponent(legalMatch[1]);
    const policy = getDb().policies.find((p) => p.slug === slug && p.isPublished);
    if (policy) {
      return applyMeta(
        `${policy.title} — VJ Emma True Light Production`,
        policy.summary.slice(0, 180),
        '/assets/aistudio/VJ_EMMA_c90328c3.png',
        `https://vjemma.site/legal/${policy.slug}`
      );
    }
  }

  if (reqPath === '/advertise' || reqPath.startsWith('/advertise/')) {
    return applyMeta(
      'Advertise With Us — UGX 15,000 / Week Banner | VJ Emma True Light Production',
      'Promote your business, event, music release, or campaign on the VJ Emma True Light Production homepage banner at UGX 15,000 per week.',
      '/assets/aistudio/VJ_EMMA_c90328c3.png',
      'https://vjemma.site/advertise'
    );
  }

  if (reqPath === '/services' || reqPath.startsWith('/services/')) {
    return applyMeta(
      'Audio, Video, Computer Training & Secretarial Services — VJ Emma True Light',
      'Professional audio production, video production, computer training, and secretarial services from VJ Emma True Light Production in Uganda.',
      '/assets/aistudio/VJ_EMMA_c90328c3.png',
      'https://vjemma.site/services'
    );
  }

  return html;
}

async function start() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'custom',
    });
    app.use(vite.middlewares);

    app.use('*', async (req, res, next) => {
      try {
        const indexPath = path.resolve(process.cwd(), 'index.html');
        let template = fs.readFileSync(indexPath, 'utf8');
        template = await vite.transformIndexHtml(req.originalUrl, template);
        template = injectOpenGraph(template, req.originalUrl);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(template);
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (req, res) => {
      const indexHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
      res.status(200).set({ 'Content-Type': 'text/html' }).end(injectOpenGraph(indexHtml, req.originalUrl));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`VJ Emma True Light Production server running on http://0.0.0.0:${PORT}`);
  });
}

start();
