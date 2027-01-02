/**
 * Operavia Cloudflare API — slice C3 (inventory).
 * Same control rules as the Supabase build, enforced server-side:
 * signed append-only movements, same-workspace guards, loss/adjustment
 * reason required, validated counts and received orders are final,
 * reception/production write movements then record the document.
 */

import {
  computeStockLevels,
  validateDepartmentInput,
  validateItemInput,
  validateMovementInput,
  type MovementType,
} from "../inventory/stock";
import {
  adjustmentMovementsForCount,
  computeVariances,
  type CountLine,
} from "../inventory/count";
import {
  lastPurchasePriceCents,
  receptionMovements,
  validatePurchaseInput,
  validateSupplierInput,
  type PurchaseLine,
} from "../inventory/purchase";
import { planProduction, productionMovements } from "../inventory/production";
import type { Ingredient } from "../culinary/recipe";
import { roleHasPermission, type Role } from "./permissions";
import type { PermissionAction } from "../permissions/actions";
import type { ResourceType } from "../permissions/resources";
import type { D1Database } from "./api";

type User = { id: string; email: string };

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}
const fail = (status: number, error: string) => json(status, { error });

async function audit(
  db: D1Database, userId: string, workspaceId: string,
  action: string, resourceType: string, resourceId: string, data: unknown = null,
) {
  await db
    .prepare("INSERT INTO audit_logs(id,user_id,workspace_id,action,resource_type,resource_id,new_data) VALUES(?,?,?,?,?,?,?)")
    .bind(crypto.randomUUID(), userId, workspaceId, action, resourceType, resourceId,
      data === null ? null : JSON.stringify(data))
    .run();
}

async function guard(
  db: D1Database, user: User, workspaceId: string,
  resource: ResourceType, action: PermissionAction,
): Promise<Response | null> {
  const row = await db
    .prepare("SELECT role FROM workspace_members WHERE workspace_id=? AND user_id=?")
    .bind(workspaceId, user.id)
    .first<{ role: Role }>();
  if (!row) return fail(404, "Workspace not found.");
  if (!roleHasPermission(row.role, resource, action)) {
    return fail(403, `Your role (${row.role}) cannot ${action} ${resource} here.`);
  }
  return null;
}

async function inWorkspace(
  db: D1Database, table: string, id: string, workspaceId: string,
): Promise<boolean> {
  const row = await db
    .prepare(`SELECT id FROM ${table} WHERE id=? AND workspace_id=?`)
    .bind(id, workspaceId)
    .first();
  return row !== null;
}

async function insertMovement(
  db: D1Database, user: User, workspaceId: string,
  movement: {
    item_id: string; department_id: string; to_department_id?: string | null;
    type: MovementType; quantity: number; reason?: string | null;
    expiry_date?: string | null; unit_cost_cents?: number | null;
  },
): Promise<string> {
  const id = crypto.randomUUID();
  await db
    .prepare(
      "INSERT INTO stock_movements(id,workspace_id,item_id,department_id,to_department_id,type,quantity,unit_cost_cents,reason,expiry_date,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
    )
    .bind(
      id, workspaceId, movement.item_id, movement.department_id,
      movement.to_department_id ?? null, movement.type, movement.quantity,
      movement.unit_cost_cents ?? null, movement.reason ?? null,
      movement.expiry_date ?? null, user.id,
    )
    .run();
  await audit(db, user.id, workspaceId, `stock_movement.${movement.type.toLowerCase()}`,
    "stock_movement", id, movement);
  return id;
}

