import { z } from 'zod';
import type { PaymentRecord } from '../src/types';
import {
  buildOtpAuthUri,
  decryptSecret,
  encryptSecret,
  generateBase32Secret,
  hashPassword,
  hashToken,
  makeId,
  maskSecret,
  randomBase64Url,
  randomHex,
  signStreamToken,
  timingSafeEqualString,
  verifyIntesaPayWebhookSignature,
  verifyPassword,
  verifyStreamToken,
  verifyTotpCode,
} from './crypto';
import {
  getActiveSubscription,
  getGatewayEnvFallback,
  getVaultStatus,
  isSafeDestinationUrl,
  isSafeImageSource,
  loadState,
  logAudit,
  sanitizeGateway,
  sanitizeUser,
  saveState,
} from './d1Store';
import { initiateGatewayDeposit, testGatewayConnection, verifyGatewayTransaction } from './payments';
import {
  CHUNK_SIZE_5_MIB,
  abortDirectR2Multipart,
  cleanupAbandonedUploads,
  completeDirectR2Multipart,
  extractR2KeyFromUrl,
  isSafeR2Key,
  sanitizeUploadFilename,
  startDirectR2Multipart,
  streamR2ObjectWithRange,
  testR2Binding,
  uploadDirectR2Part,
} from './r2Multipart';
import { checkRateLimit, json, readJson, type RouteContext, withSecurityHeaders, WorkerRouter } from './router';
import type { DatabaseState, StoredAdmin, StoredSession, StoredUser, WorkerEnv } from './types';
import { VAULT_KEYS } from './types';

export const router = new WorkerRouter();

// ---------- AUTH & SESSION HELPERS ----------

function extractBearer(request: Request): string | null {
  const auth = request.headers.get('authorization');
  if (auth && auth.startsWith('Bearer ')) return auth.slice(7).trim();
  return null;
}

function getDeviceLabel(request: Request): string {
  const ua = request.headers.get('user-agent') || 'Web Browser';
  if (/Android/i.test(ua)) return 'Android Mobile';
  if (/iPhone|iPad/i.test(ua)) return 'iOS Device';
  if (/Windows/i.test(ua)) return 'Windows Desktop';
  if (/Mac/i.test(ua)) return 'Mac Desktop';
  return 'Web Browser';
}

async function createSession(
  db: DatabaseState,
  subjectType: 'user' | 'admin',
  subjectId: string,
  c: RouteContext
): Promise<string> {
  const rawToken = randomBase64Url(32);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  db.sessions.push({
    tokenHash: await hashToken(rawToken),
    subjectType,
    subjectId,
    deviceLabel: getDeviceLabel(c.request),
    ipAddress: c.ip,
    createdAt: new Date().toISOString(),
    expiresAt,
  });
  await saveState(c.env, db);
  return rawToken;
}

async function findSession(
  c: RouteContext,
  db: DatabaseState,
  expectedType?: 'user' | 'admin'
): Promise<StoredSession | null> {
  const token = extractBearer(c.request);
  if (!token) return null;
  const hash = await hashToken(token);
  const sess = db.sessions.find((s) => s.tokenHash === hash);
  if (!sess) return null;
  if (new Date(sess.expiresAt).getTime() <= Date.now()) {
    db.sessions = db.sessions.filter((s) => s.tokenHash !== hash);
    await saveState(c.env, db);
    return null;
  }
  if (expectedType && sess.subjectType !== expectedType) return null;
  return sess;
}

async function requireUser(c: RouteContext, db: DatabaseState): Promise<{ user: StoredUser; session: StoredSession } | Response> {
  const sess = await findSession(c, db, 'user');
  if (!sess) return json({ error: 'Please sign in to continue.' }, 401);
  const user = db.users.find((u) => u.id === sess.subjectId);
  if (!user || user.status === 'suspended') {
    return json({ error: 'Account unavailable or suspended.' }, 403);
  }
  return { user, session: sess };
}

async function requireAdmin(c: RouteContext, db: DatabaseState): Promise<StoredAdmin | Response> {
  const sess = await findSession(c, db, 'admin');
  if (!sess) return json({ error: 'Administrator authentication required.' }, 401);
  const admin = db.admins.find((a) => a.id === sess.subjectId);
  if (!admin) return json({ error: 'Administrator access denied.' }, 403);
  return admin;
}

function getStreamSigningKey(env: WorkerEnv): string {
  return (env.SESSION_SECRET || '').trim() || 'vjemma-ephemeral-stream-signer-configure-session-secret';
}

async function getDbOrFail(c: RouteContext): Promise<DatabaseState | Response> {
  if (!c.env.DB) {
    return json(
      {
        error: 'Cloudflare D1 database binding (DB) is not configured yet.',
        hint: 'Create the D1 database, update database_id in wrangler.jsonc, and run migrations.',
      },
      503
    );
  }
  return loadState(c.env);
}

async function sendOptionalEmail(
  env: WorkerEnv,
  db: DatabaseState,
  toEmail: string,
  subject: string,
  textBody: string
): Promise<boolean> {
  const apiKey =
    (await decryptSecret(db.vault?.emailApiKey?.encrypted || '', env.SESSION_SECRET)) ||
    env.EMAIL_API_KEY?.trim() ||
    '';
  if (!apiKey) return false;
  const provider = (db.settings.emailProvider || env.EMAIL_PROVIDER || 'resend').toLowerCase();
  const from = db.settings.emailFrom || env.EMAIL_FROM || 'noreply@vjemma.site';

  try {
    if (provider === 'brevo') {
      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          sender: { name: db.settings.siteName, email: from },
          to: [{ email: toEmail }],
          subject,
          textContent: textBody,
        }),
      });
      return res.ok;
    }
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: `${db.settings.siteName} <${from}>`,
        to: [toEmail],
        subject,
        text: textBody,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function activateSubscriptionForPayment(db: DatabaseState, paymentId: string): Promise<boolean> {
  const payment = db.payments.find((p) => p.id === paymentId);
  if (!payment || payment.status === 'successful') return false;
  const plan = db.plans.find((pl) => pl.id === payment.planId);
  if (!plan) return false;

  payment.status = 'successful';
  payment.verifiedServerSide = true;

  const { subscription: existing } = getActiveSubscription(db, payment.userId);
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
  return true;
}

// ---------- HEALTH & PUBLIC SEO / CRAWLER ENDPOINTS ----------

router.get('/api/worker-health', async (c) => {
  return json({
    ok: true,
    runtime: 'cloudflare-worker',
    site: 'https://vjemma.site',
    timestamp: new Date().toISOString(),
    bindings: {
      d1Database: Boolean(c.env.DB),
      r2MoviesBucket: Boolean(c.env.MOVIES_BUCKET),
      staticAssets: Boolean(c.env.ASSETS),
      sessionSecretConfigured: Boolean(c.env.SESSION_SECRET?.trim()),
      emailConfigured: Boolean(c.env.EMAIL_API_KEY?.trim()),
    },
    routesRegistered: router.getRegisteredRoutes().length,
  });
});

router.get('/robots.txt', () => {
  return withSecurityHeaders(
    new Response(
      [
        'User-agent: *',
        'Allow: /',
        'Disallow: /admin',
        'Disallow: /api/admin',
        'Disallow: /api/stream',
        'Sitemap: https://vjemma.site/sitemap.xml',
      ].join('\n'),
      { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }
    )
  );
});

router.get('/sitemap.xml', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const base = (db.settings.domain || 'https://vjemma.site').replace(/\/$/, '');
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
  return withSecurityHeaders(
    new Response(
      `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}</urlset>`,
      { status: 200, headers: { 'Content-Type': 'application/xml; charset=utf-8' } }
    )
  );
});

// ---------- PUBLIC BOOTSTRAP & CATALOG ----------

router.get('/api/bootstrap', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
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

  return json({
    settings: db.settings,
    categories: db.categories.filter((cat) => cat.isVisible).sort((a, b) => a.sortOrder - b.sortOrder),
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

router.get('/api/policies/:slug', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const policy = dbOrRes.policies.find((p) => p.slug === c.params.slug && p.isPublished);
  if (!policy) return json({ error: 'Policy page not found.' }, 404);
  return json({ policy });
});

router.get('/api/movies/:slug', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const movie = db.movies.find((m) => m.slug === c.params.slug || m.id === c.params.slug);
  if (!movie) return json({ error: 'Movie not found.' }, 404);
  const comments = db.comments.filter((cmt) => cmt.movieId === movie.id && cmt.status === 'visible');
  return json({ movie, comments });
});

router.post('/api/movies/:id/share', async (c) => {
  const body = await readJson(c.request);
  const schema = z.object({ platform: z.string().min(1).max(40) });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Invalid share platform.' }, 400);
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const movie = db.movies.find((m) => m.id === c.params.id);
  if (!movie) return json({ error: 'Movie not found.' }, 404);
  movie.sharesCount += 1;
  await saveState(c.env, db);
  return json({ sharesCount: movie.sharesCount });
});

router.post('/api/ads/:id/click', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const ad = db.advertisements.find((a) => a.id === c.params.id);
  if (ad) {
    ad.clicks += 1;
    await saveState(c.env, db);
  }
  return json({ ok: true });
});

router.post('/api/banners/:id/click', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const banner = (db.banners || []).find((b) => b.id === c.params.id);
  if (banner) {
    banner.clicks = (banner.clicks || 0) + 1;
    await saveState(c.env, db);
  }
  return json({ ok: true });
});

