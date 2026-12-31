/**
 * API client. The access token lives in memory only; the refresh token is an
 * httpOnly cookie that scripts cannot read.
 */
export interface Me { id: string; username: string; fullName: string; mustChangePassword: boolean; roles: string[]; permissions: string[] }
export interface FieldError { path: string; message: string }
export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly errors: FieldError[] = []) { super(message); }
}
interface Session { accessToken: string; user: Me }
let token: string | null = null;
let expiredHandler: () => void = () => undefined;
export const onSessionExpired = (f: () => void) => { expiredHandler = f; };

const problem = async (r: Response) => {
  const b = await r.json().catch(() => null);
  return new ApiError(r.status, b?.code ?? 'ERROR', b?.message ?? (r.status >= 500 ? 'The server cannot be reached. Please try again.' : 'The request failed'), b?.errors);
};
let running: Promise<Session | null> | null = null;
/** One refresh at a time, in all tabs: each refresh token works only once. */
export function refresh(): Promise<Session | null> {
  const work = async () => {
    const r = await fetch('/api/v1/auth/refresh', { method: 'POST' });
    if (r.status === 401) { token = null; return null; }
    if (!r.ok) throw await problem(r);
    const s = (await r.json()) as Session;
    token = s.accessToken;
    return s;
  };
  running ??= (navigator.locks ? navigator.locks.request('ppl-refresh', work) as unknown as Promise<Session | null> : work()).finally(() => { running = null; });
  return running;
}
async function send(method: string, path: string, body?: unknown): Promise<Response> {
  const go = () => fetch(`/api/v1${path}`, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body !== undefined && !(body instanceof FormData) ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body) });
  let r = await go();
  if (r.status === 401) {
    if (await refresh()) r = await go();
    if (r.status === 401) expiredHandler();
  }
  if (!r.ok) throw await problem(r);
  return r;
}
async function json<T>(method: string, path: string, body?: unknown): Promise<T> {
  const text = await (await send(method, path, body)).text();
  return (text ? JSON.parse(text) : null) as T;
}
export const query = (o: Record<string, unknown>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  return p.size ? `?${p}` : '';
};
export const api = {
  get: <T>(p: string) => json<T>('GET', p), post: <T = void>(p: string, b?: unknown) => json<T>('POST', p, b), put: <T = void>(p: string, b?: unknown) => json<T>('PUT', p, b),
  patch: <T = void>(p: string, b?: unknown) => json<T>('PATCH', p, b), del: (p: string) => json<void>('DELETE', p),
  async download(path: string) {
    const r = await send('GET', path);
    const name = /filename="?([^";]+)"?/.exec(r.headers.get('content-disposition') ?? '')?.[1] ?? 'download';
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(await r.blob()), download: name });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  },
  async login(username: string, password: string) {
    const r = await fetch('/api/v1/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) });
    if (!r.ok) throw await problem(r);
    const s = (await r.json()) as Session; token = s.accessToken; return s.user;
  },
  async logout() { await fetch('/api/v1/auth/logout', { method: 'POST' }); token = null; },
};
