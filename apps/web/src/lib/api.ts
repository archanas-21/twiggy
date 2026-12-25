import { ApiError, type ApiErrorShape } from './types';

function httpUrl(raw: string | undefined, fallback: string): string {
  const v = (raw ?? '').trim();
  if (!v) return fallback;
  return (/^https?:\/\//i.test(v) ? v : `https://${v}`).replace(/\/+$/, '');
}

export const API_URL = httpUrl(process.env.NEXT_PUBLIC_API_URL, 'http://localhost:4000');
export const GENIE_URL = httpUrl(process.env.NEXT_PUBLIC_GENIE_URL, 'http://localhost:4002');

export const TOKEN_KEY = 'twiggy_token';

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  if (token) window.localStorage.setItem(TOKEN_KEY, token);
  else window.localStorage.removeItem(TOKEN_KEY);
}

interface RequestOpts {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  token?: string | null;
  signal?: AbortSignal;
}

async function parseError(res: Response): Promise<ApiError> {
  let shape: ApiErrorShape = { code: 'HTTP_ERROR', message: `Request failed (${res.status})` };
  try {
    const data = (await res.json()) as { error?: ApiErrorShape } & ApiErrorShape;
    if (data?.error) shape = data.error;
    else if (data?.message) shape = data;
  } catch {
    // non-JSON error body
  }
  return new ApiError(res.status, shape);
}

export async function apiFetch<T>(path: string, opts: RequestOpts = {}): Promise<T> {
  const token = opts.token === undefined ? getStoredToken() : opts.token;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: opts.method ?? 'GET',
      headers,
      ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
      ...(opts.signal ? { signal: opts.signal } : {}),
    });
  } catch {
    throw new ApiError(0, {
      code: 'NETWORK_ERROR',
      message: `Cannot reach the Twiggy API at ${API_URL}. Is the API server running?`,
    });
  }
  if (!res.ok) throw await parseError(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export async function genieFetch<T>(path: string, opts: RequestOpts = {}): Promise<T> {
  const token = opts.token === undefined ? getStoredToken() : opts.token;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(`${GENIE_URL}${path}`, {
      method: opts.method ?? 'GET',
      headers,
      ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
      ...(opts.signal ? { signal: opts.signal } : {}),
    });
  } catch {
    throw new ApiError(0, {
      code: 'NETWORK_ERROR',
      message: `Cannot reach the Genie agent at ${GENIE_URL}. Is the Genie server running?`,
    });
  }
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as T;
}

/**
 * Stream a Genie chat turn over SSE (`POST /api/chat`).
 * Calls `onEvent` for each parsed event; resolves when the stream closes.
 */
export async function streamChat(
  token: string,
  message: string,
  conversationId: string | undefined,
  onEvent: (event: import('./types').GenieEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`${GENIE_URL}/api/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ message, ...(conversationId ? { conversationId } : {}) }),
      ...(signal ? { signal } : {}),
    });
  } catch {
    throw new ApiError(0, {
      code: 'NETWORK_ERROR',
      message: `Cannot reach the Genie agent at ${GENIE_URL}. Is the Genie server running?`,
    });
  }
  if (!res.ok) throw await parseError(res);
  if (!res.body) throw new ApiError(502, { code: 'STREAM_ERROR', message: 'Empty stream from Genie.' });

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const flushBlock = (block: string) => {
    const dataLines = block
      .split(/\r?\n/)
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trimStart());
    if (dataLines.length === 0) return;
    const raw = dataLines.join('\n');
    try {
      onEvent(JSON.parse(raw) as import('./types').GenieEvent);
    } catch {
      // ignore malformed event
    }
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf('\n\n')) !== -1) {
      const block = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      flushBlock(block);
    }
  }
  buffer += decoder.decode();
  if (buffer.trim().length > 0) flushBlock(buffer);
}