router.post('/api/ads/bookings', async (c) => {
  if (!checkRateLimit('ad_booking', c.ip, 8, 60_000)) {
    return json({ error: 'Too many requests. Please wait a moment and try again.' }, 429);
  }
  const body = await readJson(c.request, 4 * 1024 * 1024);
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
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return json(
      { error: 'Please complete all required advertising booking fields (valid start date & duration in weeks).' },
      400
    );
  }
  if (parsed.data.imageUrl && !isSafeImageSource(parsed.data.imageUrl)) {
    return json({ error: 'Invalid banner image format or size (use PNG, JPG, or WebP up to 2.5 MB).' }, 400);
  }
  if (!isSafeDestinationUrl(parsed.data.destinationUrl)) {
    return json({ error: 'Destination link must start with https://, http://, or /' }, 400);
  }

  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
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
  logAudit(
    db,
    'public_enquiry',
    'AD_BOOKING_CREATED',
    booking.id,
    `${booking.businessName} requested ${booking.durationWeeks}w (UGX ${totalPrice.toLocaleString()})`
  );
  await saveState(c.env, db);

  return json(
    {
      booking: {
        id: booking.id,
        status: booking.status,
        paymentStatus: booking.paymentStatus,
        totalPriceUgx: booking.totalPriceUgx,
        weeklyPriceUgx: booking.weeklyPriceUgx,
      },
      message: `Booking enquiry received (${booking.durationWeeks} week(s) · UGX ${totalPrice.toLocaleString()}). Our team will review your advert and confirm payment before publishing.`,
    },
    201
  );
});

// ---------- CUSTOMER AUTHENTICATION & PASSWORD RESET ----------

router.post('/api/auth/register', async (c) => {
  if (!checkRateLimit('register', c.ip, 10, 60_000)) {
    return json({ error: 'Too many requests. Please wait a moment and try again.' }, 429);
  }
  const body = await readJson(c.request);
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
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message;
    return json(
      {
        error:
          firstIssue ||
          'Please fill in a valid name, phone number, email, password (6+ characters), and accept the Terms & Conditions.',
      },
      400
    );
  }

  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const emailLower = parsed.data.email.trim().toLowerCase();
  const phoneClean = parsed.data.phone.trim();
  if (db.users.some((u) => u.email === emailLower)) {
    return json({ error: 'An account with this email already exists.' }, 409);
  }
  if (db.users.some((u) => u.phone === phoneClean)) {
    return json({ error: 'An account with this phone number already exists.' }, 409);
  }

  const termsPol = db.policies.find((p) => p.slug === 'terms-and-conditions');
  const privacyPol = db.policies.find((p) => p.slug === 'privacy-policy');
  const nowIso = new Date().toISOString();

  const user: StoredUser = {
    id: makeId('usr'),
    name: parsed.data.name.trim(),
    phone: phoneClean,
    email: emailLower,
    passwordHash: await hashPassword(parsed.data.password),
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
    createdAt: nowIso,
  });

  const token = await createSession(db, 'user', user.id, c);
  return json({ token, user: sanitizeUser(db, user) }, 201);
});

router.post('/api/auth/login', async (c) => {
  if (!checkRateLimit('login', c.ip, 15, 60_000)) {
    return json({ error: 'Too many requests. Please wait a moment and try again.' }, 429);
  }
  const body = await readJson(c.request);
  const schema = z.object({
    identifier: z.string().min(3).max(120),
    password: z.string().min(1).max(120),
  });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Enter your email/phone and password.' }, 400);
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const idLower = parsed.data.identifier.trim().toLowerCase();
  const user = db.users.find((u) => u.email === idLower || u.phone === parsed.data.identifier.trim());
  if (!user || !(await verifyPassword(parsed.data.password, user.passwordHash))) {
    return json({ error: 'Incorrect email/phone or password.' }, 401);
  }
  if (user.status === 'suspended') {
    return json({ error: 'This account is suspended. Please contact support.' }, 403);
  }
  const token = await createSession(db, 'user', user.id, c);
  return json({ token, user: sanitizeUser(db, user) });
});

router.post('/api/auth/forgot-password', async (c) => {
  if (!checkRateLimit('forgot_pw', c.ip, 6, 60_000)) {
    return json({ error: 'Too many reset requests. Please wait a minute.' }, 429);
  }
  const body = await readJson(c.request);
  const schema = z.object({ email: z.string().email().max(120) });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Enter a valid email address.' }, 400);

  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const emailLower = parsed.data.email.trim().toLowerCase();
  const user = db.users.find((u) => u.email === emailLower && u.status === 'active');

  let emailDelivered = false;
  if (user) {
    const rawToken = randomBase64Url(24);
    const tokenHash = await hashToken(rawToken);
    const nowIso = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    if (!db.passwordResets) db.passwordResets = {};
    db.passwordResets[tokenHash] = { userId: user.id, expiresAt, createdAt: nowIso };
    await saveState(c.env, db);

    const resetLink = `${c.origin}/reset-password?token=${encodeURIComponent(rawToken)}`;
    emailDelivered = await sendOptionalEmail(
      c.env,
      db,
      user.email,
      'Reset Your VJ Emma Account Password',
      `Hello ${user.name},\n\nWe received a request to reset your password for ${db.settings.siteName}.\nReset Link (valid 30 minutes): ${resetLink}\n\nIf you did not request this, you can safely ignore this message.`
    );
  }

  return json({
    ok: true,
    emailDelivered,
    message:
      'If an account matches that email address, a password reset link has been prepared. If email sending is not configured yet, contact support via WhatsApp +256 776 043 203.',
  });
});

router.post('/api/auth/reset-password', async (c) => {
  if (!checkRateLimit('reset_pw', c.ip, 10, 60_000)) {
    return json({ error: 'Too many attempts. Please wait a minute.' }, 429);
  }
  const body = await readJson(c.request);
  const schema = z.object({
    token: z.string().min(16).max(200),
    newPassword: z.string().min(6).max(120),
  });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Provide a valid reset token and password (6+ characters).' }, 400);

  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const tokenHash = await hashToken(parsed.data.token.trim());
  const entry = db.passwordResets?.[tokenHash];
  if (!entry || entry.usedAt || new Date(entry.expiresAt).getTime() <= Date.now()) {
    return json({ error: 'This password reset link is invalid or has expired.' }, 400);
  }
  const user = db.users.find((u) => u.id === entry.userId);
  if (!user) return json({ error: 'Account not found.' }, 404);

  user.passwordHash = await hashPassword(parsed.data.newPassword);
  entry.usedAt = new Date().toISOString();
  // Revoke existing sessions after password reset
  db.sessions = db.sessions.filter((s) => !(s.subjectType === 'user' && s.subjectId === user.id));
  logAudit(db, user.email, 'PASSWORD_RESET', user.id, 'Password reset completed and active sessions revoked.');
  await saveState(c.env, db);

  return json({ ok: true, message: 'Password updated. Please sign in with your new password.' });
});

router.post('/api/auth/logout', async (c) => {
  const token = extractBearer(c.request);
  if (token && c.env.DB) {
    const db = await loadState(c.env);
    const h = await hashToken(token);
    db.sessions = db.sessions.filter((s) => s.tokenHash !== h);
    await saveState(c.env, db);
  }
  return json({ ok: true });
});

router.get('/api/auth/me', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const auth = await requireUser(c, db);
  if (auth instanceof Response) return auth;
  const { user: authUser } = auth;
  const { changed } = getActiveSubscription(db, authUser.id);
  if (changed) await saveState(c.env, db);

  const sessions = db.sessions
    .filter((s) => s.subjectType === 'user' && s.subjectId === authUser.id)
    .map((s) => ({
      id: s.tokenHash.slice(0, 12),
      deviceLabel: s.deviceLabel,
      ipAddress: s.ipAddress,
      createdAt: s.createdAt,
      expiresAt: s.expiresAt,
    }));

  return json({
    user: sanitizeUser(db, authUser),
    likes: db.likes[authUser.id] || [],
    watchlist: db.watchlists[authUser.id] || [],
    watchProgress: db.watchProgress[authUser.id] || {},
    payments: db.payments.filter((p) => p.userId === authUser.id),
    requests: db.movieRequests.filter((r) => r.userId === authUser.id),
    notifications: db.notifications.filter((n) => n.userId === null || n.userId === authUser.id),
    sessions,
  });
});

router.patch('/api/auth/profile', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const auth = await requireUser(c, db);
  if (auth instanceof Response) return auth;
  const body = await readJson(c.request);
  const schema = z.object({
    name: z.string().min(2).max(80).optional(),
    phone: z.string().min(9).max(20).optional(),
  });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Invalid profile details.' }, 400);
  if (parsed.data.name) auth.user.name = parsed.data.name.trim();
  if (parsed.data.phone) auth.user.phone = parsed.data.phone.trim();
  await saveState(c.env, db);
  return json({ user: sanitizeUser(db, auth.user) });
});

router.post('/api/auth/change-password', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const auth = await requireUser(c, db);
  if (auth instanceof Response) return auth;
  const body = await readJson(c.request);
  const schema = z.object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(6).max(120),
  });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'New password must be at least 6 characters.' }, 400);
  if (!(await verifyPassword(parsed.data.currentPassword, auth.user.passwordHash))) {
    return json({ error: 'Current password is incorrect.' }, 400);
  }
  auth.user.passwordHash = await hashPassword(parsed.data.newPassword);
  await saveState(c.env, db);
  return json({ ok: true });
});

router.post('/api/auth/sessions/revoke', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const auth = await requireUser(c, db);
  if (auth instanceof Response) return auth;
  const body = await readJson(c.request);
  const schema = z.object({ sessionIdPrefix: z.string().min(6) });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Invalid session.' }, 400);
  db.sessions = db.sessions.filter(
    (s) => !(s.subjectType === 'user' && s.subjectId === auth.user.id && s.tokenHash.startsWith(parsed.data.sessionIdPrefix))
  );
  await saveState(c.env, db);
  return json({ ok: true });
});

// ---------- USER INTERACTIONS ----------