export async function handleInventoryApi(
  db: D1Database,
  user: User,
  workspaceId: string,
  rest: string,
  method: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const str = (key: string) => (typeof body[key] === "string" ? (body[key] as string) : "");
  const num = (key: string) => (typeof body[key] === "number" ? (body[key] as number) : Number(body[key]));

  // Overview: everything the board needs in one call.
  if (rest === "/inventory" && method === "GET") {
    const denied = await guard(db, user, workspaceId, "inventory", "VIEW");
    if (denied) return denied;
    const [departments, items, movements, counts, suppliers, orders, recipes, productions] =
      await Promise.all([
        db.prepare("SELECT id,name,kind FROM departments WHERE workspace_id=? AND deleted_at IS NULL ORDER BY name").bind(workspaceId).all(),
        db.prepare("SELECT id,name,category,sku,barcode,unit,unit_cost_cents,min_stock,perishable FROM inventory_items WHERE workspace_id=? AND deleted_at IS NULL ORDER BY name").bind(workspaceId).all(),
        db.prepare("SELECT id,item_id,department_id,to_department_id,type,quantity,reason,expiry_date,unit_cost_cents,created_at FROM stock_movements WHERE workspace_id=? ORDER BY created_at DESC LIMIT 1000").bind(workspaceId).all(),
        db.prepare("SELECT id,department_id,status,lines,note,validated_at,created_at FROM inventory_counts WHERE workspace_id=? ORDER BY created_at DESC LIMIT 50").bind(workspaceId).all(),
        db.prepare("SELECT id,name,phone,email FROM suppliers WHERE workspace_id=? AND deleted_at IS NULL ORDER BY name").bind(workspaceId).all(),
        db.prepare("SELECT id,supplier_id,department_id,status,lines,received_at,created_at FROM purchase_orders WHERE workspace_id=? ORDER BY created_at DESC LIMIT 100").bind(workspaceId).all(),
        db.prepare("SELECT id,title,servings,ingredients FROM recipes WHERE workspace_id=? AND deleted_at IS NULL ORDER BY title").bind(workspaceId).all(),
        db.prepare("SELECT id,recipe_id,department_id,servings_produced,lines,unmatched,theoretical_cost_cents,actual_cost_cents,created_at FROM production_records WHERE workspace_id=? ORDER BY created_at DESC LIMIT 50").bind(workspaceId).all(),
      ]);
    const parse = (rows: Record<string, unknown>[], field: string) =>
      rows.map((row) => ({ ...row, [field]: JSON.parse(String(row[field] ?? "[]")) }));
    return json(200, {
      departments: departments.results,
      items: items.results,
      movements: movements.results,
      counts: parse(counts.results as Record<string, unknown>[], "lines"),
      suppliers: suppliers.results,
      orders: parse(orders.results as Record<string, unknown>[], "lines"),
      recipes: parse(recipes.results as Record<string, unknown>[], "ingredients"),
      productions: (productions.results as Record<string, unknown>[]).map((row) => ({
        ...row,
        lines: JSON.parse(String(row.lines ?? "[]")),
        unmatched: JSON.parse(String(row.unmatched ?? "[]")),
      })),
      stockLevels: computeStockLevels(
        movements.results as Array<{
          item_id: string; department_id: string;
          to_department_id: string | null; type: MovementType; quantity: number;
        }>,
      ),
    });
  }

  if (rest === "/inventory/departments" && method === "POST") {
    const denied = await guard(db, user, workspaceId, "inventory", "CREATE");
    if (denied) return denied;
    const validation = validateDepartmentInput({ name: str("name"), kind: str("kind") || "OTHER" });
    if (!validation.ok) return fail(400, validation.errors.join(" "));
    const id = crypto.randomUUID();
    try {
      await db
        .prepare("INSERT INTO departments(id,workspace_id,name,kind,created_by,updated_by) VALUES(?,?,?,?,?,?)")
        .bind(id, workspaceId, validation.value.name, validation.value.kind, user.id, user.id)
        .run();
    } catch {
      return fail(409, "A department with this name already exists here.");
    }
    await audit(db, user.id, workspaceId, "department.created", "department", id, validation.value);
    return json(201, { department: { id, ...validation.value } });
  }

  if (rest === "/inventory/items" && method === "POST") {
    const denied = await guard(db, user, workspaceId, "inventory", "CREATE");
    if (denied) return denied;
    const validation = validateItemInput({
      name: str("name"), category: str("category"), sku: str("sku"), barcode: str("barcode"),
      unit: str("unit") || "PIECE",
      unitCostMad: body.unitCostMad === undefined ? "" : String(body.unitCostMad),
      minStock: body.minStock === undefined ? "" : String(body.minStock),
      perishable: body.perishable === true,
    });
    if (!validation.ok) return fail(400, validation.errors.join(" "));
    const id = crypto.randomUUID();
    const v = validation.value;
    await db
      .prepare("INSERT INTO inventory_items(id,workspace_id,name,category,sku,barcode,unit,unit_cost_cents,min_stock,perishable,created_by,updated_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)")
      .bind(id, workspaceId, v.name, v.category, v.sku, v.barcode, v.unit,
        v.unitCostCents, v.minStock, v.perishable ? 1 : 0, user.id, user.id)
      .run();
    await audit(db, user.id, workspaceId, "inventory_item.created", "inventory_item", id, { name: v.name });
    return json(201, { item: { id, ...v } });
  }

  if (rest === "/inventory/movements" && method === "POST") {
    const denied = await guard(db, user, workspaceId, "inventory", "CREATE");
    if (denied) return denied;
    const validation = validateMovementInput({
      itemId: str("itemId"), departmentId: str("departmentId"),
      toDepartmentId: str("toDepartmentId"), type: str("type"),
      quantity: String(body.quantity ?? ""), reason: str("reason"),
    });
    if (!validation.ok) return fail(400, validation.errors.join(" "));
    const v = validation.value;
    if (!(await inWorkspace(db, "inventory_items", v.itemId, workspaceId))) return fail(400, "Item does not belong to this workspace.");
    if (!(await inWorkspace(db, "departments", v.departmentId, workspaceId))) return fail(400, "Department does not belong to this workspace.");
    if (v.toDepartmentId && !(await inWorkspace(db, "departments", v.toDepartmentId, workspaceId))) return fail(400, "Destination department does not belong to this workspace.");
    const id = await insertMovement(db, user, workspaceId, {
      item_id: v.itemId, department_id: v.departmentId,
      to_department_id: v.toDepartmentId, type: v.type, quantity: v.quantity,
      reason: v.reason || null,
      expiry_date: v.type === "IN" && str("expiryDate") ? str("expiryDate") : null,
    });
    return json(201, { movement: { id } });
  }

  if (rest === "/inventory/counts" && method === "POST") {
    const denied = await guard(db, user, workspaceId, "inventory", "CREATE");
    if (denied) return denied;
    const departmentId = str("departmentId");
    if (!(await inWorkspace(db, "departments", departmentId, workspaceId))) return fail(400, "Department does not belong to this workspace.");
    const lines = (Array.isArray(body.lines) ? body.lines : []) as CountLine[];
    if (lines.length === 0 || lines.length > 1000) return fail(400, "Count needs 1–1000 lines.");
    for (const line of lines) {
      if (!(await inWorkspace(db, "inventory_items", line.itemId, workspaceId))) return fail(400, "A counted item does not belong to this workspace.");
      if (!Number.isFinite(line.counted) || line.counted < 0) return fail(400, "Counted quantities cannot be negative.");
    }
    const items = await db
      .prepare("SELECT id,unit_cost_cents FROM inventory_items WHERE workspace_id=?")
      .bind(workspaceId)
      .all<{ id: string; unit_cost_cents: number | null }>();
    const variances = computeVariances(
      lines, new Map(items.results.map((i) => [i.id, i.unit_cost_cents])),
    );
    const today = new Date().toISOString().slice(0, 10);
    const countId = crypto.randomUUID();
    await db
      .prepare("INSERT INTO inventory_counts(id,workspace_id,department_id,status,lines,counted_by,created_by,updated_by) VALUES(?,?,?,'DRAFT',?,?,?,?)")
      .bind(countId, workspaceId, departmentId, JSON.stringify(lines), user.id, user.id, user.id)
      .run();
    for (const adjustment of adjustmentMovementsForCount(variances, departmentId, today)) {
      await insertMovement(db, user, workspaceId, adjustment);
    }
    const editDenied = await guard(db, user, workspaceId, "inventory", "EDIT");
    if (editDenied) return json(201, { count: { id: countId, status: "DRAFT" }, note: "Adjustments recorded; EDIT permission is needed to validate." });
    await db
      .prepare("UPDATE inventory_counts SET status='VALIDATED',validated_by=?,validated_at=datetime('now'),updated_by=? WHERE id=?")
      .bind(user.id, user.id, countId)
      .run();
    await audit(db, user.id, workspaceId, "inventory_count.validated", "inventory_count", countId, { lines: lines.length });
    return json(201, { count: { id: countId, status: "VALIDATED", variances } });
  }

  if (rest === "/inventory/suppliers" && method === "POST") {
    const denied = await guard(db, user, workspaceId, "supplier", "CREATE");
    if (denied) return denied;
    const validation = validateSupplierInput({ name: str("name"), phone: str("phone"), email: str("email") });
    if (!validation.ok) return fail(400, validation.errors.join(" "));
    const id = crypto.randomUUID();
    await db
      .prepare("INSERT INTO suppliers(id,workspace_id,name,phone,email,created_by,updated_by) VALUES(?,?,?,?,?,?,?)")
      .bind(id, workspaceId, validation.value.name, validation.value.phone, validation.value.email, user.id, user.id)
      .run();
    await audit(db, user.id, workspaceId, "supplier.created", "supplier", id, validation.value);
    return json(201, { supplier: { id, ...validation.value } });
  }

  if (rest === "/inventory/orders" && method === "POST") {
    const denied = await guard(db, user, workspaceId, "purchase", "CREATE");
    if (denied) return denied;
    const lines = (Array.isArray(body.lines) ? body.lines : []) as PurchaseLine[];
    const validation = validatePurchaseInput({
      supplierId: str("supplierId"), departmentId: str("departmentId"), lines,
    });
    if (!validation.ok) return fail(400, validation.errors.join(" "));
    if (!(await inWorkspace(db, "suppliers", validation.value.supplierId, workspaceId))) return fail(400, "Supplier does not belong to this workspace.");
    if (!(await inWorkspace(db, "departments", validation.value.departmentId, workspaceId))) return fail(400, "Department does not belong to this workspace.");
    for (const line of lines) {
      if (!(await inWorkspace(db, "inventory_items", line.itemId, workspaceId))) return fail(400, "An ordered item does not belong to this workspace.");
    }
    const id = crypto.randomUUID();
    await db
      .prepare("INSERT INTO purchase_orders(id,workspace_id,supplier_id,department_id,status,lines,created_by,updated_by) VALUES(?,?,?,?,'ORDERED',?,?,?)")
      .bind(id, workspaceId, validation.value.supplierId, validation.value.departmentId,
        JSON.stringify(lines), user.id, user.id)
      .run();
    await audit(db, user.id, workspaceId, "purchase_order.created", "purchase_order", id, { lines: lines.length });
    return json(201, { order: { id, status: "ORDERED" } });
  }

  const orderMatch = rest.match(/^\/inventory\/orders\/([^/]+)\/(receive|cancel)$/);
  if (orderMatch && method === "POST") {
    const denied = await guard(db, user, workspaceId, "purchase", "EDIT");
    if (denied) return denied;
    const order = await db
      .prepare("SELECT * FROM purchase_orders WHERE id=? AND workspace_id=?")
      .bind(orderMatch[1], workspaceId)
      .first<Record<string, unknown>>();
    if (!order) return fail(404, "Order not found in this workspace.");
    if (order.status !== "ORDERED") return fail(409, `Order is ${String(order.status)} and final.`);
    if (orderMatch[2] === "cancel") {
      await db.prepare("UPDATE purchase_orders SET status='CANCELLED',updated_by=? WHERE id=?")
        .bind(user.id, order.id).run();
      await audit(db, user.id, workspaceId, "purchase_order.cancelled", "purchase_order", String(order.id));
      return json(200, { order: { id: order.id, status: "CANCELLED" } });
    }
    const supplier = await db
      .prepare("SELECT name FROM suppliers WHERE id=?")
      .bind(order.supplier_id)
      .first<{ name: string }>();
    const lines = JSON.parse(String(order.lines)) as PurchaseLine[];
    for (const movement of receptionMovements(lines, String(order.department_id), supplier?.name ?? "supplier")) {
      await insertMovement(db, user, workspaceId, movement);
    }
    await db
      .prepare("UPDATE purchase_orders SET status='RECEIVED',received_by=?,received_at=datetime('now'),updated_by=? WHERE id=?")
      .bind(user.id, user.id, order.id)
      .run();
    await audit(db, user.id, workspaceId, "purchase_order.received", "purchase_order", String(order.id), { lines: lines.length });
    return json(200, { order: { id: order.id, status: "RECEIVED" } });
  }

  if (rest === "/inventory/production" && method === "POST") {
    const denied = await guard(db, user, workspaceId, "inventory", "CREATE");
    if (denied) return denied;
    const recipe = await db
      .prepare("SELECT id,title,servings,ingredients FROM recipes WHERE id=? AND workspace_id=? AND deleted_at IS NULL")
      .bind(str("recipeId"), workspaceId)
      .first<{ id: string; title: string; servings: number; ingredients: string }>();
    if (!recipe) return fail(404, "Recipe not found in this workspace.");
    const departmentId = str("departmentId");
    if (!(await inWorkspace(db, "departments", departmentId, workspaceId))) return fail(400, "Department does not belong to this workspace.");
    const servings = num("servingsProduced");
    if (!Number.isFinite(servings) || servings < 1 || servings > 100000) return fail(400, "Servings produced must be 1–100000.");
    const items = await db
      .prepare("SELECT id,name,unit,unit_cost_cents FROM inventory_items WHERE workspace_id=? AND deleted_at IS NULL")
      .bind(workspaceId)
      .all<{ id: string; name: string; unit: string; unit_cost_cents: number | null }>();
    const movements = await db
      .prepare("SELECT item_id,type,unit_cost_cents,created_at FROM stock_movements WHERE workspace_id=?")
      .bind(workspaceId)
      .all<{ item_id: string; type: string; unit_cost_cents: number | null; created_at: string }>();
    const plan = planProduction({
      ingredients: JSON.parse(recipe.ingredients) as Ingredient[],
      recipeServings: recipe.servings,
      servingsProduced: servings,
      items: items.results,
      lastPriceByItem: new Map(
        items.results.map((i) => [i.id, lastPurchasePriceCents(movements.results, i.id)]),
      ),
    });
    for (const movement of productionMovements(plan, departmentId, recipe.title, servings)) {
      await insertMovement(db, user, workspaceId, movement);
    }
    const id = crypto.randomUUID();
    await db
      .prepare("INSERT INTO production_records(id,workspace_id,recipe_id,department_id,servings_produced,lines,unmatched,theoretical_cost_cents,actual_cost_cents,created_by) VALUES(?,?,?,?,?,?,?,?,?,?)")
      .bind(id, workspaceId, recipe.id, departmentId, servings,
        JSON.stringify(plan.lines), JSON.stringify(plan.unmatched),
        plan.theoreticalTotalCents, plan.actualTotalCents, user.id)
      .run();
    await audit(db, user.id, workspaceId, "production.recorded", "production_record", id,
      { servings, unmatched: plan.unmatched.length });
    return json(201, { production: { id, plan } });
  }

  return fail(404, "Not found.");
}
