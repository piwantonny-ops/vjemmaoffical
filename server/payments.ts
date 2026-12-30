import crypto from 'crypto';
import { decryptSecret, type StoredGateway } from './store';

export interface InitiateDepositInput {
  amountUgx: number;
  phone: string;
  email: string;
  name?: string;
  ref: string;
  narration?: string;
  callbackUrl: string;
}

export interface DepositResult {
  mode: 'live' | 'unconfigured';
  ok: boolean;
  message: string;
  endpointUsed?: string;
  transactionId?: string;
  redirectUrl?: string;
  providerResponse?: Record<string, unknown>;
}

export interface VerifyResult {
  configured: boolean;
  verified: boolean;
  transactionStatus: 'successful' | 'failed' | 'pending' | 'unknown';
  amount?: number;
  currency?: string;
  transactionId?: string;
  raw?: Record<string, unknown>;
  error?: string;
}

export interface TestConnectionResult {
  ok: boolean;
  message: string;
  details?: string;
}

// Cache GoSentePay 24-hour Bearer token in memory strictly on the server
let gspTokenCache: { token: string; expiresAt: number; keyFingerprint: string } | null = null;

export function normalizeUgandaPhone(rawPhone: string): string {
  const digits = String(rawPhone || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('256') && digits.length >= 12) return digits.slice(0, 12);
  if (digits.startsWith('0') && digits.length === 10) return `256${digits.slice(1)}`;
  if (digits.length === 9 && digits.startsWith('7')) return `256${digits}`;
  return digits;
}

export function formatUgandaMsisdnE164(rawPhone: string): string {
  const norm = normalizeUgandaPhone(rawPhone);
  return norm ? `+${norm}` : '';
}

function isAllowedPaymentUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'gosentepay.com' ||
      host.endsWith('.gosentepay.com') ||
      host === 'intesapay.io' ||
      host.endsWith('.intesapay.io') ||
      host === 'intasend.com' ||
      host.endsWith('.intasend.com') ||
      host === 'pesapal.com' ||
      host.endsWith('.pesapal.com')
    );
  } catch {
    return false;
  }
}

function normalizeIntesaPayOrigin(gw: StoredGateway): string {
  const fallback = gw.mode === 'live' ? 'https://api.intesapay.io' : 'https://api-test.intesapay.io';
  const raw = (gw.baseUrl || fallback).trim();
  try {
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (u.protocol === 'https:' && isAllowedPaymentUrl(u.origin)) {
      return u.origin;
    }
  } catch {
    // Fallback below
  }
  return fallback;
}

function normalizeGoSentePayBase(gw: StoredGateway): string {
  const raw = (gw.baseUrl || 'https://api.gosentepay.com/v1').trim().replace(/\/$/, '');
  return raw.endsWith('/v1') ? raw : `${raw}/v1`;
}

/**
 * Verifies incoming IntesaPay webhook HMAC-SHA256 signatures against raw request bytes.
 * Supports plain hex signatures and Stripe-style `t=timestamp,v1=signature` headers.
 */