router.post('/api/movies/:id/like', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const auth = await requireUser(c, db);
  if (auth instanceof Response) return auth;
  const movie = db.movies.find((m) => m.id === c.params.id);
  if (!movie) return json({ error: 'Movie not found.' }, 404);
  const list = db.likes[auth.user.id] || [];
  let liked = false;
  if (list.includes(movie.id)) {
    db.likes[auth.user.id] = list.filter((id) => id !== movie.id);
    movie.likesCount = Math.max(0, movie.likesCount - 1);
  } else {
    db.likes[auth.user.id] = [...list, movie.id];
    movie.likesCount += 1;
    liked = true;
  }
  await saveState(c.env, db);
  return json({ liked, likesCount: movie.likesCount, likes: db.likes[auth.user.id] });
});

router.post('/api/movies/:id/watchlist', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const auth = await requireUser(c, db);
  if (auth instanceof Response) return auth;
  const movie = db.movies.find((m) => m.id === c.params.id);
  if (!movie) return json({ error: 'Movie not found.' }, 404);
  const list = db.watchlists[auth.user.id] || [];
  let saved = false;
  if (list.includes(movie.id)) {
    db.watchlists[auth.user.id] = list.filter((id) => id !== movie.id);
  } else {
    db.watchlists[auth.user.id] = [...list, movie.id];
    saved = true;
  }
  await saveState(c.env, db);
  return json({ saved, watchlist: db.watchlists[auth.user.id] });
});

router.post('/api/movies/:id/comments', async (c) => {
  if (!checkRateLimit('comment', c.ip, 8, 60_000)) {
    return json({ error: 'Too many requests. Please wait a moment and try again.' }, 429);
  }
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const auth = await requireUser(c, db);
  if (auth instanceof Response) return auth;
  const body = await readJson(c.request);
  const schema = z.object({ body: z.string().min(2).max(500) });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Comment must be between 2 and 500 characters.' }, 400);
  const movie = db.movies.find((m) => m.id === c.params.id);
  if (!movie) return json({ error: 'Movie not found.' }, 404);
  const comment = {
    id: makeId('cmt'),
    movieId: movie.id,
    userId: auth.user.id,
    userName: auth.user.name,
    body: parsed.data.body.trim(),
    status: 'visible' as const,
    createdAt: new Date().toISOString(),
  };
  db.comments.unshift(comment);
  await saveState(c.env, db);
  return json({ comment }, 201);
});

router.post('/api/comments/:id/report', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const auth = await requireUser(c, db);
  if (auth instanceof Response) return auth;
  const body = await readJson(c.request);
  const schema = z.object({ reason: z.string().min(3).max(200) });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Please provide a brief reason.' }, 400);
  const comment = db.comments.find((cmt) => cmt.id === c.params.id);
  if (!comment) return json({ error: 'Comment not found.' }, 404);
  comment.status = 'flagged';
  db.commentReports.push({
    id: makeId('rep'),
    commentId: comment.id,
    userId: auth.user.id,
    reason: parsed.data.reason.trim(),
    createdAt: new Date().toISOString(),
  });
  await saveState(c.env, db);
  return json({ ok: true });
});

router.post('/api/progress', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const auth = await requireUser(c, db);
  if (auth instanceof Response) return auth;
  const body = await readJson(c.request);
  const schema = z.object({
    movieId: z.string().min(1),
    episodeId: z.string().optional(),
    positionSeconds: z.number().min(0),
    durationSeconds: z.number().min(0),
  });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Invalid progress payload.' }, 400);
  if (!db.watchProgress[auth.user.id]) db.watchProgress[auth.user.id] = {};
  db.watchProgress[auth.user.id][parsed.data.movieId] = {
    episodeId: parsed.data.episodeId,
    positionSeconds: Math.floor(parsed.data.positionSeconds),
    durationSeconds: Math.floor(parsed.data.durationSeconds),
    updatedAt: new Date().toISOString(),
  };
  await saveState(c.env, db);
  return json({ ok: true });
});

router.post('/api/requests', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const auth = await requireUser(c, db);
  if (auth instanceof Response) return auth;
  const body = await readJson(c.request);
  const schema = z.object({
    title: z.string().min(2).max(120),
    yearHint: z.string().max(10).optional(),
    notes: z.string().max(400).optional(),
  });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Please provide the movie title.' }, 400);
  const nowIso = new Date().toISOString();
  const reqItem = {
    id: makeId('req'),
    userId: auth.user.id,
    userName: auth.user.name,
    title: parsed.data.title.trim(),
    yearHint: (parsed.data.yearHint || '').trim(),
    notes: (parsed.data.notes || '').trim(),
    status: 'pending' as const,
    adminNote: '',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  db.movieRequests.unshift(reqItem);
  await saveState(c.env, db);
  return json({ request: reqItem }, 201);
});

// ---------- PROTECTED STREAMING & R2 RANGE DELIVERY ----------

router.post('/api/stream/authorize', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const auth = await requireUser(c, db);
  if (auth instanceof Response) return auth;
  const body = await readJson(c.request);
  const schema = z.object({
    movieId: z.string().min(1),
    episodeId: z.string().optional(),
    action: z.enum(['stream', 'download']).default('stream'),
  });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Invalid request.' }, 400);

  const { subscription: sub } = getActiveSubscription(db, auth.user.id);
  if (!sub) {
    return json({ error: 'An active subscription is required to stream or download this movie.' }, 402);
  }
  const movie = db.movies.find((m) => m.id === parsed.data.movieId);
  if (!movie) return json({ error: 'Movie not found.' }, 404);
  const plan = db.plans.find((p) => p.id === sub.planId);
  if (parsed.data.action === 'download' && plan && !plan.allowDownloads) {
    return json({ error: 'Your current plan does not include downloads.' }, 403);
  }

  if (parsed.data.action === 'stream') movie.viewsCount += 1;
  await saveState(c.env, db);

  const expMs = Date.now() + 15 * 60 * 1000;
  const expiresAt = new Date(expMs).toISOString();
  const accessToken = randomHex(16);
  const episode = parsed.data.episodeId ? movie.episodes?.find((e) => e.id === parsed.data.episodeId) : undefined;
  const rawRenditions = episode?.renditions || movie.renditions;

  const signer = getStreamSigningKey(c.env);
  const rawTarget = movie.r2Key || rawRenditions[0]?.url || '';
  const r2Key = rawTarget ? extractR2KeyFromUrl(rawTarget, db.settings.r2PublicMediaUrl) : '';
  const hasDirectR2Object = Boolean(c.env.MOVIES_BUCKET && r2Key && isSafeR2Key(r2Key) && !/^https?:\/\//i.test(r2Key));

  let downloadUrl: string | undefined;
  let downloadNotice: string | undefined;
  let protectedStreamUrl: string | undefined;

  if (hasDirectR2Object) {
    const fileName = `${movie.title}${episode ? ` - S${episode.seasonNumber}E${episode.episodeNumber}` : ''}.${(
      movie.sourceFormat || 'mp4'
    ).toLowerCase()}`;
    const signed = await signStreamToken(
      {
        movieId: movie.id,
        episodeId: episode?.id,
        key: r2Key,
        exp: expMs,
        action: parsed.data.action,
        fileName,
      },
      signer
    );
    const signedUrl = `/api/stream/r2/${encodeURIComponent(signed)}`;
    if (parsed.data.action === 'download') {
      downloadUrl = signedUrl;
      downloadNotice = 'Secure 15-minute Cloudflare R2 download link generated via Worker binding.';
    } else {
      protectedStreamUrl = signedUrl;
    }
  } else if (parsed.data.action === 'download') {
    downloadNotice =
      'Short-lived download link authorized (valid 15 minutes). Bind MOVIES_BUCKET or link an R2 object key for private Worker downloads.';
  }

  return json({
    authorized: true,
    expiresAt,
    accessToken,
    action: parsed.data.action,
    renditions: rawRenditions,
    protectedStreamUrl,
    downloadUrl,
    downloadNotice,
  });
});

router.get('/api/stream/r2/:token', async (c) => {
  if (!c.env.MOVIES_BUCKET) {
    return json({ error: 'R2 storage binding (MOVIES_BUCKET) is not configured.' }, 503);
  }
  const verified = await verifyStreamToken(c.params.token, getStreamSigningKey(c.env));
  if (!verified) {
    return json({ error: 'Stream or download authorization token is invalid or expired.' }, 403);
  }
  return streamR2ObjectWithRange(c.request, c.env.MOVIES_BUCKET, verified.key, {
    action: verified.action,
    fileName: verified.fileName,
  });
});

// ---------- PAYMENTS (INTESAPAY + GOSENTEPAY + WEBHOOKS) ----------

