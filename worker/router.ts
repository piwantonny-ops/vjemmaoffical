import type { WorkerEnv } from './types';

export interface RouteContext {
  request: Request;
  env: WorkerEnv;
  ctx: ExecutionContext;
  url: URL;
  params: Record<string, string>;
  ip: string;
  origin: string;
}

export type RouteHandler = (c: RouteContext) => Promise<Response> | Response;

interface CompiledRoute {
  method: string;
  pattern: string;
  regex: RegExp;
  keys: string[];
  handler: RouteHandler;
}

function compilePattern(pattern: string): { regex: RegExp; keys: string[] } {
  const keys: string[] = [];
  const escaped = pattern
    .split('/')
    .map((seg) => {
      if (seg.startsWith(':')) {
        keys.push(seg.slice(1));
        return '([^/]+)';
      }
      if (seg === '*') {
        keys.push('wildcard');
        return '(.*)';
      }
      return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');
  return { regex: new RegExp(`^${escaped}$`), keys };
}

export class WorkerRouter {
  private routes: CompiledRoute[] = [];

  private add(method: string, pattern: string, handler: RouteHandler) {
    const { regex, keys } = compilePattern(pattern);
    this.routes.push({ method: method.toUpperCase(), pattern, regex, keys, handler });
  }

  get(pattern: string, handler: RouteHandler) {
    this.add('GET', pattern, handler);
  }
  post(pattern: string, handler: RouteHandler) {
    this.add('POST', pattern, handler);
  }
  patch(pattern: string, handler: RouteHandler) {
    this.add('PATCH', pattern, handler);
  }
  put(pattern: string, handler: RouteHandler) {
    this.add('PUT', pattern, handler);
  }
  delete(pattern: string, handler: RouteHandler) {
    this.add('DELETE', pattern, handler);
  }

  getRegisteredRoutes(): { method: string; pattern: string }[] {
    return this.routes.map((r) => ({ method: r.method, pattern: r.pattern }));
  }

  async match(
    request: Request,
    env: WorkerEnv,
    ctx: ExecutionContext
  ): Promise<Response | null> {
    const url = new URL(request.url);
    const method = request.method.toUpperCase();
    const pathname = url.pathname;
    const ip = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'anon';
    const origin = (env.APP_URL || url.origin).replace(/\/$/, '');

    for (const r of this.routes) {
      if (r.method !== method) continue;
      const m = pathname.match(r.regex);
      if (!m) continue;
      const params: Record<string, string> = {};
      r.keys.forEach((k, idx) => {
        try {
          params[k] = decodeURIComponent(m[idx + 1] || '');
        } catch {
          params[k] = m[idx + 1] || '';
        }
      });
      return r.handler({ request, env, ctx, url, params, ip, origin });
    }
    return null;
  }
}

export function withSecurityHeaders(res: Response): Response {
  const headers = new Headers(res.headers);
  if (!headers.has('X-Content-Type-Options')) headers.set('X-Content-Type-Options', 'nosniff');
  if (!headers.has('Referrer-Policy')) headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (!headers.has('Permissions-Policy')) headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

export function json(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return withSecurityHeaders(
    new Response(JSON.stringify(data), {
      status,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        ...(extraHeaders || {}),
      },
    })
  );
}

export async function readJson<T = Record<string, unknown>>(request: Request, maxBytes = 4 * 1024 * 1024): Promise<T | null> {
  try {
    const contentLength = Number(request.headers.get('content-length') || 0);
    if (contentLength > maxBytes) return null;
    const text = await request.text();
    if (text.length > maxBytes) return null;
    if (!text.trim()) return {} as T;
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

// Lightweight per-isolate rate limiter (complements Cloudflare WAF/Rate Limiting Rules in production)
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function checkRateLimit(prefix: string, ip: string, maxRequests: number, windowMs: number): boolean {
  const key = `${prefix}:${ip}`;
  const now = Date.now();
  if (rateBuckets.size > 5000) {
    for (const [k, v] of rateBuckets) {
      if (v.resetAt <= now) rateBuckets.delete(k);
    }
  }
  const bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= maxRequests) return false;
  bucket.count += 1;
  return true;
}
