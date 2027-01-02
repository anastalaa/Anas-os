import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { handleApi, type D1Database } from "./api";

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

let db: D1Database;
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
  );
  return { status: response.status, data: (await response.json()) as Record<string, never> };
}

beforeEach(async () => {
  db = testDb();
  const boot = await call(
    "POST", "/api/auth/bootstrap",
    { email: "owner@operavia.ma", password: "owner-password-1" }, "",
  );
  token = boot.data.token as string;
  const created = await call("POST", "/api/workspaces", { name: "Restaurant Atlas" });
  workspaceId = (created.data.workspace as { id: string }).id;
});

const inv = (path: string) => `/api/workspaces/${workspaceId}/inventory${path}`;

describe("cloudflare inventory API", () => {
  it("department, item, movements and stock levels end to end", async () => {
    const dept = await call("POST", inv("/departments"), { name: "Cuisine", kind: "KITCHEN" });
    expect(dept.status).toBe(201);
    const deptId = (dept.data.department as { id: string }).id;
    const item = await call("POST", inv("/items"), {
      name: "Poulet", category: "Viandes", unit: "KG", unitCostMad: "45", minStock: "5",
    });
    const itemId = (item.data.item as { id: string }).id;

    expect((await call("POST", inv("/movements"), {
      itemId, departmentId: deptId, type: "IN", quantity: 20,
    })).status).toBe(201);
    expect((await call("POST", inv("/movements"), {
      itemId, departmentId: deptId, type: "OUT", quantity: 3.5,
    })).status).toBe(201);
    // Loss without reason is rejected by the same validator as the UI.
    expect((await call("POST", inv("/movements"), {
      itemId, departmentId: deptId, type: "LOSS", quantity: 1,
    })).status).toBe(400);

    const overview = await call("GET", inv(""));
    expect(overview.status).toBe(200);
    expect(overview.data.stockLevels).toEqual([
      { itemId, departmentId: deptId, quantity: 16.5 },
    ]);
  });

  it("purchase reception prices stock; received order is final", async () => {
    const dept = await call("POST", inv("/departments"), { name: "Stock central", kind: "CENTRAL_STORE" });
    const deptId = (dept.data.department as { id: string }).id;
    const item = await call("POST", inv("/items"), { name: "Huile", unit: "L" });
    const itemId = (item.data.item as { id: string }).id;
    const supplier = await call("POST", inv("/suppliers"), { name: "Atlas Foods" });
    const supplierId = (supplier.data.supplier as { id: string }).id;
    const order = await call("POST", inv("/orders"), {
      supplierId, departmentId: deptId,
      lines: [{ itemId, quantity: 10, unitCostCents: 6000 }],
    });
    expect(order.status).toBe(201);
    const orderId = (order.data.order as { id: string }).id;
    expect((await call("POST", inv(`/orders/${orderId}/receive`), {})).status).toBe(200);
    expect((await call("POST", inv(`/orders/${orderId}/receive`), {})).status).toBe(409);

    const overview = await call("GET", inv(""));
    const movements = overview.data.movements as Array<Record<string, unknown>>;
    expect(movements[0].unit_cost_cents).toBe(6000);
    expect(overview.data.stockLevels).toEqual([
      { itemId, departmentId: deptId, quantity: 10 },
    ]);
  });

  it("count validation writes adjustment movements for variances", async () => {
    const dept = await call("POST", inv("/departments"), { name: "Bar", kind: "BAR" });
    const deptId = (dept.data.department as { id: string }).id;
    const item = await call("POST", inv("/items"), { name: "Café", unit: "KG", unitCostMad: "90" });
    const itemId = (item.data.item as { id: string }).id;
    await call("POST", inv("/movements"), { itemId, departmentId: deptId, type: "IN", quantity: 10 });
    const count = await call("POST", inv("/counts"), {
      departmentId: deptId,
      lines: [{ itemId, theoretical: 10, counted: 8 }],
    });
    expect(count.status).toBe(201);
    expect((count.data.count as { status: string }).status).toBe("VALIDATED");
    const overview = await call("GET", inv(""));
    expect(overview.data.stockLevels).toEqual([
      { itemId, departmentId: deptId, quantity: 8 },
    ]);
  });

  it("cross-workspace item is rejected", async () => {
    const other = await call("POST", "/api/workspaces", { name: "Other Co" });
    const otherId = (other.data.workspace as { id: string }).id;
    const dept = await call("POST", inv("/departments"), { name: "Cuisine", kind: "KITCHEN" });
    const deptId = (dept.data.department as { id: string }).id;
    const foreignItem = await call(
      "POST", `/api/workspaces/${otherId}/inventory/items`, { name: "Secret", unit: "KG" },
    );
    const foreignItemId = (foreignItem.data.item as { id: string }).id;
    const movement = await call("POST", inv("/movements"), {
      itemId: foreignItemId, departmentId: deptId, type: "IN", quantity: 5,
    });
    expect(movement.status).toBe(400);
  });
});
