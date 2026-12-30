/**
 * Web Crypto API utilities for Cloudflare Workers (zero Node.js crypto dependencies).
 * Provides PBKDF2-SHA256 password hashing, AES-256-GCM secret encryption,
 * SHA-256 token hashing, constant-time comparisons, HMAC-SHA256 webhook verification,
 * and RFC 6238 TOTP (Google Authenticator / Authy).
 */

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  if (clean.length % 2 !== 0) return new Uint8Array(0);
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    const val = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    if (Number.isNaN(val)) return new Uint8Array(0);
    out[i] = val;
  }
  return out;
}

function toArrayBuffer(view: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  return copy.buffer;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function randomBytes(length: number): Uint8Array {
  const arr = new Uint8Array(length);
  crypto.getRandomValues(arr);
  return arr;
}

export function randomHex(byteLength = 6): string {
  return bytesToHex(randomBytes(byteLength));
}

export function randomBase64Url(byteLength = 32): string {
  return bytesToBase64Url(randomBytes(byteLength));
}

export function makeId(prefix: string): string {
  return `${prefix}_${randomHex(6)}`;
}

export function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export function timingSafeEqualString(a: string, b: string): boolean {
  return timingSafeEqualBytes(encoder.encode(a), encoder.encode(b));
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', toArrayBuffer(encoder.encode(input)));
  return bytesToHex(new Uint8Array(digest));
}

export async function hashToken(token: string): Promise<string> {
  return sha256Hex(token);
}

/**
 * PBKDF2-SHA256 password hashing (Cloudflare Workers compatible, 100,000 iterations).
 * Stored format: `pbkdf2$<iterations>$<saltHex>$<hashHex>`
 */
export async function hashPassword(password: string, iterations = 100_000): Promise<string> {
  const salt = randomBytes(16);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(encoder.encode(password)),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return `pbkdf2$${iterations}$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(derived))}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (!storedHash) return false;
  if (storedHash.startsWith('pbkdf2$')) {
    const parts = storedHash.split('$');
    if (parts.length !== 4) return false;
    const iterations = Number(parts[1]);
    const salt = hexToBytes(parts[2]);
    const expected = hexToBytes(parts[3]);
    if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > 500_000) return false;
    if (salt.length === 0 || expected.length === 0) return false;
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      toArrayBuffer(encoder.encode(password)),
      'PBKDF2',
      false,
      ['deriveBits']
    );
    const derived = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: toArrayBuffer(salt),
        iterations,
        hash: 'SHA-256',
      },
      keyMaterial,
      expected.length * 8
    );
    return timingSafeEqualBytes(new Uint8Array(derived), expected);
  }
  return false;
}

// Per-isolate fallback key only used when SESSION_SECRET env secret is not set yet.
let ephemeralKeyBytes: Uint8Array | null = null;

async function deriveAesKey(sessionSecret?: string): Promise<CryptoKey> {
  let rawBytes: Uint8Array;
  if (sessionSecret && sessionSecret.trim().length > 0) {
    const digest = await crypto.subtle.digest('SHA-256', toArrayBuffer(encoder.encode(sessionSecret.trim())));
    rawBytes = new Uint8Array(digest);
  } else {
    if (!ephemeralKeyBytes) ephemeralKeyBytes = randomBytes(32);
    rawBytes = ephemeralKeyBytes;
  }
  return crypto.subtle.importKey('raw', toArrayBuffer(rawBytes), { name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
}

export async function encryptSecret(plain: string, sessionSecret?: string): Promise<string> {
  if (!plain) return '';
  const key = await deriveAesKey(sessionSecret);
  const iv = randomBytes(12);
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(encoder.encode(plain))
  );
  return `gcm$${bytesToHex(iv)}$${bytesToHex(new Uint8Array(encrypted))}`;
}

export async function decryptSecret(encoded: string, sessionSecret?: string): Promise<string> {
  if (!encoded) return '';
  try {
    if (!encoded.startsWith('gcm$')) return '';
    const parts = encoded.split('$');
    if (parts.length !== 3) return '';
    const iv = hexToBytes(parts[1]);
    const cipherBytes = hexToBytes(parts[2]);
    if (iv.length !== 12 || cipherBytes.length === 0) return '';
    const key = await deriveAesKey(sessionSecret);
    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(cipherBytes)
    );
    return decoder.decode(decrypted);
  } catch {
    return '';
  }
}

export function maskSecret(plainOrPresent: boolean, hint = ''): string {
  if (!plainOrPresent) return '';
  return hint ? `••••••••${hint}` : '••••••••configured';
}

export async function hmacSha256Hex(secret: string, payloadBytes: Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(encoder.encode(secret)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, toArrayBuffer(payloadBytes));
  return bytesToHex(new Uint8Array(sig));
}

export async function verifyIntesaPayWebhookSignature(
  rawBody: string | Uint8Array,
  signatureHeader: string,
  signingSecret: string
): Promise<boolean> {
  if (!signingSecret || !signatureHeader) return false;
  const headerVal = String(signatureHeader).trim();
  const payload = typeof rawBody === 'string' ? encoder.encode(rawBody) : rawBody;

  let providedSig = headerVal;
  let signedPayload: Uint8Array = payload;

  if (headerVal.includes('v1=')) {
    const parts = headerVal.split(',').map((p) => p.trim());
    const tPart = parts.find((p) => p.startsWith('t='))?.slice(2);
    const v1Part = parts.find((p) => p.startsWith('v1='))?.slice(3);
    if (!v1Part) return false;
    providedSig = v1Part;
    if (tPart) {
      const prefix = encoder.encode(`${tPart}.`);
      const combined = new Uint8Array(prefix.length + payload.length);
      combined.set(prefix, 0);
      combined.set(payload, prefix.length);
      signedPayload = combined;
    }
  } else if (providedSig.toLowerCase().startsWith('sha256=')) {
    providedSig = providedSig.slice(7).trim();
  }

  const expectedHex = await hmacSha256Hex(signingSecret, signedPayload);
  return timingSafeEqualBytes(hexToBytes(expectedHex), hexToBytes(providedSig));
}

// ---------- TOTP (RFC 6238, SHA-1, 6 digits, 30s period) ----------

export function generateBase32Secret(byteLength = 20): string {
  const bytes = randomBytes(byteLength);
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function decodeBase32(input: string): Uint8Array {
  const cleaned = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

export async function computeTotpCode(
  secretBase32: string,
  counterOffset = 0,
  stepSeconds = 30,
  digits = 6
): Promise<string> {
  const keyBytes = decodeBase32(secretBase32);
  const counter = Math.floor(Date.now() / 1000 / stepSeconds) + counterOffset;
  const buf = new Uint8Array(8);
  const view = new DataView(buf.buffer);
  view.setUint32(0, Math.floor(counter / 0x100000000), false);
  view.setUint32(4, counter >>> 0, false);

  const key = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(keyBytes),
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  );
  const hmac = new Uint8Array(await crypto.subtle.sign('HMAC', key, toArrayBuffer(buf)));
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  const otp = binary % Math.pow(10, digits);
  return String(otp).padStart(digits, '0');
}

export async function verifyTotpCode(secretBase32: string, token: string): Promise<boolean> {
  const cleaned = token.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleaned)) return false;
  for (const drift of [-1, 0, 1]) {
    const expected = await computeTotpCode(secretBase32, drift);
    if (timingSafeEqualString(cleaned, expected)) return true;
  }
  return false;
}

export function buildOtpAuthUri(
  accountEmail: string,
  secretBase32: string,
  issuer = 'VJ Emma True Light Admin'
): string {
  const label = encodeURIComponent(`${issuer}:${accountEmail}`);
  return `otpauth://totp/${label}?secret=${secretBase32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

export async function signStreamToken(
  payload: { movieId: string; episodeId?: string; key: string; exp: number; action: 'stream' | 'download'; fileName?: string },
  secret: string
): Promise<string> {
  const body = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  const sig = await hmacSha256Hex(secret, encoder.encode(body));
  return `${body}.${sig}`;
}

export async function verifyStreamToken(
  token: string,
  secret: string
): Promise<{ movieId: string; episodeId?: string; key: string; exp: number; action: 'stream' | 'download'; fileName?: string } | null> {
  try {
    const [body, sig] = token.split('.');
    if (!body || !sig) return null;
    const expected = await hmacSha256Hex(secret, encoder.encode(body));
    if (!timingSafeEqualBytes(hexToBytes(expected), hexToBytes(sig))) return null;
    const b64 = body.replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : '';
    const json = atob(b64 + pad);
    const parsed = JSON.parse(json) as {
      movieId: string;
      episodeId?: string;
      key: string;
      exp: number;
      action: 'stream' | 'download';
      fileName?: string;
    };
    if (!parsed.exp || parsed.exp <= Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}