router.post('/api/payments/initiate', async (c) => {
  if (!checkRateLimit('pay', c.ip, 12, 60_000)) {
    return json({ error: 'Too many requests. Please wait a moment and try again.' }, 429);
  }
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const auth = await requireUser(c, db);
  if (auth instanceof Response) return auth;

  const body = await readJson(c.request);
  const schema = z.object({
    planId: z.string().min(1),
    gatewayKey: z.enum(['intesapay', 'gosentepay', 'intasend', 'pesapal', 'flutterwave']),
    phone: z.string().min(9).max(20),
  });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Please select a plan, gateway, and valid Uganda phone number.' }, 400);

  const plan = db.plans.find((p) => p.id === parsed.data.planId && p.isEnabled);
  if (!plan) return json({ error: 'Selected plan is unavailable.' }, 404);
  const gateway = db.gateways.find((g) => g.providerKey === parsed.data.gatewayKey && g.isEnabled);
  if (!gateway) return json({ error: 'Selected payment gateway is disabled.' }, 400);

  const ref = `VJE-${Date.now().toString(36).toUpperCase()}-${randomHex(2).toUpperCase()}`;
  const payment: PaymentRecord = {
    id: makeId('pay'),
    userId: auth.user.id,
    userName: auth.user.name,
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
  await saveState(c.env, db);

  const callbackUrl = `${c.origin}/api/payments/webhooks/${gateway.providerKey}`;

  if (gateway.mode === 'live') {
    const result = await initiateGatewayDeposit(
      gateway,
      {
        amountUgx: payment.amountUgx,
        phone: payment.phone,
        email: auth.user.email,
        ref: payment.providerRef,
        callbackUrl,
      },
      c.env.SESSION_SECRET,
      getGatewayEnvFallback(c.env, gateway.providerKey)
    );
    if (!result.ok) {
      payment.status = 'failed';
      payment.failureReason = result.message;
      await saveState(c.env, db);
    }
    return json(
      {
        payment,
        mode: result.mode,
        ok: result.ok,
        message: result.message,
        endpointPreview: result.endpointUsed || gateway.baseUrl,
      },
      result.ok ? 201 : 400
    );
  }

  return json(
    {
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
    },
    201
  );
});

router.post('/api/payments/:id/sandbox-verify', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const auth = await requireUser(c, db);
  if (auth instanceof Response) return auth;
  const body = await readJson(c.request);
  const schema = z.object({ outcome: z.enum(['successful', 'failed']) });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Invalid outcome.' }, 400);

  const payment = db.payments.find((p) => p.id === c.params.id && p.userId === auth.user.id);
  if (!payment) return json({ error: 'Transaction not found.' }, 404);
  const gw = db.gateways.find((g) => g.providerKey === payment.gatewayKey);
  if (gw && gw.mode === 'live') {
    return json({ error: 'Sandbox verification is disabled while this payment gateway is in LIVE mode.' }, 403);
  }
  if (payment.status === 'successful') {
    return json({ payment, subscription: getActiveSubscription(db, auth.user.id).subscription, alreadyProcessed: true });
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
    await activateSubscriptionForPayment(db, payment.id);
  } else {
    payment.status = 'failed';
    payment.failureReason = 'Customer declined or cancelled mobile money prompt (sandbox).';
  }
  await saveState(c.env, db);

  return json({ payment, subscription: getActiveSubscription(db, auth.user.id).subscription });
});

async function handlePaymentWebhook(c: RouteContext, providerOverride?: string): Promise<Response> {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const provider = String(providerOverride || c.params.provider || '').toLowerCase();
  const rawBody = await c.request.text();
  let body: Record<string, unknown> = {};
  try {
    body = rawBody.trim() ? (JSON.parse(rawBody) as Record<string, unknown>) : {};
  } catch {
    return json({ error: 'Invalid webhook JSON payload.' }, 400);
  }

  const nested = body.data && typeof body.data === 'object' ? (body.data as Record<string, unknown>) : {};
  const ref = String(
    body.merchantReference || nested.merchantReference || body.ref || body.reference || body.api_ref || ''
  ).trim();

  const gwConfig = db.gateways.find((g) => g.providerKey === provider);
  if (provider === 'intesapay') {
    const fallback = getGatewayEnvFallback(c.env, 'intesapay');
    const signingSecret =
      (await decryptSecret(gwConfig?.encryptedWebhookSecret || '', c.env.SESSION_SECRET)) ||
      fallback.webhookSecret ||
      '';
    if (signingSecret) {
      const sigHeader =
        c.request.headers.get('x-intesapay-signature') ||
        c.request.headers.get('x-webhook-signature') ||
        c.request.headers.get('intesapay-signature') ||
        '';
      if (!sigHeader || !(await verifyIntesaPayWebhookSignature(rawBody, sigHeader, signingSecret))) {
        logAudit(db, 'webhook_verifier', 'WEBHOOK_SIGNATURE_REJECTED', ref || provider, 'Missing or invalid IntesaPay HMAC-SHA256 signature.');
        await saveState(c.env, db);
        return json({ error: 'Invalid webhook signature.' }, 401);
      }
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
  await saveState(c.env, db);

  // Workers-native background verification via ctx.waitUntil() — never trust webhook payload alone
  if (ref) {
    c.ctx.waitUntil(
      (async () => {
        try {
          const currentDb = await loadState(c.env);
          const payment = currentDb.payments.find((p) => p.providerRef === ref && p.gatewayKey === provider);
          const gw = currentDb.gateways.find((g) => g.providerKey === provider);
          if (!payment || !gw || payment.status === 'successful') return;
          const verify = await verifyGatewayTransaction(
            gw,
            ref,
            c.env.SESSION_SECRET,
            getGatewayEnvFallback(c.env, provider)
          );
          const ev = currentDb.webhookEvents.find((e) => e.id === eventId);
          if (verify.verified && verify.transactionStatus === 'successful') {
            const amountOk =
              typeof verify.amount !== 'number' || Number.isNaN(verify.amount) || Math.round(verify.amount) >= payment.amountUgx;
            if (amountOk) {
              await activateSubscriptionForPayment(currentDb, payment.id);
              if (ev) ev.processed = true;
              logAudit(currentDb, 'webhook_verifier', 'PAYMENT_VERIFIED', payment.providerRef, `Verified ${payment.gatewayKey} UGX ${payment.amountUgx}`);
            } else {
              payment.status = 'failed';
              payment.failureReason = 'Provider verified amount did not match plan price.';
              logAudit(currentDb, 'webhook_verifier', 'PAYMENT_AMOUNT_MISMATCH', payment.providerRef, `Expected ${payment.amountUgx}, got ${verify.amount}`);
            }
            await saveState(c.env, currentDb);
          } else if (verify.verified === false && verify.transactionStatus === 'failed') {
            payment.status = 'failed';
            payment.failureReason = 'Provider confirmed transaction failed.';
            if (ev) ev.processed = true;
            await saveState(c.env, currentDb);
          }
        } catch (err) {
          console.error('Webhook verification error:', err);
        }
      })()
    );
  }

  return json({ received: true }, 200);
}

router.post('/api/payments/webhooks/:provider', (c) => handlePaymentWebhook(c));
router.post('/api/gosentepay/callback', (c) => handlePaymentWebhook(c, 'gosentepay'));
router.post('/api/intesapay/callback', (c) => handlePaymentWebhook(c, 'intesapay'));

// ---------- ADMIN AUTH & TOTP 2FA ----------

router.get('/api/admin/status', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const envPasscodeSet = Boolean(c.env.ADMIN_PASSCODE && c.env.ADMIN_PASSCODE.trim().length > 0);
  const needsSetup = !envPasscodeSet && db.admins.length === 0;
  const sess = await findSession(c, db, 'admin');
  const admin = sess ? db.admins.find((a) => a.id === sess.subjectId) : null;
  return json({
    needsSetup,
    envPasscodeSet,
    authenticated: Boolean(admin),
    admin: admin
      ? { id: admin.id, name: admin.name, email: admin.email, role: admin.role, totpEnabled: Boolean(admin.totpEnabled) }
      : null,
  });
});

router.post('/api/admin/setup', async (c) => {
  if (!checkRateLimit('admin_setup', c.ip, 6, 60_000)) {
    return json({ error: 'Too many requests. Please wait a moment and try again.' }, 429);
  }
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  if (c.env.ADMIN_PASSCODE?.trim() || db.admins.length > 0) {
    return json({ error: 'Admin account is already configured.' }, 403);
  }
  const body = await readJson(c.request);
  const schema = z.object({
    name: z.string().min(2).max(80),
    email: z.string().email().max(120),
    password: z.string().min(8).max(120),
  });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Enter a name, valid email, and strong password (8+ chars).' }, 400);

  const nowIso = new Date().toISOString();
  const admin: StoredAdmin = {
    id: makeId('adm'),
    name: parsed.data.name.trim(),
    email: parsed.data.email.trim().toLowerCase(),
    passwordHash: await hashPassword(parsed.data.password),
    role: 'super_admin',
    totpEnabled: false,
    lastLoginAt: nowIso,
    createdAt: nowIso,
  };
  db.admins.push(admin);
  logAudit(db, admin.email, 'ADMIN_SETUP', admin.id, 'Initial super administrator account claimed.');
  const token = await createSession(db, 'admin', admin.id, c);
  return json(
    { token, admin: { id: admin.id, name: admin.name, email: admin.email, role: admin.role, totpEnabled: false } },
    201
  );
});

router.post('/api/admin/login', async (c) => {
  if (!checkRateLimit('admin_login', c.ip, 10, 60_000)) {
    return json({ error: 'Too many requests. Please wait a moment and try again.' }, 429);
  }
  const body = await readJson(c.request);
  const schema = z.object({
    email: z.string().email().max(120),
    password: z.string().min(1).max(120),
    totpCode: z.string().max(12).optional(),
  });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Enter administrator email and password.' }, 400);

  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const envPass = c.env.ADMIN_PASSCODE?.trim() || '';
  const emailLower = parsed.data.email.trim().toLowerCase();

  let admin = db.admins.find((a) => a.email === emailLower);
  const envAuthorized = Boolean(envPass && timingSafeEqualString(parsed.data.password, envPass));

  if (envAuthorized && !admin) {
    const nowIso = new Date().toISOString();
    admin = {
      id: makeId('adm'),
      name: 'Owner Admin',
      email: emailLower,
      passwordHash: await hashPassword(envPass),
      role: 'super_admin',
      totpEnabled: false,
      lastLoginAt: nowIso,
      createdAt: nowIso,
    };
    db.admins.push(admin);
  } else if (!envAuthorized && (!admin || !(await verifyPassword(parsed.data.password, admin.passwordHash)))) {
    return json({ error: 'Invalid administrator credentials.' }, 401);
  }

  if (admin!.totpEnabled && admin!.totpSecretEncrypted) {
    const code = (parsed.data.totpCode || '').trim();
    if (!code) {
      return json({ totpRequired: true, message: 'Enter the 6-digit code from your authenticator app.' });
    }
    const secret = await decryptSecret(admin!.totpSecretEncrypted, c.env.SESSION_SECRET);
    if (!secret || !(await verifyTotpCode(secret, code))) {
      logAudit(db, admin!.email, 'ADMIN_2FA_FAILED', admin!.id, `Invalid 2FA code from ${c.ip}`);
      await saveState(c.env, db);
      return json({ error: 'Invalid 6-digit authenticator code.', totpRequired: true }, 401);
    }
  }

  admin!.lastLoginAt = new Date().toISOString();
  logAudit(db, admin!.email, 'ADMIN_LOGIN', admin!.id, `Signed in from ${c.ip}${admin!.totpEnabled ? ' (2FA verified)' : ''}`);
  const token = await createSession(db, 'admin', admin!.id, c);
  return json({
    token,
    admin: {
      id: admin!.id,
      name: admin!.name,
      email: admin!.email,
      role: admin!.role,
      totpEnabled: Boolean(admin!.totpEnabled),
    },
  });
});

router.post('/api/admin/totp/setup', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const admin = await requireAdmin(c, db);
  if (admin instanceof Response) return admin;
  const secret = generateBase32Secret(20);
  admin.totpPendingSecretEncrypted = await encryptSecret(secret, c.env.SESSION_SECRET);
  await saveState(c.env, db);
  const otpAuthUri = buildOtpAuthUri(admin.email, secret, 'VJ Emma True Light Admin');
  return json({ secret, otpAuthUri });
});