export function verifyIntesaPayWebhookSignature(
  rawBody: string | Buffer,
  signatureHeader: string,
  signingSecret: string
): boolean {
  if (!signingSecret || !signatureHeader) return false;
  const headerVal = String(signatureHeader).trim();
  const payload = typeof rawBody === 'string' ? Buffer.from(rawBody, 'utf8') : rawBody;

  let providedSig = headerVal;
  let signedPayload: Buffer = payload;

  if (headerVal.includes('v1=')) {
    const parts = headerVal.split(',').map((p) => p.trim());
    const tPart = parts.find((p) => p.startsWith('t='))?.slice(2);
    const v1Part = parts.find((p) => p.startsWith('v1='))?.slice(3);
    if (!v1Part) return false;
    providedSig = v1Part;
    if (tPart) {
      signedPayload = Buffer.concat([Buffer.from(`${tPart}.`, 'utf8'), payload]);
    }
  } else if (providedSig.toLowerCase().startsWith('sha256=')) {
    providedSig = providedSig.slice(7).trim();
  }

  const expectedHex = crypto.createHmac('sha256', signingSecret).update(signedPayload).digest('hex');
  try {
    const a = Buffer.from(expectedHex, 'hex');
    const b = Buffer.from(providedSig, 'hex');
    if (a.length !== b.length || a.length === 0) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

async function getGoSentePayToken(baseUrl: string, apiKey: string): Promise<string> {
  const fingerprint = crypto.createHash('sha256').update(apiKey).digest('hex').slice(0, 12);
  if (gspTokenCache && gspTokenCache.keyFingerprint === fingerprint && gspTokenCache.expiresAt > Date.now() + 60_000) {
    return gspTokenCache.token;
  }
  const url = `${baseUrl}/authorization_token`;
  if (!isAllowedPaymentUrl(url)) throw new Error('Untrusted GoSentePay base URL.');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: apiKey }),
      signal: controller.signal,
    });
    const parsed = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const nested = parsed.data && typeof parsed.data === 'object' ? (parsed.data as Record<string, unknown>) : {};
    const token = String(parsed.token || parsed.access_token || nested.token || nested.access_token || '').trim();
    const statusLower = String(parsed.status || '').toLowerCase();
    if (!res.ok || statusLower === 'error' || statusLower === 'failed' || !token) {
      throw new Error(String(parsed.message || parsed.error || nested.message || `GoSentePay authorization failed (HTTP ${res.status}).`));
    }
    const expiresIn = Number(parsed.expires_in || nested.expires_in || 86400);
    gspTokenCache = {
      token,
      expiresAt: Date.now() + expiresIn * 1000,
      keyFingerprint: fingerprint,
    };
    return token;
  } finally {
    clearTimeout(timer);
  }
}

export async function testGatewayConnection(gw: StoredGateway): Promise<TestConnectionResult> {
  const apiKey = decryptSecret(gw.encryptedApiKey || '');
  const secretKey = decryptSecret(gw.encryptedSecretKey || '');

  if (gw.providerKey === 'gosentepay') {
    if (!apiKey) {
      return { ok: false, message: 'Enter your GoSentePay API Key first (saved encrypted server-side).' };
    }
    const baseUrl = normalizeGoSentePayBase(gw);
    try {
      await getGoSentePayToken(baseUrl, apiKey);
      return {
        ok: true,
        message: secretKey
          ? `Connected to GoSentePay (${gw.mode.toUpperCase()})! Token issued and Secret Key ready.`
          : 'GoSentePay API Key verified, but Secret Key is still missing for live deposits.',
        details: `${baseUrl}/authorization_token`,
      };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : 'GoSentePay connection test failed.' };
    }
  }

  if (gw.providerKey === 'intesapay') {
    if (!apiKey) {
      return { ok: false, message: 'Enter your IntesaPay API Key (intesapay_...) first.' };
    }
    const origin = normalizeIntesaPayOrigin(gw);
    const merchantId = (gw.merchantId || '').trim();
    const candidates: string[] = [];
    if (merchantId) candidates.push(`${origin}/api/v1/merchants/${encodeURIComponent(merchantId)}`);
    candidates.push(`${origin}/api/v1/merchants`);
    candidates.push(`${origin}/api/v1/payments?limit=1`);

    let lastMsg = '';
    let lastStatus = 0;
    for (const url of candidates) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      try {
        const res = await fetch(url, {
          method: 'GET',
          headers: { Accept: 'application/json', 'X-API-Key': apiKey },
          signal: controller.signal,
        });
        lastStatus = res.status;
        const parsed = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        const rawMsg = String(parsed.message || parsed.error || parsed.detail || '').trim();
        lastMsg = rawMsg;
        if (res.status === 401) {
          return {
            ok: false,
            message: 'IntesaPay rejected your API Key (HTTP 401). Confirm you copied the full key for this Test/Live mode.',
            details: rawMsg,
          };
        }
        if (res.status === 403) {
          return {
            ok: false,
            message: rawMsg || 'IntesaPay denied access (HTTP 403). Check KYC status and API key permissions.',
            details: String(parsed.code || 'HTTP 403'),
          };
        }
        if (res.ok) {
          const nested = parsed.data && typeof parsed.data === 'object' ? (parsed.data as Record<string, unknown>) : parsed;
          const mStatus = String(nested.merchantStatus || nested.status || '').toUpperCase();
          return {
            ok: true,
            message: `Connected to IntesaPay (${gw.mode.toUpperCase()})!${mStatus ? ` Status: ${mStatus}.` : ''}`,
            details: `Verified via ${new URL(url).pathname}`,
          };
        }
        if (res.status === 404) continue;
      } catch (err) {
        lastMsg = err instanceof Error ? err.message : 'Network error reaching IntesaPay.';
      } finally {
        clearTimeout(timer);
      }
    }
    return {
      ok: false,
      message: lastMsg || `Could not verify IntesaPay connection (HTTP ${lastStatus || 0}).`,
    };
  }

  return {
    ok: false,
    message: `${gw.displayName} is enabled as a future gateway slot. Configure its live adapter before testing.`,
  };
}

