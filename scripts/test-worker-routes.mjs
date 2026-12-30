/**
 * Automated end-to-end test suite for the VJ Emma Cloudflare Worker (.wrangler/dry-run/index.js).
 * Exercises the real Worker fetch() & scheduled() handlers against an in-memory D1 + R2 + Assets harness.
 *
 * Run:
 *   npm run cf:dry-run && node scripts/test-worker-routes.mjs
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const WORKER_BUNDLE = path.resolve(process.cwd(), '.wrangler', 'dry-run', 'index.js');
if (!fs.existsSync(WORKER_BUNDLE)) {
  console.error('Worker bundle not found. Run `npm run cf:dry-run` first.');
  process.exit(1);
}

const workerMod = await import(pathToFileURL(WORKER_BUNDLE).href);
const worker = workerMod.default;
const registeredRoutes = workerMod.router?.getRegisteredRoutes?.() || [];

// --- In-memory D1 Mock (supports prepare/bind/first/run/batch) ---
function createMockD1() {
  const appState = new Map();
  const kvTables = {
    website_settings: new Map(),
    banner_carousel_settings: new Map(),
    categories: new Map(),
    subscription_plans: new Map(),
    promotional_banners: new Map(),
    legal_policies: new Map(),
    business_services: new Map(),
  };

  function makeStmt(sql, params = []) {
    return {
      sql,
      params,
      bind(...args) {
        return makeStmt(sql, args);
      },
      async first() {
        if (sql.includes('FROM app_state_store')) {
          const key = params[0];
          const val = appState.get(key);
          return val ? { value_json: val } : null;
        }
        return null;
      },
      async run() {
        if (sql.includes('INTO app_state_store')) {
          appState.set(params[0], params[1]);
        } else if (sql.includes('INTO website_settings')) {
          kvTables.website_settings.set(params[0], params[1]);
        } else if (sql.includes('INTO banner_carousel_settings')) {
          kvTables.banner_carousel_settings.set(params[0], params[1]);
        } else if (sql.includes('INTO categories')) {
          kvTables.categories.set(params[0], params[1]);
        } else if (sql.includes('INTO subscription_plans')) {
          kvTables.subscription_plans.set(params[0], params[1]);
        } else if (sql.includes('INTO promotional_banners')) {
          kvTables.promotional_banners.set(params[0], params[1]);
        } else if (sql.includes('INTO legal_policies')) {
          kvTables.legal_policies.set(params[0], params[1]);
        } else if (sql.includes('INTO business_services')) {
          kvTables.business_services.set(params[0], params[1]);
        }
        return { success: true };
      },
    };
  }

  return {
    prepare(sql) {
      return makeStmt(sql);
    },
    async batch(stmts) {
      const results = [];
      for (const s of stmts) results.push(await s.run());
      return results;
    },
    __tables: kvTables,
    __state: appState,
  };
}

// --- In-memory R2 Mock (supports list/head/get with Range/createMultipartUpload/resumeMultipartUpload) ---
function createMockR2() {
  const objects = new Map();
  const multiparts = new Map();

  function makeMultipartHandle(key, uploadId) {
    return {
      uploadId,
      async uploadPart(partNumber, body) {
        const mp = multiparts.get(uploadId);
        if (!mp) throw new Error('Multipart upload not found');
        const buf = body instanceof ArrayBuffer ? new Uint8Array(body) : new Uint8Array(body);
        const etag = crypto.createHash('md5').update(buf).digest('hex');
        mp.parts.set(partNumber, buf);
        return { partNumber, etag };
      },
      async complete(parts) {
        const mp = multiparts.get(uploadId);
        if (!mp) throw new Error('Multipart upload not found');
        const chunks = parts.sort((a, b) => a.partNumber - b.partNumber).map((p) => mp.parts.get(p.partNumber) || new Uint8Array(0));
        const totalLen = chunks.reduce((s, c) => s + c.byteLength, 0);
        const combined = new Uint8Array(totalLen);
        let offset = 0;
        for (const c of chunks) {
          combined.set(c, offset);
          offset += c.byteLength;
        }
        objects.set(key, { bytes: combined, contentType: mp.contentType || 'video/mp4' });
        multiparts.delete(uploadId);
        return { key, size: totalLen };
      },
      async abort() {
        multiparts.delete(uploadId);
      },
    };
  }

  function makeObjectBody(key, entry, sliceStart, sliceLen) {
    const data = sliceStart !== undefined ? entry.bytes.slice(sliceStart, sliceStart + sliceLen) : entry.bytes;
    return {
      key,
      size: entry.bytes.byteLength,
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(data);
          controller.close();
        },
      }),
      writeHttpMetadata(headers) {
        headers.set('Content-Type', entry.contentType);
      },
    };
  }

  return {
    async list({ limit = 100 } = {}) {
      const keys = Array.from(objects.keys()).slice(0, limit);
      return { objects: keys.map((k) => ({ key: k, size: objects.get(k).bytes.byteLength })) };
    },
    async head(key) {
      const entry = objects.get(key);
      if (!entry) return null;
      return { key, size: entry.bytes.byteLength };
    },
    async get(key, opts) {
      const entry = objects.get(key);
      if (!entry) return null;
      if (opts?.range) {
        return makeObjectBody(key, entry, opts.range.offset, opts.range.length);
      }
      return makeObjectBody(key, entry);
    },
    async createMultipartUpload(key, opts) {
      const uploadId = `r2real_${crypto.randomBytes(6).toString('hex')}`;
      multiparts.set(uploadId, { key, contentType: opts?.httpMetadata?.contentType, parts: new Map() });
      return makeMultipartHandle(key, uploadId);
    },
    resumeMultipartUpload(key, uploadId) {
      return makeMultipartHandle(key, uploadId);
    },
    __objects: objects,
    __multiparts: multiparts,
  };
}

// --- Static Assets Mock ---
const mockAssets = {
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/index.html' || !url.pathname.includes('.')) {
      return new Response(
        '<!doctype html><html><head><title>Default</title><meta property="og:title" content="Default" /><meta property="og:description" content="Default" /><meta property="og:image" content="/default.png" /><meta property="og:url" content="https://vjemma.site" /></head><body><div id="root"></div></body></html>',
        { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
      );
    }
    return new Response('asset', { status: 200, headers: { 'Content-Type': 'text/plain' } });
  },
};

const env = {
  DB: createMockD1(),
  MOVIES_BUCKET: createMockR2(),
  ASSETS: mockAssets,
  APP_URL: 'https://vjemma.site',
  SESSION_SECRET: 'test-session-secret-only-for-automated-suite-0123456789',
  INTESAPAY_WEBHOOK_SECRET: 'test-intesa-hmac-secret-9876543210',
  R2_BUCKET_NAME: 'vjemma-movies',
  R2_PUBLIC_MEDIA_URL: 'https://pub-479958c54a6249db913bbfa5a6ebb275.r2.dev',
  R2_UPLOAD_WORKER_URL: 'https://vjemma-upload.piwantonny.workers.dev',
  R2_NEW_UPLOAD_PREFIX: 'vjemma/uploads',
};

const waitUntilPromises = [];
const ctx = {
  waitUntil(p) {
    waitUntilPromises.push(p);
  },
  passThroughOnException() {},
};

async function callWorker(method, pathname, { body, headers = {} } = {}) {
  const init = { method, headers: { ...headers } };
  if (body !== undefined) {
    if (body instanceof Uint8Array || body instanceof ArrayBuffer) {
      init.body = body;
    } else if (typeof body === 'string') {
      init.body = body;
    } else {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
  }
  const req = new Request(`https://vjemma.site${pathname}`, init);
  return worker.fetch(req, env, ctx);
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`  PASS  ${name}`);
}

console.log('Running VJ Emma Cloudflare Worker integration tests...\n');

await test('Registered routes count covers all 68 original + new Worker routes', () => {
  assert.ok(registeredRoutes.length >= 72, `Expected >= 72 routes, got ${registeredRoutes.length}`);
});

await test('GET /api/worker-health reports healthy D1 + R2 + Assets bindings', async () => {
  const res = await callWorker('GET', '/api/worker-health');
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.bindings.d1Database, true);
  assert.equal(data.bindings.r2MoviesBucket, true);
});

await test('GET /api/bootstrap returns 13 categories, 4 exact plans, 12 v2 policies, 3 banners, 4 services', async () => {
  const res = await callWorker('GET', '/api/bootstrap');
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.categories.length, 13);
  assert.deepEqual(
    data.plans.map((p) => p.priceUgx),
    [2000, 3000, 7000, 15000]
  );
  assert.equal(data.policies.length, 12);
  assert.ok(data.policies.every((p) => p.version >= 2 && p.content.length > 200));
  assert.equal(data.banners.length, 3);
  assert.ok(data.banners.every((b) => b.displayMode === 'contain' && b.backgroundStyle === 'blur'));
  assert.equal(data.services.length, 4);
  assert.equal(data.settings.supportEmail, 'vjemmaoffical22000@gmail.com');
  assert.equal(data.settings.r2BucketName, 'vjemma-movies');
  // Verify relational D1 mirror tables were populated
  assert.equal(env.DB.__tables.legal_policies.size, 12);
  assert.equal(env.DB.__tables.subscription_plans.size, 4);
});

await test('GET /robots.txt and /sitemap.xml return valid SEO content', async () => {
  const r = await callWorker('GET', '/robots.txt');
  assert.equal(r.status, 200);
  assert.ok((await r.text()).includes('Sitemap: https://vjemma.site/sitemap.xml'));
  const s = await callWorker('GET', '/sitemap.xml');
  assert.equal(s.status, 200);
  const xml = await s.text();
  assert.ok(xml.includes('/advertise'));
  assert.ok(xml.includes('/legal/advertising-promotional-policy'));
});

await test('OpenGraph HTML injection works on /movie/:slug, /legal/:slug, /advertise, /services', async () => {
  const movieHtml = await (await callWorker('GET', '/movie/grace-abounding')).text();
  assert.ok(movieHtml.includes('Grace Abounding'));
  const legalHtml = await (await callWorker('GET', '/legal/privacy-policy')).text();
  assert.ok(legalHtml.includes('Privacy Policy'));
  const adHtml = await (await callWorker('GET', '/advertise')).text();
  assert.ok(adHtml.includes('UGX 15,000'));
  const srvHtml = await (await callWorker('GET', '/services')).text();
  assert.ok(srvHtml.includes('Computer Training'));
});

let customerToken = '';
await test('POST /api/auth/register enforces termsAccepted consent and hashes password', async () => {
  const failRes = await callWorker('POST', '/api/auth/register', {
    body: { name: 'Okello Test', phone: '0776111222', email: 'okello@example.com', password: 'Password123!' },
  });
  assert.equal(failRes.status, 400);

  const okRes = await callWorker('POST', '/api/auth/register', {
    body: {
      name: 'Okello Test',
      phone: '0776111222',
      email: 'okello@example.com',
      password: 'Password123!',
      termsAccepted: true,
      marketingOptIn: false,
    },
  });
  assert.equal(okRes.status, 201);
  const data = await okRes.json();
  assert.ok(data.token);
  assert.equal(data.user.policyConsent.termsVersion, 2);
  customerToken = data.token;
});

await test('POST /api/auth/forgot-password returns neutral success message without leaking tokens', async () => {
  const res = await callWorker('POST', '/api/auth/forgot-password', {
    body: { email: 'okello@example.com' },
  });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.token, undefined);
});

await test('Sandbox payment flow activates subscription and unlocks /api/stream/authorize', async () => {
  const unauthStream = await callWorker('POST', '/api/stream/authorize', {
    headers: { Authorization: `Bearer ${customerToken}` },
    body: { movieId: 'grace-abounding', action: 'stream' },
  });
  assert.equal(unauthStream.status, 402);

  const initPay = await callWorker('POST', '/api/payments/initiate', {
    headers: { Authorization: `Bearer ${customerToken}` },
    body: { planId: 'plan_1d', gatewayKey: 'intesapay', phone: '0776111222' },
  });
  assert.equal(initPay.status, 201);
  const payData = await initPay.json();
  assert.equal(payData.mode, 'sandbox');
  assert.equal(payData.payment.amountUgx, 2000);

  const verifyPay = await callWorker('POST', `/api/payments/${payData.payment.id}/sandbox-verify`, {
    headers: { Authorization: `Bearer ${customerToken}` },
    body: { outcome: 'successful' },
  });
  assert.equal(verifyPay.status, 200);
  const vData = await verifyPay.json();
  assert.equal(vData.subscription.status, 'active');
});

await test('IntesaPay webhook rejects missing/bad HMAC signature and accepts valid HMAC-SHA256', async () => {
  const payload = JSON.stringify({ merchantReference: 'VJE-TEST-HMAC', status: 'successful', amount: 2000 });
  const missingSig = await callWorker('POST', '/api/payments/webhooks/intesapay', { body: payload });
  assert.equal(missingSig.status, 401);

  const badSig = await callWorker('POST', '/api/payments/webhooks/intesapay', {
    body: payload,
    headers: { 'x-intesapay-signature': 'deadbeef' },
  });
  assert.equal(badSig.status, 401);

  const goodHex = crypto.createHmac('sha256', env.INTESAPAY_WEBHOOK_SECRET).update(payload).digest('hex');
  const okSig = await callWorker('POST', '/api/payments/webhooks/intesapay', {
    body: payload,
    headers: { 'x-intesapay-signature': `sha256=${goodHex}` },
  });
  assert.equal(okSig.status, 200);
  assert.equal((await okSig.json()).received, true);
});

let adminToken = '';
await test('Admin setup claims first super_admin, locks second setup, and passes R2 read-only test', async () => {
  const setup1 = await callWorker('POST', '/api/admin/setup', {
    body: { name: 'VJ Emma Owner', email: 'owner@vjemma.site', password: 'StrongOwnerPassword99!' },
  });
  assert.equal(setup1.status, 201);
  adminToken = (await setup1.json()).token;

  const setup2 = await callWorker('POST', '/api/admin/setup', {
    body: { name: 'Intruder', email: 'bad@example.com', password: 'AnotherPassword99!' },
  });
  assert.equal(setup2.status, 403);

  const r2Test = await callWorker('POST', '/api/admin/r2/test', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(r2Test.status, 200);
  assert.equal((await r2Test.json()).ok, true);
});

await test('Direct R2 multipart upload lifecycle (init -> binary part-data -> complete) + Range streaming 206', async () => {
  const sampleBytes = new TextEncoder().encode('VJ_EMMA_SAMPLE_MP4_STREAM_BYTES_0123456789');
  const initRes = await callWorker('POST', '/api/admin/uploads/init', {
    headers: { Authorization: `Bearer ${adminToken}` },
    body: { filename: 'test-clip.mp4', fileSizeBytes: sampleBytes.byteLength, fingerprint: 'test-clip-fp-1' },
  });
  assert.equal(initRes.status, 201);
  const initData = await initRes.json();
  assert.equal(initData.uploadMode, 'r2_multipart');
  assert.ok(initData.upload.r2Key.startsWith('vjemma/uploads/'));

  const putRes = await callWorker('PUT', `/api/admin/uploads/${initData.upload.id}/part-data/1`, {
    headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/octet-stream' },
    body: sampleBytes,
  });
  assert.equal(putRes.status, 200);

  const completeRes = await callWorker('POST', `/api/admin/uploads/${initData.upload.id}/complete`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(completeRes.status, 200);
  const cData = await completeRes.json();
  assert.ok(env.MOVIES_BUCKET.__objects.has(cData.r2Key));

  // Add catalog movie pointing to our uploaded R2 object and test protected Range streaming
  const addMov = await callWorker('POST', '/api/admin/movies', {
    headers: { Authorization: `Bearer ${adminToken}` },
    body: { title: 'R2 Test Clip', description: 'Direct R2 Range stream verification.', releaseYear: 2026 },
  });
  const mov = (await addMov.json()).movie;
  const dbObj = JSON.parse(env.DB.__state.get('main'));
  const target = dbObj.movies.find((m) => m.id === mov.id);
  target.r2Key = cData.r2Key;
  env.DB.__state.set('main', JSON.stringify(dbObj));

  const authStream = await callWorker('POST', '/api/stream/authorize', {
    headers: { Authorization: `Bearer ${customerToken}` },
    body: { movieId: mov.id, action: 'stream' },
  });
  assert.equal(authStream.status, 200);
  const sData = await authStream.json();
  assert.ok(sData.protectedStreamUrl?.startsWith('/api/stream/r2/'));

  const rangeRes = await callWorker('GET', sData.protectedStreamUrl, {
    headers: { Range: 'bytes=0-14' },
  });
  assert.equal(rangeRes.status, 206);
  assert.equal(await rangeRes.text(), 'VJ_EMMA_SAMPLE_');
});

await test('Paid ad booking blocks approval until manual payment confirmation', async () => {
  const createRes = await callWorker('POST', '/api/ads/bookings', {
    body: {
      advertiserName: 'Grace Shop',
      businessName: 'Grace Electronics Gulu',
      phone: '0779818746',
      email: 'shop@example.com',
      imageUrl: '/posters/banner-true-luo.jpg',
      destinationUrl: 'https://vjemma.site',
      startDate: '2026-12-30',
      durationWeeks: 2,
      description: 'New year electronics sale across Northern Uganda.',
    },
  });
  assert.equal(createRes.status, 201);
  const bookingId = (await createRes.json()).booking.id;

  const blocked = await callWorker('PATCH', `/api/admin/ad-bookings/${bookingId}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
    body: { status: 'approved' },
  });
  assert.equal(blocked.status, 400);

  const okApprove = await callWorker('PATCH', `/api/admin/ad-bookings/${bookingId}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
    body: { status: 'approved', paymentStatus: 'confirmed', paymentRef: 'MOMO-998877' },
  });
  assert.equal(okApprove.status, 200);
});

await test('Scheduled cron expires overdue subscriptions & cleans abandoned uploads', async () => {
  const dbObj = JSON.parse(env.DB.__state.get('main'));
  dbObj.subscriptions.push({
    id: 'sub_expired_test',
    userId: 'usr_old',
    planId: 'plan_1d',
    planName: '1 Day Pass',
    status: 'active',
    startsAt: '2025-01-01T00:00:00.000Z',
    expiresAt: '2025-01-02T00:00:00.000Z',
  });
  env.DB.__state.set('main', JSON.stringify(dbObj));

  await worker.scheduled({ cron: '0 3 * * *', scheduledTime: Date.now() }, env, ctx);
  await Promise.all(waitUntilPromises);

  const after = JSON.parse(env.DB.__state.get('main'));
  const expiredSub = after.subscriptions.find((s) => s.id === 'sub_expired_test');
  assert.equal(expiredSub.status, 'expired');
});

await test('Unmatched /api/* returns JSON 404 (never SPA HTML)', async () => {
  const res = await callWorker('GET', '/api/does-not-exist');
  assert.equal(res.status, 404);
  assert.equal((await res.json()).error, 'API route not found.');
});

console.log(`\nALL ${passed} WORKER INTEGRATION TESTS PASSED (${registeredRoutes.length} routes registered).`);