router.post('/api/admin/totp/enable', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const admin = await requireAdmin(c, db);
  if (admin instanceof Response) return admin;
  const body = await readJson(c.request);
  const schema = z.object({ code: z.string().min(6).max(10) });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Enter the 6-digit code from your authenticator app.' }, 400);
  const pending = await decryptSecret(admin.totpPendingSecretEncrypted || '', c.env.SESSION_SECRET);
  if (!pending) return json({ error: 'Start 2FA setup first to generate a secret key.' }, 400);
  if (!(await verifyTotpCode(pending, parsed.data.code))) {
    return json({ error: 'Code does not match. Check your phone clock and try again.' }, 400);
  }
  admin.totpSecretEncrypted = admin.totpPendingSecretEncrypted;
  admin.totpPendingSecretEncrypted = undefined;
  admin.totpEnabled = true;
  logAudit(db, admin.email, 'ADMIN_2FA_ENABLED', admin.id, 'Enabled TOTP two-factor authentication.');
  await saveState(c.env, db);
  return json({ ok: true, totpEnabled: true });
});

router.post('/api/admin/totp/disable', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const admin = await requireAdmin(c, db);
  if (admin instanceof Response) return admin;
  const body = await readJson(c.request);
  const schema = z.object({ code: z.string().min(6).max(10) });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Enter your current 6-digit authenticator code to disable 2FA.' }, 400);
  const activeSecret = await decryptSecret(admin.totpSecretEncrypted || '', c.env.SESSION_SECRET);
  if (activeSecret && !(await verifyTotpCode(activeSecret, parsed.data.code))) {
    return json({ error: 'Invalid 6-digit authenticator code.' }, 401);
  }
  admin.totpEnabled = false;
  admin.totpSecretEncrypted = undefined;
  admin.totpPendingSecretEncrypted = undefined;
  logAudit(db, admin.email, 'ADMIN_2FA_DISABLED', admin.id, 'Disabled TOTP two-factor authentication.');
  await saveState(c.env, db);
  return json({ ok: true, totpEnabled: false });
});

// ---------- ADMIN OVERVIEW & CATALOG CRUD ----------

router.get('/api/admin/overview', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;

  const activeSubs = db.users.filter((u) => getActiveSubscription(db, u.id).subscription !== null).length;
  const expiredSubs = db.subscriptions.filter((s) => s.status === 'expired').length;
  const totalRevenueUgx = db.payments
    .filter((p) => p.status === 'successful')
    .reduce((sum, p) => sum + p.amountUgx, 0);
  const totalEpisodes = db.movies.reduce((sum, m) => sum + (m.episodes?.length || 0), 0);

  return json({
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
    categories: [...db.categories].sort((a, b) => a.sortOrder - b.sortOrder),
    customers: db.users.map((u) => sanitizeUser(db, u)),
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
    vaultStatus: getVaultStatus(db, c.env),
    policies: [...db.policies].sort((a, b) => a.sortOrder - b.sortOrder),
    services: [...db.services].sort((a, b) => a.sortOrder - b.sortOrder),
    auditLogs: db.auditLogs.slice(0, 80),
  });
});

router.post('/api/admin/movies', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;
  const body = await readJson(c.request);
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
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Please complete all required movie details.' }, 400);

  const slug =
    parsed.data.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') +
    '-' +
    randomHex(2);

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
  logAudit(db, authAdmin.email, 'MOVIE_CREATE', movie.id, `Added "${movie.title}" (${movie.sourceFormat})`);
  await saveState(c.env, db);
  return json({ movie }, 201);
});

router.patch('/api/admin/movies/:id', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;
  const body = await readJson(c.request);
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
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Invalid movie update fields.' }, 400);
  const movie = db.movies.find((m) => m.id === c.params.id);
  if (!movie) return json({ error: 'Movie not found.' }, 404);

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
  logAudit(db, authAdmin.email, 'MOVIE_UPDATE', movie.id, `Updated "${movie.title}"`);
  await saveState(c.env, db);
  return json({ movie });
});

router.post('/api/admin/movies/:id/episodes', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;
  const body = await readJson(c.request);
  const schema = z.object({
    seasonNumber: z.number().int().min(1).max(100),
    episodeNumber: z.number().int().min(1).max(999),
    title: z.string().min(1).max(160),
    description: z.string().max(1000).default(''),
    durationMinutes: z.number().int().min(1).max(400).default(45),
    videoUrl: z.string().max(600).default(''),
    format: z.enum(['HLS', 'MP4', 'WEBM', 'DASH', 'FLV', 'TS', 'MKV', 'OGG', 'MOV', 'AVI', 'YOUTUBE', 'EXTERNAL']).default('HLS'),
  });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Please complete valid episode details.' }, 400);
  const movie = db.movies.find((m) => m.id === c.params.id);
  if (!movie) return json({ error: 'Series/movie not found.' }, 404);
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
  logAudit(db, authAdmin.email, 'EPISODE_CREATE', episode.id, `Added S${episode.seasonNumber}E${episode.episodeNumber} "${episode.title}" to "${movie.title}"`);
  await saveState(c.env, db);
  return json({ episode, movie }, 201);
});

router.patch('/api/admin/movies/:id/episodes/:epId', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;
  const body = await readJson(c.request);
  const schema = z.object({
    seasonNumber: z.number().int().min(1).max(100).optional(),
    episodeNumber: z.number().int().min(1).max(999).optional(),
    title: z.string().min(1).max(160).optional(),
    description: z.string().max(1000).optional(),
    durationMinutes: z.number().int().min(1).max(400).optional(),
    videoUrl: z.string().max(600).optional(),
    format: z.enum(['HLS', 'MP4', 'WEBM', 'DASH', 'FLV', 'TS', 'MKV', 'OGG', 'MOV', 'AVI', 'YOUTUBE', 'EXTERNAL']).optional(),
  });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Invalid episode details.' }, 400);
  const movie = db.movies.find((m) => m.id === c.params.id);
  const episode = movie?.episodes?.find((e) => e.id === c.params.epId);
  if (!movie || !episode) return json({ error: 'Episode not found.' }, 404);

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
  logAudit(db, authAdmin.email, 'EPISODE_UPDATE', episode.id, `Updated S${episode.seasonNumber}E${episode.episodeNumber} of "${movie.title}"`);
  await saveState(c.env, db);
  return json({ episode, movie });
});

router.delete('/api/admin/movies/:id/episodes/:epId', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;
  const movie = db.movies.find((m) => m.id === c.params.id);
  if (!movie || !movie.episodes) return json({ error: 'Episode not found.' }, 404);
  const ep = movie.episodes.find((e) => e.id === c.params.epId);
  if (!ep) return json({ error: 'Episode not found.' }, 404);
  movie.episodes = movie.episodes.filter((e) => e.id !== c.params.epId);
  logAudit(db, authAdmin.email, 'EPISODE_DELETE', ep.id, `Removed episode "${ep.title}" from "${movie.title}" (R2 untouched).`);
  await saveState(c.env, db);
  return json({ ok: true, movie });
});

router.delete('/api/admin/movies/:id', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;
  const movie = db.movies.find((m) => m.id === c.params.id);
  if (!movie) return json({ error: 'Movie not found.' }, 404);
  db.movies = db.movies.filter((m) => m.id !== c.params.id);
  logAudit(db, authAdmin.email, 'MOVIE_DELETE', movie.id, `Deleted catalog entry "${movie.title}" (R2 object untouched).`);
  await saveState(c.env, db);
  return json({ ok: true });
});

// ---------- ADMIN PLANS, GATEWAYS, VAULT, R2 ----------

router.patch('/api/admin/plans/:id', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;
  const body = await readJson(c.request);
  const schema = z.object({
    priceUgx: z.number().int().min(500).max(5_000_000).optional(),
    durationDays: z.number().int().min(1).max(365).optional(),
    isEnabled: z.boolean().optional(),
    allowDownloads: z.boolean().optional(),
  });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Invalid plan update.' }, 400);
  const plan = db.plans.find((p) => p.id === c.params.id);
  if (!plan) return json({ error: 'Plan not found.' }, 404);
  Object.assign(plan, parsed.data);
  logAudit(db, authAdmin.email, 'PLAN_UPDATE', plan.id, `Updated ${plan.name} to UGX ${plan.priceUgx} / ${plan.durationDays}d`);
  await saveState(c.env, db);
  return json({ plan });
});

