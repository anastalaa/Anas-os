/**
 * End-to-end smoke test of the whole Operavia Cloudflare backend:
 * owner bootstrap → workspace → department → item → purchase → receive →
 * production → count → document → AI proposal → approve → reports data.
 * Runs against the real D1 schema (node:sqlite) and a fake R2 bucket.
 */
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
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

const store = new Map<string, Uint8Array>();
const bucket: R2BucketLike = {
  async put(key, value) {
    store.set(key, value);
  },
  async get(key) {
    const bytes = store.get(key);
    if (!bytes) return null;
    return {
      async arrayBuffer() {
        return bytes.buffer.slice(
          bytes.byteOffset,
          bytes.byteOffset + bytes.byteLength,
        ) as ArrayBuffer;
      },
    };
  },
};

describe("operavia end-to-end smoke", () => {
  it("restaurant day: stock in, production out, count, document, AI task", async () => {
    const db = testDb();
    let token = "";
    const call = async (method: string, path: string, body?: unknown) => {
      const response = await handleApi(
        db,
        new Request(`https://api.test${path}`, {
          method,
          headers: {
            "content-type": "application/json",
            ...(token ? { authorization: `Bearer ${token}` } : {}),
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
        /* binary */
      }
      return { status: response.status, data, text };
    };

    // 1. Owner bootstrap (once), then login works, bootstrap closes.
    const boot = await call("POST", "/api/auth/bootstrap", {
      email: "owner@operavia.ma",
      password: "owner-password-1",
    });
    expect(boot.status).toBe(201);
    token = boot.data.token as string;
    const secondBoot = await call("POST", "/api/auth/bootstrap", {
      email: "intruder@operavia.ma",
      password: "intruder-password",
    });
    expect(secondBoot.status).toBe(403);

    // 2. Workspace + department + item.
    const created = await call("POST", "/api/workspaces", {
      name: "Restaurant Atlas",
      type: "COMPANY",
    });
    const ws = (created.data.workspace as { id: string }).id;
    const inv = (path: string) => `/api/workspaces/${ws}/inventory${path}`;

    const dept = await call("POST", inv("/departments"), {
      name: "Cuisine",
      kind: "KITCHEN",
    });
    const deptId = (dept.data.department as { id: string }).id;
    const item = await call("POST", inv("/items"), {
      name: "Poulet",
      category: "Viandes",
      unit: "KG",
      unitCostMad: 45,
      minStock: 5,
    });
    expect(item.status, JSON.stringify(item.data)).toBe(201);
    const itemId = (item.data.item as { id: string }).id;

    // 3. Supplier + purchase order 20 kg @ 42 MAD, receive into Cuisine.
    const supplier = await call("POST", inv("/suppliers"), {
      name: "Atlas Volailles",
      phone: "0600000000",
    });
    const supplierId = (supplier.data.supplier as { id: string }).id;
    const order = await call("POST", inv("/orders"), {
      supplierId,
      departmentId: deptId,
      lines: [{ itemId, quantity: 20, unitCostCents: 4200 }],
    });
    expect(order.status).toBe(201);
    const orderId = (order.data.order as { id: string }).id;
    const received = await call("POST", inv(`/orders/${orderId}/receive`), {});
    expect(received.status).toBe(200);

    // 4. Recipe using poulet, produce 10 servings (0.3 kg each → 3 kg out).
    const recipe = await call("POST", `/api/workspaces/${ws}/recipes`, {
      title: "Tajine poulet",
      category: "MAIN",
      servings: 1,
      ingredientsText: "Poulet | 0.3 | kg | 45",
    });
    const recipeId = (recipe.data.recipe as { id: string }).id;
    const production = await call("POST", inv("/production"), {
      recipeId,
      departmentId: deptId,
      servingsProduced: 10,
    });
    expect(production.status).toBe(201);

    // 5. Overview: stock = 20 − 3 = 17 kg, valued at last purchase price.
    const overview = await call("GET", inv(""));
    const levels = overview.data.stockLevels as Array<{
      itemId: string;
      quantity: number;
    }>;
    expect(levels.find((level) => level.itemId === itemId)?.quantity).toBe(17);

    // 6. Physical count finds 16.5 kg → adjustment −0.5 with reason.
    const count = await call("POST", inv("/counts"), {
      departmentId: deptId,
      lines: [
        {
          itemId,
          itemName: "Poulet",
          unit: "KG",
          theoretical: 17,
          counted: 16.5,
        },
      ],
    });
    expect(count.status).toBe(201);
    const afterCount = await call("GET", inv(""));
    const levelsAfter = afterCount.data.stockLevels as Array<{
      itemId: string;
      quantity: number;
    }>;
    expect(levelsAfter.find((level) => level.itemId === itemId)?.quantity).toBe(16.5);

    // 7. Document upload + download round-trip.
    const upload = await call("POST", `/api/workspaces/${ws}/documents`, {
      title: "Facture Atlas Volailles",
      fileName: "facture.txt",
      mimeType: "text/plain",
      contentBase64: btoa("20 kg poulet = 840 MAD"),
    });
    expect(upload.status).toBe(201);
    const documentId = (upload.data.document as { id: string }).id;
    const download = await call(
      "GET",
      `/api/workspaces/${ws}/documents/${documentId}/download`,
    );
    expect(download.text).toBe("20 kg poulet = 840 MAD");

    // 8. AI proposal → approve → task exists; search finds it.
    const message = await call("POST", `/api/workspaces/${ws}/assistant/message`, {
      message: "task: Commander poulet demain",
    });
    const proposalId = (message.data.proposal as { id: string }).id;
    const approved = await call(
      "POST",
      `/api/workspaces/${ws}/assistant/proposals/${proposalId}/approve`,
      {},
    );
    expect(approved.status).toBe(200);
    const search = await call("POST", `/api/workspaces/${ws}/assistant/message`, {
      message: "poulet",
    });
    const results = search.data.results as { tasks: unknown[]; items: unknown[] };
    expect(results.tasks).toHaveLength(1);
    expect(results.items).toHaveLength(1);

    // 9. Loss without a reason is refused; with a reason it is recorded.
    const badLoss = await call("POST", inv("/movements"), {
      itemId,
      departmentId: deptId,
      type: "LOSS",
      quantity: 1,
      reason: "",
    });
    expect(badLoss.status).toBe(400);
    const goodLoss = await call("POST", inv("/movements"), {
      itemId,
      departmentId: deptId,
      type: "LOSS",
      quantity: 0.5,
      reason: "Poulet périmé",
    });
    expect(goodLoss.status).toBe(201);
  });
});
