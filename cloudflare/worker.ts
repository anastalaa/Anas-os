/**
 * Operavia API Worker entry (Cloudflare). Bindings are declared in
 * wrangler.toml; secrets are set with `wrangler secret put`, never in repo.
 */
import { handleApi, type D1Database } from "../lib/cloudflare/api";
import type { R2BucketLike } from "../lib/cloudflare/modules-api";

export interface Env {
  DB: D1Database;
  DOCUMENTS: R2BucketLike;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api/health") {
      return new Response(JSON.stringify({ ok: true, service: "operavia-api" }), {
        headers: { "content-type": "application/json" },
      });
    }
    if (url.pathname.startsWith("/api/")) {
      return handleApi(env.DB, request, env.DOCUMENTS);
    }
    return new Response("Not found", { status: 404 });
  },
};