router.patch('/api/admin/gateways/:providerKey', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;
  const body = await readJson(c.request);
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
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Invalid gateway configuration.' }, 400);
  const gw = db.gateways.find((g) => g.providerKey === c.params.providerKey);
  if (!gw) return json({ error: 'Gateway not found.' }, 404);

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
  if (parsed.data.apiKey?.trim()) {
    const raw = parsed.data.apiKey.trim();
    gw.encryptedApiKey = await encryptSecret(raw, c.env.SESSION_SECRET);
    gw.hasApiKey = true;
    gw.maskedApiKey = maskSecret(true, raw.slice(-4));
  }
  if (parsed.data.secretKey?.trim()) {
    gw.encryptedSecretKey = await encryptSecret(parsed.data.secretKey.trim(), c.env.SESSION_SECRET);
    gw.hasSecretKey = true;
  }
  if (parsed.data.webhookSecret?.trim()) {
    gw.encryptedWebhookSecret = await encryptSecret(parsed.data.webhookSecret.trim(), c.env.SESSION_SECRET);
    gw.hasWebhookSecret = true;
  }

  logAudit(db, authAdmin.email, 'GATEWAY_UPDATE', gw.providerKey, `Updated ${gw.displayName} (${gw.mode}, enabled=${gw.isEnabled})`);
  await saveState(c.env, db);
  return json({ gateway: sanitizeGateway(gw) });
});

router.post('/api/admin/gateways/:providerKey/test', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;
  const gw = db.gateways.find((g) => g.providerKey === c.params.providerKey);
  if (!gw) return json({ error: 'Gateway not found.' }, 404);
  const result = await testGatewayConnection(gw, c.env.SESSION_SECRET, getGatewayEnvFallback(c.env, gw.providerKey));
  gw.lastTestAt = new Date().toISOString();
  gw.lastTestStatus = result.ok
    ? `✓ ${result.message}${result.details ? ` (${result.details})` : ''}`
    : result.message;
  logAudit(db, authAdmin.email, 'GATEWAY_TEST', gw.providerKey, `${result.ok ? 'OK' : 'WARN'}: ${result.message}`);
  await saveState(c.env, db);
  return json({ ok: result.ok, gateway: sanitizeGateway(gw), message: gw.lastTestStatus });
});

router.post('/api/admin/gateways/:providerKey/disconnect', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;
  const gw = db.gateways.find((g) => g.providerKey === c.params.providerKey);
  if (!gw) return json({ error: 'Gateway not found.' }, 404);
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
  logAudit(db, authAdmin.email, 'GATEWAY_DISCONNECT', gw.providerKey, `Cleared credentials for ${gw.displayName}`);
  await saveState(c.env, db);
  return json({ gateway: sanitizeGateway(gw) });
});

router.patch('/api/admin/vault', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;
  if (!db.vault) db.vault = {};
  const body = (await readJson<Record<string, unknown>>(c.request)) || {};
  const updated: string[] = [];

  for (const key of VAULT_KEYS) {
    const val = body[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      const clean = val.trim();
      db.vault[key] = {
        encrypted: await encryptSecret(clean, c.env.SESSION_SECRET),
        masked: maskSecret(true, clean.length >= 4 ? clean.slice(-4) : ''),
        updatedAt: new Date().toISOString(),
      };
      updated.push(key);
    }
  }

  if (updated.length > 0) {
    logAudit(db, authAdmin.email, 'VAULT_UPDATE', 'secrets_vault', `Encrypted & saved: ${updated.join(', ')}`);
    await saveState(c.env, db);
  }
  return json({ vaultStatus: getVaultStatus(db, c.env), updated });
});

router.delete('/api/admin/vault/:key', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;
  const key = c.params.key;
  if (!(VAULT_KEYS as readonly string[]).includes(key)) {
    return json({ error: 'Unknown secret key.' }, 400);
  }
  if (db.vault && db.vault[key]) {
    delete db.vault[key];
    logAudit(db, authAdmin.email, 'VAULT_CLEAR', key, `Cleared encrypted secret ${key}`);
    await saveState(c.env, db);
  }
  return json({ vaultStatus: getVaultStatus(db, c.env) });
});

router.post('/api/admin/r2/test', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;
  const bucketName = (db.settings.r2BucketName || c.env.R2_BUCKET_NAME || 'vjemma-movies').trim();
  const result = await testR2Binding(c.env.MOVIES_BUCKET, bucketName);
  logAudit(db, authAdmin.email, 'R2_TEST', bucketName, `${result.ok ? 'OK' : 'FAIL'}: ${result.message}`);
  await saveState(c.env, db);
  return json(result, result.ok ? 200 : 400);
});

// ---------- ADMIN CUSTOMERS, CATEGORIES, MODERATION, SETTINGS ----------

router.patch('/api/admin/users/:id/status', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;
  const body = await readJson(c.request);
  const schema = z.object({ status: z.enum(['active', 'suspended']) });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Invalid status.' }, 400);
  const user = db.users.find((u) => u.id === c.params.id);
  if (!user) return json({ error: 'Customer not found.' }, 404);
  user.status = parsed.data.status;
  logAudit(db, authAdmin.email, 'CUSTOMER_STATUS', user.id, `Set ${user.email} to ${user.status}`);
  await saveState(c.env, db);
  return json({ user: sanitizeUser(db, user) });
});

router.post('/api/admin/users/:id/extend', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;
  const body = await readJson(c.request);
  const schema = z.object({ days: z.number().int().min(1).max(365), reason: z.string().min(3).max(200) });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Enter days and reason.' }, 400);
  const user = db.users.find((u) => u.id === c.params.id);
  if (!user) return json({ error: 'Customer not found.' }, 404);
  const { subscription: active } = getActiveSubscription(db, user.id);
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
  logAudit(db, authAdmin.email, 'SUB_EXTEND', user.id, `Extended ${user.email} by ${parsed.data.days}d: ${parsed.data.reason}`);
  await saveState(c.env, db);
  return json({ user: sanitizeUser(db, user) });
});

router.post('/api/admin/categories', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;
  const body = await readJson(c.request);
  const schema = z.object({ name: z.string().min(2).max(50) });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Category name required.' }, 400);
  const slug = parsed.data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  const cat = {
    id: makeId('cat'),
    name: parsed.data.name.trim(),
    slug,
    sortOrder: db.categories.length + 1,
    isVisible: true,
  };
  db.categories.push(cat);
  await saveState(c.env, db);
  return json({ category: cat }, 201);
});

router.delete('/api/admin/categories/:id', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;
  db.categories = db.categories.filter((cat) => cat.id !== c.params.id);
  await saveState(c.env, db);
  return json({ ok: true });
});

router.patch('/api/admin/requests/:id', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;
  const body = await readJson(c.request);
  const schema = z.object({
    status: z.enum(['pending', 'under_review', 'approved', 'rejected', 'completed']),
    adminNote: z.string().max(300).optional(),
  });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Invalid status update.' }, 400);
  const item = db.movieRequests.find((r) => r.id === c.params.id);
  if (!item) return json({ error: 'Request not found.' }, 404);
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
  logAudit(db, authAdmin.email, 'REQUEST_UPDATE', item.id, `${item.title} -> ${item.status}`);
  await saveState(c.env, db);
  return json({ request: item });
});

router.patch('/api/admin/comments/:id', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;
  const body = await readJson(c.request);
  const schema = z.object({ status: z.enum(['visible', 'hidden', 'flagged']) });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Invalid comment status.' }, 400);
  const cmt = db.comments.find((cm) => cm.id === c.params.id);
  if (!cmt) return json({ error: 'Comment not found.' }, 404);
  cmt.status = parsed.data.status;
  await saveState(c.env, db);
  return json({ comment: cmt });
});

router.patch('/api/admin/settings', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;
  const body = (await readJson<Partial<typeof db.settings>>(c.request)) || {};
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
  logAudit(db, authAdmin.email, 'SETTINGS_UPDATE', 'website_settings', 'Updated platform & social settings.');
  await saveState(c.env, db);
  return json({ settings: db.settings });
});

// ---------- ADMIN LEGAL & SERVICES ----------

router.patch('/api/admin/policies/:id', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;
  const body = await readJson(c.request);
  const schema = z.object({
    title: z.string().min(2).max(160).optional(),
    summary: z.string().min(5).max(400).optional(),
    content: z.string().min(10).max(30000).optional(),
    effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    isPublished: z.boolean().optional(),
  });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Please enter valid policy details and YYYY-MM-DD effective date.' }, 400);
  const policy = db.policies.find((p) => p.id === c.params.id);
  if (!policy) return json({ error: 'Policy not found.' }, 404);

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

  logAudit(db, authAdmin.email, 'POLICY_UPDATE', policy.slug, `Updated "${policy.title}" (v${policy.version}, published=${policy.isPublished})`);
  await saveState(c.env, db);
  return json({ policy });
});

router.post('/api/admin/policies/:id/restore', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;
  const body = await readJson(c.request);
  const schema = z.object({ version: z.number().int().min(1) });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Invalid version number.' }, 400);
  const policy = db.policies.find((p) => p.id === c.params.id);
  if (!policy) return json({ error: 'Policy not found.' }, 404);
  const snapshot = (policy.history || []).find((h) => h.version === parsed.data.version);
  if (!snapshot) return json({ error: 'Selected version snapshot was not found.' }, 404);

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

  logAudit(db, authAdmin.email, 'POLICY_RESTORE', policy.slug, `Restored v${snapshot.version} into new v${policy.version}`);
  await saveState(c.env, db);
  return json({ policy });
});

router.patch('/api/admin/services/:id', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;
  const body = await readJson(c.request);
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
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Invalid business service fields.' }, 400);
  const service = db.services.find((s) => s.id === c.params.id);
  if (!service) return json({ error: 'Service not found.' }, 404);
  Object.assign(service, parsed.data);
  logAudit(db, authAdmin.email, 'SERVICE_UPDATE', service.slug, `Updated service "${service.title}"`);
  await saveState(c.env, db);
  return json({ service });
});