export async function initiateGatewayDeposit(gw: StoredGateway, input: InitiateDepositInput): Promise<DepositResult> {
  const apiKey = decryptSecret(gw.encryptedApiKey || '');
  const secretKey = decryptSecret(gw.encryptedSecretKey || '');
  const amountInt = Math.round(Number(input.amountUgx || 0));

  if (!Number.isFinite(amountInt) || amountInt < 500) {
    return { mode: 'live', ok: false, message: 'Minimum Mobile Money payment amount is UGX 500.' };
  }

  // Official GoSentePay REST API (https://api.gosentepay.com/v1)
  if (gw.providerKey === 'gosentepay') {
    if (!apiKey || !secretKey) {
      return {
        mode: 'unconfigured',
        ok: false,
        message: 'GoSentePay API Key and Secret Key are not configured yet. Save them privately inside /admin → Payments & Plans.',
      };
    }
    const baseUrl = normalizeGoSentePayBase(gw);
    const depositUrl = `${baseUrl}/deposit`;
    const cleanPhone = normalizeUgandaPhone(input.phone);
    if (!isAllowedPaymentUrl(depositUrl)) {
      return { mode: 'live', ok: false, message: 'Invalid GoSentePay endpoint URL.' };
    }
    if (cleanPhone.length < 9) {
      return { mode: 'live', ok: false, message: 'Enter a valid Ugandan phone number (e.g. 0776043203).' };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const token = await getGoSentePayToken(baseUrl, apiKey);
      const res = await fetch(depositUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          secret_key: secretKey,
          currency: 'UGX',
          phone: cleanPhone,
          amount: amountInt,
          email: input.email,
          ref: input.ref,
          callback: input.callbackUrl,
        }),
        signal: controller.signal,
      });
      const parsed = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      const nested = parsed.data && typeof parsed.data === 'object' ? (parsed.data as Record<string, unknown>) : {};
      const statusLower = String(parsed.status || nested.status || '').toLowerCase();
      if (!res.ok || statusLower === 'error' || statusLower === 'failed' || parsed.success === false) {
        return {
          mode: 'live',
          ok: false,
          endpointUsed: depositUrl,
          message: String(parsed.message || parsed.error || nested.message || `GoSentePay declined request (HTTP ${res.status}).`),
          providerResponse: parsed,
        };
      }
      return {
        mode: 'live',
        ok: true,
        endpointUsed: depositUrl,
        transactionId: String(parsed.transaction_id || parsed.id || nested.transaction_id || nested.id || '').trim() || undefined,
        message: String(
          parsed.message ||
            nested.message ||
            `STK prompt sent via GoSentePay to ${input.phone}. Enter your Mobile Money PIN — access activates after server verification.`
        ),
        providerResponse: parsed,
      };
    } catch (err) {
      return {
        mode: 'live',
        ok: false,
        endpointUsed: depositUrl,
        message: err instanceof Error ? err.message : 'Unable to reach GoSentePay API.',
      };
    } finally {
      clearTimeout(timer);
    }
  }

  // Official IntesaPay Uganda API (https://intesapay.io/docs/collect)
  // Verified from existing vjemma-site repository: POST /api/v1/payments/mobile-money/collect
  if (gw.providerKey === 'intesapay') {
    if (!apiKey) {
      return {
        mode: 'unconfigured',
        ok: false,
        message: 'IntesaPay API Key (intesapay_...) is not configured yet. Save it privately inside /admin → Payments & Plans.',
      };
    }
    const origin = normalizeIntesaPayOrigin(gw);
    const customPath = (gw.collectionPath || '').trim();
    const fullUrl = customPath
      ? `${origin}/${customPath.replace(/^\//, '')}`
      : `${origin}/api/v1/payments/mobile-money/collect`;
    const msisdn = formatUgandaMsisdnE164(input.phone);
    if (!isAllowedPaymentUrl(fullUrl)) {
      return { mode: 'live', ok: false, message: 'Invalid IntesaPay HTTPS endpoint URL.' };
    }
    if (msisdn.replace(/\D+/g, '').length < 11) {
      return { mode: 'live', ok: false, message: 'Enter a valid Ugandan mobile money number (e.g. +256776043203).' };
    }

    const merchantId = (gw.merchantId || '').trim();
    const payload: Record<string, unknown> = {
      ...(merchantId ? { externalMerchantId: merchantId } : {}),
      merchantReference: input.ref,
      amount: amountInt,
      currency: 'UGX',
      msisdn,
      narration: String(input.narration || `VJ Emma True Light ${input.ref}`).slice(0, 140),
    };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      const res = await fetch(fullUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-API-Key': apiKey,
          'Idempotency-Key': input.ref,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      const parsed = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      const nested = parsed.data && typeof parsed.data === 'object' ? (parsed.data as Record<string, unknown>) : {};
      const statusLower = String(parsed.status || nested.status || '').toLowerCase();
      if (
        !res.ok ||
        statusLower === 'error' ||
        statusLower === 'failed' ||
        statusLower === 'cancelled' ||
        statusLower === 'rejected' ||
        parsed.success === false
      ) {
        return {
          mode: 'live',
          ok: false,
          endpointUsed: fullUrl,
          message: String(parsed.message || parsed.error || nested.message || `IntesaPay returned HTTP ${res.status}.`),
          providerResponse: parsed,
        };
      }
      return {
        mode: 'live',
        ok: true,
        endpointUsed: fullUrl,
        transactionId:
          String(parsed.reference || parsed.paymentReference || nested.reference || parsed.id || nested.id || '').trim() || undefined,
        redirectUrl:
          String(parsed.redirectUrl || parsed.checkoutUrl || nested.redirectUrl || nested.checkoutUrl || '').trim() || undefined,
        message: String(
          parsed.message ||
            nested.message ||
            `Payment prompt sent via IntesaPay to ${input.phone}. Enter your Mobile Money PIN — access activates after verified confirmation.`
        ),
        providerResponse: parsed,
      };
    } catch (err) {
      return {
        mode: 'live',
        ok: false,
        endpointUsed: fullUrl,
        message: err instanceof Error ? err.message : 'Unable to reach IntesaPay API.',
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    mode: 'unconfigured',
    ok: false,
    message: `${gw.displayName} is enabled as a future gateway slot. Configure its live adapter before accepting real payments.`,
  };
}

export async function verifyGatewayTransaction(gw: StoredGateway, ref: string): Promise<VerifyResult> {
  const apiKey = decryptSecret(gw.encryptedApiKey || '');
  const cleanRef = String(ref || '').trim();
  if (!cleanRef) return { configured: false, verified: false, transactionStatus: 'unknown', error: 'Missing reference.' };

  if (gw.providerKey === 'gosentepay') {
    if (!apiKey) return { configured: false, verified: false, transactionStatus: 'unknown', error: 'GoSentePay API key missing.' };
    const baseUrl = normalizeGoSentePayBase(gw);
    const statusUrl = `${baseUrl}/transaction-status`;
    if (!isAllowedPaymentUrl(statusUrl)) return { configured: true, verified: false, transactionStatus: 'unknown', error: 'Invalid base URL.' };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const token = await getGoSentePayToken(baseUrl, apiKey);
      const res = await fetch(statusUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ref: cleanRef }),
        signal: controller.signal,
      });
      const parsed = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      const nested = parsed.data && typeof parsed.data === 'object' ? (parsed.data as Record<string, unknown>) : {};
      const statusStr = String(nested.status || parsed.transaction_status || parsed.status || '').toLowerCase();
      const completed = ['successful', 'completed', 'success', 'paid'].includes(statusStr);
      const failed = ['failed', 'cancelled', 'canceled', 'error', 'rejected'].includes(statusStr);
      return {
        configured: true,
        verified: res.ok && completed,
        transactionStatus: completed ? 'successful' : failed ? 'failed' : 'pending',
        amount: Number(nested.amount ?? parsed.amount ?? 0),
        currency: String(nested.currency || parsed.currency || 'UGX').toUpperCase(),
        transactionId: String(nested.transaction_id || parsed.transaction_id || nested.id || parsed.id || '').trim(),
        raw: parsed,
      };
    } catch (err) {
      return {
        configured: true,
        verified: false,
        transactionStatus: 'unknown',
        error: err instanceof Error ? err.message : 'Status check failed.',
      };
    } finally {
      clearTimeout(timer);
    }
  }

  if (gw.providerKey === 'intesapay') {
    if (!apiKey) {
      return {
        configured: false,
        verified: false,
        transactionStatus: 'unknown',
        error: 'IntesaPay API key not configured.',
      };
    }
    const origin = normalizeIntesaPayOrigin(gw);
    const customPath = (gw.statusPath || '').trim();
    const url = customPath
      ? `${origin}/${customPath.replace(/^\//, '').replace('{ref}', encodeURIComponent(cleanRef))}`
      : `${origin}/api/v1/payments/${encodeURIComponent(cleanRef)}`;
    if (!isAllowedPaymentUrl(url)) return { configured: true, verified: false, transactionStatus: 'unknown', error: 'Invalid base URL.' };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: { Accept: 'application/json', 'X-API-Key': apiKey },
        signal: controller.signal,
      });
      const parsed = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      const nested = parsed.data && typeof parsed.data === 'object' ? (parsed.data as Record<string, unknown>) : {};
      const statusStr = String(nested.status || parsed.status || nested.paymentStatus || parsed.paymentStatus || '').toLowerCase();
      const completed = ['successful', 'completed', 'success', 'paid'].includes(statusStr);
      const failed = ['failed', 'cancelled', 'canceled', 'error', 'rejected', 'expired'].includes(statusStr);
      return {
        configured: true,
        verified: res.ok && completed,
        transactionStatus: completed ? 'successful' : failed ? 'failed' : 'pending',
        amount: Number(nested.amount ?? parsed.amount ?? 0),
        currency: String(nested.currency || parsed.currency || 'UGX').toUpperCase(),
        transactionId: String(nested.reference || parsed.reference || nested.id || parsed.id || cleanRef).trim(),
        raw: parsed,
      };
    } catch (err) {
      return {
        configured: true,
        verified: false,
        transactionStatus: 'unknown',
        error: err instanceof Error ? err.message : 'IntesaPay status check failed.',
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return { configured: false, verified: false, transactionStatus: 'unknown' };
}
