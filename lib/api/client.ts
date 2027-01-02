/**
 * Operavia API client (Cloudflare backend, slice C5a).
 * Base URL from NEXT_PUBLIC_OPERAVIA_API_URL (the Worker origin, e.g.
 * https://operavia-api.<account>.workers.dev). Session token is the opaque
 * token from /auth/login; only its hash exists server-side.
 */

const TOKEN_KEY = "operavia.session.token";

export function apiBase(): string {
  return (process.env.NEXT_PUBLIC_OPERAVIA_API_URL ?? "").replace(/\/$/, "");
}

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_KEY);
}
export function setToken(token: string) {
  window.localStorage.setItem(TOKEN_KEY, token);
}
export function clearToken() {
  window.localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch<T = Record<string, unknown>>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  const base = apiBase();
  if (!base) {
    throw new ApiError(0, "Operavia API is not configured (NEXT_PUBLIC_OPERAVIA_API_URL).");
  }
  const token = getToken();
  const response = await fetch(`${base}/api${path}`, {
    method: options.method ?? "GET",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    if (response.status === 401) clearToken();
    throw new ApiError(
      response.status,
      typeof data.error === "string" ? data.error : `Request failed (${response.status}).`,
    );
  }
  return data as T;
}