// ---------- ADMIN BANNERS & PAID ADVERTISEMENTS ----------

router.patch('/api/admin/banner-settings', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;
  const body = await readJson(c.request);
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
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Invalid banner carousel settings.' }, 400);
  db.bannerSettings = { ...db.bannerSettings, ...parsed.data };
  logAudit(
    db,
    authAdmin.email,
    'BANNER_SETTINGS_UPDATE',
    'banner_settings',
    `Updated carousel settings (height=${db.bannerSettings.heightPreset}, auto=${db.bannerSettings.autoSlide}, weeklyPrice=${db.bannerSettings.weeklyAdPriceUgx})`
  );
  await saveState(c.env, db);
  return json({ bannerSettings: db.bannerSettings });
});

router.post('/api/admin/banners', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;
  const body = await readJson(c.request, 4 * 1024 * 1024);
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
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Please provide a banner title and image.' }, 400);
  if (!isSafeImageSource(parsed.data.desktopImageUrl)) {
    return json({ error: 'Desktop image must be a valid URL or PNG/JPG/WebP image under 2.5 MB.' }, 400);
  }
  if (parsed.data.mobileImageUrl && !isSafeImageSource(parsed.data.mobileImageUrl)) {
    return json({ error: 'Mobile image must be a valid URL or PNG/JPG/WebP image under 2.5 MB.' }, 400);
  }
  if (!isSafeDestinationUrl(parsed.data.destinationUrl)) {
    return json({ error: 'Destination link must start with https://, http://, /, or #.' }, 400);
  }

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
  logAudit(db, authAdmin.email, 'BANNER_CREATE', banner.id, `Created banner "${banner.title}" (${banner.type})`);
  await saveState(c.env, db);
  return json({ banner }, 201);
});

router.patch('/api/admin/banners/:id', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;
  const body = await readJson(c.request, 4 * 1024 * 1024);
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
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Invalid banner update fields.' }, 400);
  const banner = (db.banners || []).find((b) => b.id === c.params.id);
  if (!banner) return json({ error: 'Banner not found.' }, 404);

  if (parsed.data.desktopImageUrl !== undefined && !isSafeImageSource(parsed.data.desktopImageUrl)) {
    return json({ error: 'Invalid desktop image source.' }, 400);
  }
  if (parsed.data.mobileImageUrl && !isSafeImageSource(parsed.data.mobileImageUrl)) {
    return json({ error: 'Invalid mobile image source.' }, 400);
  }
  if (parsed.data.destinationUrl !== undefined && !isSafeDestinationUrl(parsed.data.destinationUrl)) {
    return json({ error: 'Destination link must start with https://, http://, /, or #.' }, 400);
  }

  Object.assign(banner, {
    ...parsed.data,
    ...(parsed.data.startsAt !== undefined ? { startsAt: parsed.data.startsAt.trim() || undefined } : {}),
    ...(parsed.data.endsAt !== undefined ? { endsAt: parsed.data.endsAt.trim() || undefined } : {}),
    ...(parsed.data.mobileImageUrl !== undefined ? { mobileImageUrl: parsed.data.mobileImageUrl.trim() || undefined } : {}),
    updatedAt: new Date().toISOString(),
  });
  logAudit(db, authAdmin.email, 'BANNER_UPDATE', banner.id, `Updated banner "${banner.title}" (active=${banner.isActive})`);
  await saveState(c.env, db);
  return json({ banner });
});

router.delete('/api/admin/banners/:id', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;
  const banner = (db.banners || []).find((b) => b.id === c.params.id);
  if (!banner) return json({ error: 'Banner not found.' }, 404);
  db.banners = db.banners.filter((b) => b.id !== c.params.id);
  logAudit(db, authAdmin.email, 'BANNER_DELETE', banner.id, `Deleted banner "${banner.title}" (R2 media untouched).`);
  await saveState(c.env, db);
  return json({ ok: true });
});

router.patch('/api/admin/ad-bookings/:id', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;
  const body = await readJson(c.request, 4 * 1024 * 1024);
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
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Invalid advertising booking update.' }, 400);
  const booking = (db.adBookings || []).find((b) => b.id === c.params.id);
  if (!booking) return json({ error: 'Advertising booking not found.' }, 404);

  if (parsed.data.imageUrl !== undefined) {
    if (parsed.data.imageUrl && !isSafeImageSource(parsed.data.imageUrl)) {
      return json({ error: 'Invalid image URL or data.' }, 400);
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

  if (booking.status === 'approved' && booking.paymentStatus !== 'confirmed') {
    return json(
      { error: 'Confirm payment receipt first before approving and activating a paid customer advertisement.' },
      400
    );
  }

  booking.updatedAt = new Date().toISOString();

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
    db,
    authAdmin.email,
    'AD_BOOKING_UPDATE',
    booking.id,
    `${booking.businessName}: status=${booking.status}, payment=${booking.paymentStatus}, ref=${booking.paymentRef || 'none'}`
  );
  await saveState(c.env, db);
  return json({ booking });
});

// ---------- ADMIN 5 MiB RESUMABLE R2 MULTIPART UPLOADS ----------

router.post('/api/admin/uploads/init', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;
  const body = await readJson(c.request);
  const schema = z.object({
    filename: z.string().min(1).max(200),
    fileSizeBytes: z.number().int().min(1),
    fingerprint: z.string().min(4).max(200),
  });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Invalid upload init request.' }, 400);

  const existing = db.uploads.find(
    (u) => u.fingerprint === parsed.data.fingerprint && u.status !== 'completed' && u.status !== 'aborted'
  );
  if (existing) {
    existing.status = 'uploading';
    await saveState(c.env, db);
    const isDirectR2 = Boolean(c.env.MOVIES_BUCKET && existing.r2UploadId && !existing.r2UploadId.startsWith('mp_'));
    return json({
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
      uploadMode: isDirectR2 ? 'r2_multipart' : 'metadata',
      resumed: true,
    });
  }

  const totalParts = Math.max(1, Math.ceil(parsed.data.fileSizeBytes / CHUNK_SIZE_5_MIB));
  const safeName = sanitizeUploadFilename(parsed.data.filename);
  const prefix = (db.settings.r2UploadPrefix || c.env.R2_NEW_UPLOAD_PREFIX || 'vjemma/uploads').replace(/^\/+|\/+$/g, '');
  const r2Key = `${prefix}/${Date.now()}-${safeName}`;

  let r2UploadId = `mp_${randomHex(12)}`;
  let uploadMode: 'r2_multipart' | 'metadata' = 'metadata';

  if (c.env.MOVIES_BUCKET) {
    try {
      r2UploadId = await startDirectR2Multipart(c.env.MOVIES_BUCKET, r2Key, safeName);
      uploadMode = 'r2_multipart';
    } catch (err) {
      return json(
        { error: err instanceof Error ? err.message : 'Failed to initialize Cloudflare R2 multipart upload.' },
        500
      );
    }
  }

  const nowIso = new Date().toISOString();
  const job = {
    id: makeId('upl'),
    filename: parsed.data.filename,
    fileSizeBytes: parsed.data.fileSizeBytes,
    chunkSizeBytes: CHUNK_SIZE_5_MIB,
    totalParts,
    completedParts: 0,
    failedParts: 0,
    r2Key,
    r2UploadId,
    fingerprint: parsed.data.fingerprint,
    status: 'uploading' as const,
    parts: {},
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  db.uploads.unshift(job);
  logAudit(db, authAdmin.email, 'UPLOAD_INIT', job.id, `Initialized ${totalParts} × 5 MiB parts (${uploadMode}) for ${job.filename}`);
  await saveState(c.env, db);

  return json(
    {
      upload: {
        id: job.id,
        r2Key: job.r2Key,
        r2UploadId: job.r2UploadId,
        chunkSizeBytes: job.chunkSizeBytes,
        totalParts: job.totalParts,
        completedPartNumbers: [],
      },
      uploadMode,
      resumed: false,
    },
    201
  );
});

// Direct binary 5 MiB chunk streaming into Cloudflare R2 (never buffers whole movie in RAM)
router.put('/api/admin/uploads/:id/part-data/:partNumber', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;
  if (!c.env.MOVIES_BUCKET) {
    return json({ error: 'R2 storage binding (MOVIES_BUCKET) is not configured.' }, 503);
  }
  const partNumber = Number(c.params.partNumber);
  if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > 10_000) {
    return json({ error: 'Invalid part number.' }, 400);
  }
  const job = db.uploads.find((u) => u.id === c.params.id);
  if (!job) return json({ error: 'Upload job not found.' }, 404);
  if (job.status === 'aborted' || job.status === 'completed') {
    return json({ error: `Upload job is already ${job.status}.` }, 409);
  }

  const contentLength = Number(c.request.headers.get('content-length') || 0);
  if (contentLength > 20 * 1024 * 1024) {
    return json({ error: 'Chunk too large. Send 5 MiB chunks.' }, 413);
  }

  try {
    const chunkBytes = await c.request.arrayBuffer();
    if (chunkBytes.byteLength === 0) return json({ error: 'Empty chunk payload.' }, 400);
    const uploaded = await uploadDirectR2Part(c.env.MOVIES_BUCKET, job, partNumber, chunkBytes);
    job.parts[partNumber] = {
      etag: uploaded.etag,
      sizeBytes: chunkBytes.byteLength,
      status: 'completed',
      updatedAt: new Date().toISOString(),
    };
    job.completedParts = Object.values(job.parts).filter((p) => p.status === 'completed').length;
    job.updatedAt = new Date().toISOString();
    await saveState(c.env, db);
    return json({
      ok: true,
      partNumber: uploaded.partNumber,
      etag: uploaded.etag,
      completedParts: job.completedParts,
      totalParts: job.totalParts,
    });
  } catch (err) {
    job.parts[partNumber] = {
      etag: '',
      sizeBytes: 0,
      status: 'failed',
      updatedAt: new Date().toISOString(),
    };
    job.failedParts = Object.values(job.parts).filter((p) => p.status === 'failed').length;
    job.updatedAt = new Date().toISOString();
    await saveState(c.env, db);
    return json({ error: err instanceof Error ? err.message : 'Failed to upload chunk to R2.' }, 500);
  }
});

