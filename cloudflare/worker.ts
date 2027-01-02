/**
 * Operavia API Worker entry (Cloudflare). Bindings are declared in
 * wrangler.toml; secrets are set with `wrangler secret put`, never in repo.
 * CORS: the frontend is served from another origin (Pages), so the API
 * answers preflight and echoes the request origin. Auth is a Bearer
 * token, never cookies, so no credentialed CORS is involved.
 */
import { handleApi, type D1Database } from "../lib/cloudflare/api";
import type { R2BucketLike } from "../lib/cloudflare/modules-api";

export interface Env {
  DB: D1Database;
  DOCUMENTS: R2BucketLike;
}

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get("origin");
  if (!origin) return {};
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET, POST, PATCH, DELETE, OPTIONS",
    "access-control-allow-headers": "content-type, authorization",
    "access-control-max-age": "86400",
    vary: "origin",
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const cors = corsHeaders(request);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }
    let response: Response;
    if (url.pathname === "/api/health") {
      response = new Response(
        JSON.stringify({ ok: true, service: "operavia-api" }),
        { headers: { "content-type": "application/json" } },
      );
    } else if (url.pathname.startsWith("/api/")) {
      response = await handleApi(env.DB, request, env.DOCUMENTS);
    } else {
      response = new Response("Not found", { status: 404 });
    }
    const headers = new Headers(response.headers);
    for (const [key, value] of Object.entries(cors)) headers.set(key, value);
    return new Response(response.body, { status: response.status, headers });
  },
};
