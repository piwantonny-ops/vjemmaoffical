import { decryptSecret, type StoredGateway } from './store';

export interface InitiateDepositInput {
  amountUgx: number;
  phone: string;
  email: string;
  ref: string;
  callbackUrl: string;
}

export interface DepositResult {
  mode: 'live' | 'unconfigured';
  ok: boolean;
  message: string;
  endpointUsed?: string;
  providerResponse?: Record<string, unknown>;
}

export interface VerifyResult {
  configured: boolean;
  verified: boolean;
  transactionStatus: 'successful' | 'failed' | 'pending' | 'unknown';
  amount?: number;
  raw?: Record<string, unknown>;
  error?: string;
}

// Cache GoSentePay 24-hour Bearer token in memory strictly on the server
let gspTokenCache: { token: string; expiresAt: number; keyFingerprint: string } | null = null;

function isAllowedPaymentUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host.endsWith('gosentepay.com') || host.endsWith('intesapay.io') || host.endsWith('intasend.com') || host.endsWith('pesapal.com');
  } catch {
    return false;
  }
}

async function getGoSentePayToken(baseUrl: string, apiKey: string): Promise<string> {
  const fingerprint = apiKey.slice(-6);
  if (gspTokenCache && gspTokenCache.keyFingerprint === fingerprint && gspTokenCache.expiresAt > Date.now() + 60_000) {
    return gspTokenCache.token;
  }
  const url = `${baseUrl.replace(/\/$/, '')}/authorization_token`;
  if (!isAllowedPaymentUrl(url)) throw new Error('Untrusted GoSentePay base URL.');
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ api_key: apiKey }),
  });
  const data = (await res.json()) as { status?: string; token?: string; expires_in?: number; message?: string };
  if (!res.ok || !data.token) {
    throw new Error(data.message || `GoSentePay token error (HTTP ${res.status})`);
  }
  gspTokenCache = {
    token: data.token,
    expiresAt: Date.now() + (data.expires_in || 86400) * 1000,
    keyFingerprint: fingerprint,
  };
  return data.token;
}