router.post('/api/admin/uploads/:id/part', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;
  const body = await readJson(c.request);
  const schema = z.object({
    partNumber: z.number().int().min(1),
    sizeBytes: z.number().int().min(1),
    etag: z.string().min(4).max(128),
  });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Invalid part record.' }, 400);
  const job = db.uploads.find((u) => u.id === c.params.id);
  if (!job) return json({ error: 'Upload job not found.' }, 404);
  job.parts[parsed.data.partNumber] = {
    etag: parsed.data.etag,
    sizeBytes: parsed.data.sizeBytes,
    status: 'completed',
    updatedAt: new Date().toISOString(),
  };
  job.completedParts = Object.values(job.parts).filter((p) => p.status === 'completed').length;
  job.updatedAt = new Date().toISOString();
  await saveState(c.env, db);
  return json({ ok: true, completedParts: job.completedParts, totalParts: job.totalParts });
});

router.post('/api/admin/uploads/:id/complete', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;
  const job = db.uploads.find((u) => u.id === c.params.id);
  if (!job) return json({ error: 'Upload job not found.' }, 404);

  if (c.env.MOVIES_BUCKET && job.r2UploadId && !job.r2UploadId.startsWith('mp_')) {
    try {
      await completeDirectR2Multipart(c.env.MOVIES_BUCKET, job);
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Could not complete R2 multipart upload.' }, 500);
    }
  }

  job.status = 'completed';
  job.updatedAt = new Date().toISOString();
  logAudit(db, authAdmin.email, 'UPLOAD_COMPLETE', job.id, `Completed multipart upload: ${job.r2Key}`);
  await saveState(c.env, db);
  return json({ ok: true, r2Key: job.r2Key });
});

router.post('/api/admin/uploads/:id/abort', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;
  const job = db.uploads.find((u) => u.id === c.params.id);
  if (!job) return json({ error: 'Upload job not found.' }, 404);

  if (c.env.MOVIES_BUCKET && job.r2UploadId && !job.r2UploadId.startsWith('mp_')) {
    await abortDirectR2Multipart(c.env.MOVIES_BUCKET, job);
  }
  job.status = 'aborted';
  job.updatedAt = new Date().toISOString();
  logAudit(db, authAdmin.email, 'UPLOAD_ABORT', job.id, `Aborted upload job ${job.r2Key}`);
  await saveState(c.env, db);
  return json({ ok: true });
});

// ---------- ADMIN BACKUP EXPORT ----------

router.get('/api/admin/backup', async (c) => {
  const dbOrRes = await getDbOrFail(c);
  if (dbOrRes instanceof Response) return dbOrRes;
  const db = dbOrRes;
  const authAdmin = await requireAdmin(c, db);
  if (authAdmin instanceof Response) return authAdmin;
  return json(
    {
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
    },
    200,
    {
      'Content-Disposition': `attachment; filename="vjemma-backup-${Date.now()}.json"`,
    }
  );
});

// ---------- OPEN GRAPH HTML INJECTION ----------

function escapeHtmlAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function applyOpenGraphMeta(html: string, title: string, desc: string, img: string, url: string): string {
  return html
    .replace(/<title>.*?<\/title>/i, `<title>${escapeHtmlAttr(title)}</title>`)
    .replace(/<meta property="og:title" content=".*?"\s*\/>/i, `<meta property="og:title" content="${escapeHtmlAttr(title)}" />`)
    .replace(
      /<meta property="og:description" content=".*?"\s*\/>/i,
      `<meta property="og:description" content="${escapeHtmlAttr(desc)}" />`
    )
    .replace(/<meta property="og:image" content=".*?"\s*\/>/i, `<meta property="og:image" content="${escapeHtmlAttr(img)}" />`)
    .replace(/<meta property="og:url" content=".*?"\s*\/>/i, `<meta property="og:url" content="${escapeHtmlAttr(url)}" />`);
}

async function serveSpaWithOpenGraph(request: Request, env: WorkerEnv, url: URL): Promise<Response> {
  const indexRes = await env.ASSETS.fetch(new Request(new URL('/index.html', url.origin), { method: 'GET' }));
  if (!indexRes.ok) return withSecurityHeaders(indexRes);
  const contentType = indexRes.headers.get('content-type') || '';
  if (!contentType.includes('text/html')) return withSecurityHeaders(indexRes);

  let html = await indexRes.text();
  const baseUrl = (env.APP_URL || 'https://vjemma.site').replace(/\/$/, '');
  const reqPath = url.pathname;

  if (env.DB) {
    try {
      const movieMatch = reqPath.match(/^\/movie\/([^/?#]+)/);
      if (movieMatch) {
        const slug = decodeURIComponent(movieMatch[1]);
        const db = await loadState(env);
        const movie = db.movies.find((m) => m.slug === slug);
        if (movie) {
          html = applyOpenGraphMeta(
            html,
            `${movie.title} (${movie.releaseYear}) — VJ Emma True Light Production`,
            movie.description.slice(0, 180),
            movie.posterUrl || movie.bannerUrl || '/assets/aistudio/VJ_EMMA_c90328c3.png',
            `${baseUrl}/movie/${movie.slug}`
          );
        }
      } else {
        const legalMatch = reqPath.match(/^\/legal\/([^/?#]+)/);
        if (legalMatch) {
          const slug = decodeURIComponent(legalMatch[1]);
          const db = await loadState(env);
          const policy = db.policies.find((p) => p.slug === slug && p.isPublished);
          if (policy) {
            html = applyOpenGraphMeta(
              html,
              `${policy.title} — VJ Emma True Light Production`,
              policy.summary.slice(0, 180),
              '/assets/aistudio/VJ_EMMA_c90328c3.png',
              `${baseUrl}/legal/${policy.slug}`
            );
          }
        }
      }
    } catch {
      // Serve standard SPA HTML if DB is temporarily unavailable
    }
  }

  if (reqPath === '/advertise' || reqPath.startsWith('/advertise/')) {
    html = applyOpenGraphMeta(
      html,
      'Advertise With Us — UGX 15,000 / Week Banner | VJ Emma True Light Production',
      'Promote your business, event, music release, or campaign on the VJ Emma True Light Production homepage banner at UGX 15,000 per week.',
      '/assets/aistudio/VJ_EMMA_c90328c3.png',
      `${baseUrl}/advertise`
    );
  } else if (reqPath === '/services' || reqPath.startsWith('/services/')) {
    html = applyOpenGraphMeta(
      html,
      'Audio, Video, Computer Training & Secretarial Services — VJ Emma True Light',
      'Professional audio production, video production, computer training, and secretarial services from VJ Emma True Light Production in Uganda.',
      '/assets/aistudio/VJ_EMMA_c90328c3.png',
      `${baseUrl}/services`
    );
  }

  return withSecurityHeaders(
    new Response(html, {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    })
  );
}

// ---------- WORKER EXPORT (FETCH + SCHEDULED CRON) ----------

export default {
  async fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    // 1. Match API & SEO routes
    const matched = await router.match(request, env, ctx);
    if (matched) return matched;

    // 2. Unmatched /api/* returns JSON 404 (never SPA HTML)
    if (url.pathname.startsWith('/api/')) {
      return json({ error: 'API route not found.' }, 404);
    }

    // 3. OpenGraph-injected SPA HTML routes
    if (
      url.pathname.startsWith('/movie/') ||
      url.pathname.startsWith('/legal/') ||
      url.pathname === '/services' ||
      url.pathname.startsWith('/services/') ||
      url.pathname === '/advertise' ||
      url.pathname.startsWith('/advertise/')
    ) {
      return serveSpaWithOpenGraph(request, env, url);
    }

    // 4. Static assets & SPA fallback
    return withSecurityHeaders(await env.ASSETS.fetch(request));
  },

  async scheduled(controller: ScheduledController, env: WorkerEnv, ctx: ExecutionContext): Promise<void> {
    if (!env.DB) return;
    ctx.waitUntil(
      (async () => {
        const db = await loadState(env);
        const nowMs = Date.now();
        let dirty = false;

        // Every 15 minutes (and daily): expire overdue subscriptions & clean expired sessions/reset tokens
        for (const sub of db.subscriptions) {
          if (sub.status === 'active' && new Date(sub.expiresAt).getTime() <= nowMs) {
            sub.status = 'expired';
            dirty = true;
          }
        }
        const beforeSessions = db.sessions.length;
        db.sessions = db.sessions.filter((s) => new Date(s.expiresAt).getTime() > nowMs);
        if (db.sessions.length !== beforeSessions) dirty = true;

        if (db.passwordResets) {
          for (const [hash, entry] of Object.entries(db.passwordResets)) {
            if (entry.usedAt || new Date(entry.expiresAt).getTime() <= nowMs) {
              delete db.passwordResets[hash];
              dirty = true;
            }
          }
        }

        // Daily at 03:00 UTC (or when triggered): abort abandoned R2 multipart uploads (>48h)
        if (!controller.cron || controller.cron === '0 3 * * *') {
          const cleaned = await cleanupAbandonedUploads(env, db);
          if (cleaned > 0) {
            logAudit(db, 'cron_cleanup', 'UPLOAD_CLEANUP', 'r2_multipart', `Aborted ${cleaned} abandoned multipart upload(s).`);
            dirty = true;
          }
        }

        if (dirty) {
          await saveState(env, db);
        }
      })()
    );
  },
} satisfies ExportedHandler<WorkerEnv>;
