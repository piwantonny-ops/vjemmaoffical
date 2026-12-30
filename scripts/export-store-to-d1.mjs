/**
 * Safe non-destructive importer: converts local data/vjemma_store.json into
 * parameterized-safe SQLite INSERT OR IGNORE statements for Cloudflare D1.
 *
 * Usage:
 *   node scripts/export-store-to-d1.mjs
 *   npx wrangler d1 execute vjemma-production-db --remote --file=data/d1-import.sql
 *
 * Never deletes data, never overwrites existing D1 rows, and never prints secrets.
 */
import fs from 'fs';
import path from 'path';

const ROOT = process.cwd();
const STORE_PATH = path.join(ROOT, 'data', 'vjemma_store.json');
const OUT_DIR = path.join(ROOT, 'data');
const OUT_PATH = path.join(OUT_DIR, 'd1-import.sql');

function sqlStr(val) {
  if (val === null || val === undefined) return 'NULL';
  return `'${String(val).replace(/'/g, "''")}'`;
}

if (!fs.existsSync(STORE_PATH)) {
  console.log('No data/vjemma_store.json found — skipping import generation.');
  console.log('Cloudflare Worker will safely seed default catalog, 12 v2 legal policies, 4 plans, 3 banners, and 4 services on first D1 request.');
  process.exit(0);
}

const raw = fs.readFileSync(STORE_PATH, 'utf8');
const store = JSON.parse(raw);
const nowIso = new Date().toISOString();

const lines = [
  '-- VJ Emma True Light Production – Non-destructive D1 Import',
  `-- Generated: ${nowIso}`,
  '-- Uses INSERT OR IGNORE so existing production records are never overwritten.',
  '',
  `INSERT OR IGNORE INTO app_state_store (state_key, value_json, updated_at) VALUES (${sqlStr('main')}, ${sqlStr(JSON.stringify(store))}, ${sqlStr(nowIso)});`,
  '',
];

if (store.settings) {
  lines.push(
    `INSERT OR IGNORE INTO website_settings (setting_key, setting_value_json, updated_at) VALUES ('main', ${sqlStr(JSON.stringify(store.settings))}, ${sqlStr(nowIso)});`
  );
}

if (store.bannerSettings) {
  lines.push(
    `INSERT OR IGNORE INTO banner_carousel_settings (id, settings_json, updated_at) VALUES ('default', ${sqlStr(JSON.stringify(store.bannerSettings))}, ${sqlStr(nowIso)});`
  );
}

for (const c of store.categories || []) {
  lines.push(
    `INSERT OR IGNORE INTO categories (id, name, slug, sort_order, is_visible, created_at) VALUES (${sqlStr(c.id)}, ${sqlStr(c.name)}, ${sqlStr(c.slug)}, ${Number(c.sortOrder || 0)}, ${c.isVisible ? 1 : 0}, ${sqlStr(nowIso)});`
  );
}

for (const p of store.plans || []) {
  lines.push(
    `INSERT OR IGNORE INTO subscription_plans (id, name, duration_days, price_ugx, description, allow_downloads, max_quality, is_enabled, sort_order, updated_at) VALUES (${sqlStr(p.id)}, ${sqlStr(p.name)}, ${Number(p.durationDays || 1)}, ${Number(p.priceUgx || 0)}, ${sqlStr(p.description || '')}, ${p.allowDownloads ? 1 : 0}, ${sqlStr(p.maxQuality || '1080p')}, ${p.isEnabled ? 1 : 0}, ${Number(p.durationDays || 0)}, ${sqlStr(nowIso)});`
  );
}

for (const b of store.banners || []) {
  lines.push(
    `INSERT OR IGNORE INTO promotional_banners (id, title, type, desktop_image_url, mobile_image_url, destination_url, display_mode, background_style, position_x, position_y, sort_order, duration_seconds, starts_at, ends_at, is_active, advertiser_name, business_name, ad_request_id, clicks, created_at, updated_at) VALUES (${sqlStr(b.id)}, ${sqlStr(b.title)}, ${sqlStr(b.type || 'movie_promo')}, ${sqlStr(b.desktopImageUrl)}, ${sqlStr(b.mobileImageUrl || null)}, ${sqlStr(b.destinationUrl || '')}, ${sqlStr(b.displayMode || 'contain')}, ${sqlStr(b.backgroundStyle || 'blur')}, ${Math.round(b.positionX ?? 50)}, ${Math.round(b.positionY ?? 50)}, ${Number(b.sortOrder || 0)}, ${Number(b.durationSeconds || 6)}, ${sqlStr(b.startsAt || null)}, ${sqlStr(b.endsAt || null)}, ${b.isActive ? 1 : 0}, ${sqlStr(b.advertiserName || null)}, ${sqlStr(b.businessName || null)}, ${sqlStr(b.adRequestId || null)}, ${Number(b.clicks || 0)}, ${sqlStr(b.createdAt || nowIso)}, ${sqlStr(b.updatedAt || nowIso)});`
  );
}

for (const pol of store.policies || []) {
  lines.push(
    `INSERT OR IGNORE INTO legal_policies (id, slug, title, category, summary, content, effective_date, version, is_published, sort_order, updated_at, updated_by) VALUES (${sqlStr(pol.id)}, ${sqlStr(pol.slug)}, ${sqlStr(pol.title)}, ${sqlStr(pol.category)}, ${sqlStr(pol.summary)}, ${sqlStr(pol.content)}, ${sqlStr(pol.effectiveDate)}, ${Number(pol.version || 1)}, ${pol.isPublished ? 1 : 0}, ${Number(pol.sortOrder || 0)}, ${sqlStr(pol.updatedAt || nowIso)}, ${sqlStr(pol.updatedBy || 'system')});`
  );
}

for (const s of store.services || []) {
  lines.push(
    `INSERT OR IGNORE INTO business_services (id, slug, title, tagline, description, highlights_json, pricing_note, turnaround, contact_cta, is_enabled, sort_order) VALUES (${sqlStr(s.id)}, ${sqlStr(s.slug)}, ${sqlStr(s.title)}, ${sqlStr(s.tagline)}, ${sqlStr(s.description)}, ${sqlStr(JSON.stringify(s.highlights || []))}, ${sqlStr(s.pricingNote || '')}, ${sqlStr(s.turnaround || '')}, ${sqlStr(s.contactCta || '')}, ${s.isEnabled ? 1 : 0}, ${Number(s.sortOrder || 0)});`
  );
}

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT_PATH, `${lines.join('\n')}\n`, 'utf8');

console.log(`Generated ${OUT_PATH} (non-destructive INSERT OR IGNORE).`);
console.log(
  `Counts: movies=${(store.movies || []).length}, categories=${(store.categories || []).length}, plans=${(store.plans || []).length}, policies=${(store.policies || []).length}, banners=${(store.banners || []).length}, services=${(store.services || []).length}, users=${(store.users || []).length}, admins=${(store.admins || []).length}`
);
