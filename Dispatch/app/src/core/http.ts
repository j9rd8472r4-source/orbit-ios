import { ProviderError, type HttpClient, type HttpRequest, type HttpResponse, type TokenSource } from './provider';

export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export interface ApiOptions { maxRetries?: number; baseDelayMs?: number; sleep?: (ms: number) => Promise<void> }

/** Classify an HTTP failure into something the engine can act on. */
export function classify(res: HttpResponse): ProviderError {
  const ra = res.headers['retry-after'] ?? res.headers['Retry-After'];
  const retryAfterMs = ra ? (Number.isFinite(+ra) ? +ra * 1000 : Math.max(0, Date.parse(ra) - Date.now())) : undefined;
  let msg = `HTTP ${res.status}`;
  try { const j = JSON.parse(res.body); msg += `: ${j.error?.message ?? j.error_description ?? j.error ?? ''}`; } catch { /* not JSON */ }
  if (res.status === 401) return new ProviderError(msg, 401, 'auth');
  if (res.status === 404 || res.status === 410) return new ProviderError(msg, res.status, 'not-found');
  if (res.status === 429) return new ProviderError(msg, 429, 'rate', retryAfterMs);
  if (res.status === 403 && /rate|quota/i.test(res.body)) return new ProviderError(msg, 403, 'rate', retryAfterMs);
  if (res.status >= 500) return new ProviderError(msg, res.status, 'transient', retryAfterMs);
  return new ProviderError(msg, res.status, 'permanent');
}

/**
 * Authenticated JSON API client: bearer token, one forced refresh on 401, Retry-After / exponential backoff with jitter for
 * 429 and 5xx on idempotent requests. Non-idempotent requests (POST send) are never retried here: the outbox decides.
 */
export class Api {
  constructor(private http: HttpClient, private tokens: TokenSource, private base: string, private opts: ApiOptions = {}) {}

  async raw(req: HttpRequest, idempotent = req.method === 'GET' || req.method === 'PATCH' || req.method === 'DELETE'): Promise<HttpResponse> {
    const max = this.opts.maxRetries ?? 4;
    const nap = this.opts.sleep ?? sleep;
    let refreshed = false;
    let refreshAttempt = -1;
    for (let attempt = 0; ; attempt++) {
      const token = await this.tokens.accessToken(refreshed && attempt === refreshAttempt);
      let res: HttpResponse;
      try {
        res = await this.http({ ...req, url: req.url.startsWith('http') ? req.url : this.base + req.url, headers: { Authorization: `Bearer ${token}`, ...(req.headers ?? {}) } });
      } catch (e) {
        // Network failure: for non-idempotent calls the request may or may not have arrived.
        if (!idempotent) throw new ProviderError(String((e as Error).message ?? e), 0, 'ambiguous');
        if (attempt >= max) throw new ProviderError(String((e as Error).message ?? e), 0, 'transient');
        await nap(this.backoff(attempt));
        continue;
      }
      if (res.status < 300) return res;
      const err = classify(res);
      if (err.kind === 'auth' && !refreshed) { refreshed = true; refreshAttempt = attempt + 1; continue; }
      if ((err.kind === 'rate' || (err.kind === 'transient' && idempotent)) && attempt < max) {
        await nap(err.retryAfterMs ?? this.backoff(attempt));
        continue;
      }
      throw err;
    }
  }

  private backoff(attempt: number) { const base = this.opts.baseDelayMs ?? 500; return base * 2 ** attempt * (0.5 + Math.random()); }

  async json<T = any>(method: string, url: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
    const res = await this.raw({ method, url, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    return (res.body ? JSON.parse(res.body) : {}) as T;
  }
}

/** Run async work over items with bounded concurrency, preserving order. */
export async function pool<T, R>(items: T[], limit: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}
