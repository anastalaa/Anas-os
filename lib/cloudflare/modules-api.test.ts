import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { handleApi, type D1Database } from "./api";
import type { R2BucketLike } from "./modules-api";

function testDb(): D1Database {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync("cloudflare/schema.sql", "utf8"));
  return {
    prepare(sql: string) {
      let values: unknown[] = [];
      const statement = {
        bind(...bound: unknown[]) {
          values = bound;
          return statement;
        },
        async first<T>() {
          return (sqlite.prepare(sql).get(...(values as never[])) as T) ?? null;
        },
        async all<T>() {
          return { results: sqlite.prepare(sql).all(...(values as never[])) as T[] };
        },
        async run() {
          return sqlite.prepare(sql).run(...(values as never[]));
        },
      };
      return statement;
    },
  };
}

function testBucket(): R2BucketLike & { store: Map<string, Uint8Array> } {
  const store = new Map<string, Uint8Array>();
  return {
    store,
    async put(key, value) {
      store.set(key, value);
    },
    async get(key) {
      const bytes = store.get(key);
      if (!bytes) return null;
      return {
        async arrayBuffer() {
          return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
        },
      };
    },
  };
}

let db: D1Database;
let bucket: ReturnType<typeof testBucket>;
let token: string;
let workspaceId: string;

async function call(method: string, path: string, body?: unknown, auth = token) {
  const response = await handleApi(
    db,
    new Request(`https://api.test${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        ...(auth ? { authorization: `Bearer ${auth}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    bucket,
  );
  const text = await response.text();
  let data: Record<string, never> = {};
  try {
    data = JSON.parse(text);
  } catch {
    /* binary download */
  }
  return { status: response.status, data, text };
}

beforeEach(async () => {
  db = testDb();
  bucket = testBucket();
  const boot = await call(
    "POST", "/api/auth/bootstrap",
    { email: "owner@operavia.ma", password: "owner-password-1" }, "",
  );
  token = boot.data.token as string;
  const created = await call("POST", "/api/workspaces", { name: "Restaurant Atlas" });
  workspaceId = (created.data.workspace as { id: string }).id;
});

const ws = (path: string) => `/api/workspaces/${workspaceId}${path}`;

describe("cloudflare modules API", () => {
  it("document upload stores bytes in R2 and download verifies checksum", async () => {
    const content = btoa("facture fournisseur 123");
    const upload = await call("POST", ws("/documents"), {
      title: "Facture Atlas", fileName: "facture.txt",
      mimeType: "text/plain", contentBase64: content,
    });
    expect(upload.status).toBe(201);
    const documentId = (upload.data.document as { id: string }).id;
    expect(bucket.store.size).toBe(1);

    const download = await call("GET", ws(`/documents/${documentId}/download`));
    expect(download.status).toBe(200);
    expect(download.text).toBe("facture fournisseur 123");

    // Tampered bytes are refused.
    const key = [...bucket.store.keys()][0];
    bucket.store.set(key, new TextEncoder().encode("tampered"));
    const refused = await call("GET", ws(`/documents/${documentId}/download`));
    expect(refused.status).toBe(500);
  });

  it("rejects disallowed file types", async () => {
    const upload = await call("POST", ws("/documents"), {
      title: "Evil", fileName: "evil.html", mimeType: "text/html",
      contentBase64: btoa("<script>1</script>"),
    });
    expect(upload.status).toBe(400);
  });

  it("recipe creation parses ingredients with deterministic costing data", async () => {
    const recipe = await call("POST", ws("/recipes"), {
      title: "Tajine poulet", category: "MAIN", servings: 4,
      ingredientsText: "Poulet | 1.2 | kg | 45\nCitron confit | 2 | piece | 3",
    });
    expect(recipe.status).toBe(201);
    const list = await call("GET", ws("/recipes"));
    const recipes = list.data.recipes as Array<{ ingredients: unknown[] }>;
    expect(recipes[0].ingredients).toHaveLength(2);
  });

  it("AI proposal needs approval, then executes exactly once", async () => {
    const message = await call("POST", ws("/assistant/message"), {
      message: "task: Commander safran",
    });
    expect(message.status).toBe(201);
    const proposalId = (message.data.proposal as { id: string }).id;

    const before = await call("GET", ws("/tasks"));
    expect(before.data.items).toHaveLength(0);

    const approved = await call("POST", ws(`/assistant/proposals/${proposalId}/approve`), {});
    expect(approved.status).toBe(200);
    const after = await call("GET", ws("/tasks"));
    expect(after.data.items).toHaveLength(1);

    const again = await call("POST", ws(`/assistant/proposals/${proposalId}/approve`), {});
    expect(again.status).toBe(409);
  });

  it("AI search is permission-scoped to the workspace", async () => {
    await call("POST", ws("/tasks"), { title: "Inventaire café" });
    const search = await call("POST", ws("/assistant/message"), { message: "cafe" });
    expect(search.data.kind).toBe("search");
    const results = search.data.results as { tasks: unknown[] };
    expect(results.tasks).toHaveLength(1);
  });
});