export async function initiateGatewayDeposit(gw: StoredGateway, input: InitiateDepositInput): Promise<DepositResult> {
  const apiKey = decryptSecret(gw.encryptedApiKey || '');
  const secretKey = decryptSecret(gw.encryptedSecretKey || '');

  // Official GoSentePay REST API (https://api.gosentepay.com/v1)
  if (gw.providerKey === 'gosentepay') {
    if (!apiKey || !secretKey) {
      return {
        mode: 'unconfigured',
        ok: false,
        message: 'GoSentePay credentials are not set yet. Enter your API Key and Secret Key privately inside /admin → Payments & Plans.',
      };
    }
    const baseUrl = (gw.baseUrl || 'https://api.gosentepay.com/v1').replace(/\/$/, '');
    const depositUrl = `${baseUrl}/deposit`;
    if (!isAllowedPaymentUrl(depositUrl)) {
      return { mode: 'live', ok: false, message: 'Invalid GoSentePay endpoint URL.' };
    }
    try {
      const token = await getGoSentePayToken(baseUrl, apiKey);
      const phoneNormalized = input.phone.replace(/[^\d]/g, '').replace(/^0/, '256');
      const res = await fetch(depositUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          secret_key: secretKey,
          currency: 'UGX',
          phone: phoneNormalized,
          amount: String(Math.round(input.amountUgx)),
          email: input.email,
          ref: input.ref,
          callback: input.callbackUrl,
        }),
      });
      const data = (await res.json()) as Record<string, unknown>;
      if (!res.ok) {
        return {
          mode: 'live',
          ok: false,
          endpointUsed: depositUrl,
          message: String(data.message || `GoSentePay declined request (HTTP ${res.status}).`),
          providerResponse: data,
        };
      }
      return {
        mode: 'live',
        ok: true,
        endpointUsed: depositUrl,
        message: `Mobile money prompt sent via GoSentePay to ${input.phone}. Complete PIN entry on your phone — access activates only after server verification.`,
        providerResponse: data,
      };
    } catch (err) {
      return {
        mode: 'live',
        ok: false,
        endpointUsed: depositUrl,
        message: err instanceof Error ? err.message : 'Unable to reach GoSentePay API.',
      };
    }
  }

  // Official IntesaPay Uganda (https://api-test.intesapay.io/api/v1, X-API-Key header)
  // Collection sub-path is admin-configurable so no unverified endpoint path is ever invented.
  if (gw.providerKey === 'intesapay') {
    if (!apiKey) {
      return {
        mode: 'unconfigured',
        ok: false,
        message: 'IntesaPay API Key is not set yet. Enter your X-API-Key and exact collection path from intesapay.io inside /admin → Payments & Plans.',
      };
    }
    const collectionPath = (gw.collectionPath || '').trim();
    if (!collectionPath) {
      return {
        mode: 'unconfigured',
        ok: false,
        message: 'Set your exact IntesaPay collection endpoint path (from your intesapay.io developer console) inside /admin → Payments & Plans before live charging.',
      };
    }
    const baseUrl = (gw.baseUrl || 'https://api-test.intesapay.io/api/v1').replace(/\/$/, '');
    const fullUrl = `${baseUrl}/${collectionPath.replace(/^\//, '')}`;
    if (!isAllowedPaymentUrl(fullUrl)) {
      return { mode: 'live', ok: false, message: 'Invalid IntesaPay HTTPS endpoint URL.' };
    }
    try {
      const phoneNormalized = input.phone.replace(/[^\d]/g, '').replace(/^0/, '256');
      const res = await fetch(fullUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': apiKey,
        },
        body: JSON.stringify({
          amount: Math.round(input.amountUgx),
          currency: 'UGX',
          phone_number: phoneNormalized,
          reference: input.ref,
          callback_url: input.callbackUrl,
        }),
      });
      const data = (await res.json()) as Record<string, unknown>;
      if (!res.ok) {
        return {
          mode: 'live',
          ok: false,
          endpointUsed: fullUrl,
          message: String(data.message || `IntesaPay returned HTTP ${res.status}. Check your API Key and endpoint path.`),
          providerResponse: data,
        };
      }
      return {
        mode: 'live',
        ok: true,
        endpointUsed: fullUrl,
        message: `Collection request sent via IntesaPay to ${input.phone}. Access activates automatically after verified webhook confirmation.`,
        providerResponse: data,
      };
    } catch (err) {
      return {
        mode: 'live',
        ok: false,
        endpointUsed: fullUrl,
        message: err instanceof Error ? err.message : 'Unable to reach IntesaPay API.',
      };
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
  if (gw.providerKey === 'gosentepay') {
    if (!apiKey) return { configured: false, verified: false, transactionStatus: 'unknown', error: 'GoSentePay API key missing.' };
    const baseUrl = (gw.baseUrl || 'https://api.gosentepay.com/v1').replace(/\/$/, '');
    const statusUrl = `${baseUrl}/transaction-status`;
    if (!isAllowedPaymentUrl(statusUrl)) return { configured: true, verified: false, transactionStatus: 'unknown', error: 'Invalid base URL.' };
    try {
      const token = await getGoSentePayToken(baseUrl, apiKey);
      const res = await fetch(statusUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ ref }),
      });
      const data = (await res.json()) as { status?: string; transaction_status?: string; amount?: number };
      const txStatus = String(data.transaction_status || '').toLowerCase();
      return {
        configured: true,
        verified: res.ok && txStatus === 'successful',
        transactionStatus:
          txStatus === 'successful' ? 'successful' : txStatus === 'failed' ? 'failed' : 'pending',
        amount: typeof data.amount === 'number' ? data.amount : Number(data.amount),
        raw: data as Record<string, unknown>,
      };
    } catch (err) {
      return {
        configured: true,
        verified: false,
        transactionStatus: 'unknown',
        error: err instanceof Error ? err.message : 'Status check failed.',
      };
    }
  }

  if (gw.providerKey === 'intesapay') {
    const statusPath = (gw.statusPath || '').trim();
    if (!apiKey || !statusPath) {
      return {
        configured: false,
        verified: false,
        transactionStatus: 'unknown',
        error: 'IntesaPay API key or status verification path not configured.',
      };
    }
    const baseUrl = (gw.baseUrl || 'https://api-test.intesapay.io/api/v1').replace(/\/$/, '');
    const url = `${baseUrl}/${statusPath.replace(/^\//, '').replace('{ref}', encodeURIComponent(ref))}`;
    if (!isAllowedPaymentUrl(url)) return { configured: true, verified: false, transactionStatus: 'unknown', error: 'Invalid base URL.' };
    try {
      const res = await fetch(url, { headers: { 'X-API-Key': apiKey } });
      const data = (await res.json()) as { status?: string; transaction_status?: string; amount?: number };
      const rawStatus = String(data.transaction_status || data.status || '').toLowerCase();
      return {
        configured: true,
        verified: res.ok && (rawStatus === 'success' || rawStatus === 'successful'),
        transactionStatus:
          rawStatus === 'success' || rawStatus === 'successful'
            ? 'successful'
            : rawStatus === 'failed'
            ? 'failed'
            : 'pending',
        amount: typeof data.amount === 'number' ? data.amount : undefined,
        raw: data as Record<string, unknown>,
      };
    } catch (err) {
      return {
        configured: true,
        verified: false,
        transactionStatus: 'unknown',
        error: err instanceof Error ? err.message : 'IntesaPay status check failed.',
      };
    }
  }

  return { configured: false, verified: false, transactionStatus: 'unknown' };
}
