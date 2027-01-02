"use client";

import { type FormEvent, useMemo, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import { formatMad } from "@/lib/culinary/recipe";
import {
  DEPARTMENT_KINDS,
  ITEM_UNITS,
  MOVEMENT_TYPES,
  computeStockLevels,
  isLowStock,
  stockValueCents,
  validateDepartmentInput,
  validateItemInput,
  validateMovementInput,
  type MovementType,
} from "@/lib/inventory/stock";

export type DepartmentRow = { id: string; name: string; kind: string };
export type ItemRow = {
  id: string;
  name: string;
  category: string;
  sku: string | null;
  barcode: string | null;
  unit: string;
  unit_cost_cents: number | null;
  min_stock: number;
  perishable: boolean;
};
export type MovementRow = {
  id: string;
  item_id: string;
  department_id: string;
  to_department_id: string | null;
  type: MovementType;
  quantity: number;
  reason: string | null;
  created_at: string;
};

const inputStyle = {
  padding: "10px 12px",
  borderRadius: 12,
  border: "1px solid var(--border, rgba(255,255,255,0.18))",
  background: "rgba(255,255,255,0.06)",
  color: "inherit",
  width: "100%",
} as const;

export function InventoryBoard({
  workspaceId,
  currentUserId,
  initialDepartments,
  initialItems,
  initialMovements,
}: {
  workspaceId: string;
  currentUserId: string;
  initialDepartments: DepartmentRow[];
  initialItems: ItemRow[];
  initialMovements: MovementRow[];
}) {
  const [departments, setDepartments] = useState(initialDepartments);
  const [items, setItems] = useState(initialItems);
  const [movements, setMovements] = useState(initialMovements);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const [deptName, setDeptName] = useState("");
  const [deptKind, setDeptKind] = useState<string>("KITCHEN");
  const [itemName, setItemName] = useState("");
  const [itemCategory, setItemCategory] = useState("");
  const [itemUnit, setItemUnit] = useState<string>("KG");
  const [itemCost, setItemCost] = useState("");
  const [itemMin, setItemMin] = useState("");
  const [moveItem, setMoveItem] = useState("");
  const [moveDept, setMoveDept] = useState("");
  const [moveToDept, setMoveToDept] = useState("");
  const [moveType, setMoveType] = useState<string>("IN");
  const [moveQty, setMoveQty] = useState("");
  const [moveReason, setMoveReason] = useState("");

  const levels = useMemo(() => computeStockLevels(movements), [movements]);
  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const deptById = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);
  const totalValueCents = useMemo(
    () =>
      levels.reduce((sum, level) => {
        const value = stockValueCents(level.quantity, itemById.get(level.itemId)?.unit_cost_cents ?? null);
        return value === null ? sum : sum + value;
      }, 0),
    [levels, itemById],
  );
  const lowCount = levels.filter((level) =>
    isLowStock(level.quantity, itemById.get(level.itemId)?.min_stock ?? 0),
  ).length;

  async function run(action: () => Promise<string | null>) {
    setErrors([]);
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setErrors(["Supabase is not configured for this environment."]);
      return;
    }
    setBusy(true);
    try {
      const error = await action();
      if (error) setErrors([error]);
    } finally {
      setBusy(false);
    }
  }

  function handleDepartment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validation = validateDepartmentInput({ name: deptName, kind: deptKind });
    if (!validation.ok) return setErrors(validation.errors);
    void run(async () => {
      const supabase = createSupabaseBrowserClient()!;
      const row = {
        id: crypto.randomUUID(),
        workspace_id: workspaceId,
        name: validation.value.name,
        kind: validation.value.kind,
        created_by: currentUserId,
        updated_by: currentUserId,
      };
      const { error } = await supabase.from("departments").insert(row);
      if (error) return "Could not create the department. Migration 0010 may not be applied yet, or your role cannot create here.";
      setDepartments((current) => [...current, { id: row.id, name: row.name, kind: row.kind }]);
      setDeptName("");
      return null;
    });
  }

  function handleItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validation = validateItemInput({
      name: itemName, category: itemCategory, sku: "", barcode: "",
      unit: itemUnit, unitCostMad: itemCost, minStock: itemMin, perishable: false,
    });
    if (!validation.ok) return setErrors(validation.errors);
    void run(async () => {
      const supabase = createSupabaseBrowserClient()!;
      const row = {
        id: crypto.randomUUID(),
        workspace_id: workspaceId,
        name: validation.value.name,
        category: validation.value.category,
        sku: validation.value.sku,
        barcode: validation.value.barcode,
        unit: validation.value.unit,
        unit_cost_cents: validation.value.unitCostCents,
        min_stock: validation.value.minStock,
        perishable: validation.value.perishable,
        created_by: currentUserId,
        updated_by: currentUserId,
      };
      const { error } = await supabase.from("inventory_items").insert(row);
      if (error) return "Could not create the item. Migration 0010 may not be applied yet, or your role cannot create here.";
      setItems((current) => [...current, row]);
      setItemName("");
      return null;
    });
  }

  function handleMovement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validation = validateMovementInput({
      itemId: moveItem, departmentId: moveDept, toDepartmentId: moveToDept,
      type: moveType, quantity: moveQty, reason: moveReason,
    });
    if (!validation.ok) return setErrors(validation.errors);
    void run(async () => {
      const supabase = createSupabaseBrowserClient()!;
      const row = {
        id: crypto.randomUUID(),
        workspace_id: workspaceId,
        item_id: validation.value.itemId,
        department_id: validation.value.departmentId,
        to_department_id: validation.value.toDepartmentId,
        type: validation.value.type,
        quantity: validation.value.quantity,
        reason: validation.value.reason || null,
        created_by: currentUserId,
      };
      const { error } = await supabase.from("stock_movements").insert(row);
      if (error) return "Could not record the movement. Migration 0010 may not be applied yet, or your role cannot record movements here.";
      setMovements((current) => [
        { ...row, created_at: new Date().toISOString() },
        ...current,
      ]);
      setMoveQty("");
      setMoveReason("");
      return null;
    });
  }

  return (
    <div style={{ display: "grid", gap: 28, marginTop: 28 }}>
      {errors.length > 0 && (
        <div role="alert" style={{ color: "var(--danger, #f97066)", lineHeight: 1.6 }}>
          {errors.map((error) => <p key={error} style={{ margin: 0 }}>{error}</p>)}
        </div>
      )}

      <section className="glass" style={{ padding: 24, display: "flex", gap: 32, flexWrap: "wrap" }}>
        <div><strong style={{ fontSize: 28 }}>{departments.length}</strong><p style={{ color: "var(--muted)", margin: 0 }}>Departments</p></div>
        <div><strong style={{ fontSize: 28 }}>{items.length}</strong><p style={{ color: "var(--muted)", margin: 0 }}>Items</p></div>
        <div><strong style={{ fontSize: 28 }}>{formatMad(totalValueCents)}</strong><p style={{ color: "var(--muted)", margin: 0 }}>Known stock value</p></div>
        <div><strong style={{ fontSize: 28, color: lowCount ? "var(--danger, #f97066)" : undefined }}>{lowCount}</strong><p style={{ color: "var(--muted)", margin: 0 }}>Low-stock lines</p></div>
      </section>

      <section>
        <h2 style={{ fontSize: 22 }}>Stock by department</h2>
        {levels.length === 0 ? (
          <p style={{ color: "var(--muted)" }}>No movements yet. Create a department and an item, then record the first IN movement.</p>
        ) : (
          <div style={{ display: "grid", gap: 12 }}>
            {levels.map((level) => {
              const item = itemById.get(level.itemId);
              const low = isLowStock(level.quantity, item?.min_stock ?? 0);
              const value = stockValueCents(level.quantity, item?.unit_cost_cents ?? null);
              return (
                <article key={`${level.itemId}:${level.departmentId}`} className="glass" style={{ padding: 18, display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
                  <div>
                    <strong>{item?.name ?? "Item"}</strong>
                    <p style={{ color: "var(--muted)", margin: "4px 0 0" }}>
                      {deptById.get(level.departmentId)?.name ?? "Department"} · {item?.category}
                      {low ? " · LOW STOCK" : ""}
                    </p>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <strong style={{ color: low ? "var(--danger, #f97066)" : undefined }}>
                      {level.quantity} {item?.unit}
                    </strong>
                    <p style={{ color: "var(--muted)", margin: "4px 0 0" }}>
                      {value === null ? "cost unknown" : formatMad(value)}
                    </p>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 16 }}>
        <form onSubmit={handleDepartment} className="glass" style={{ padding: 20, display: "grid", gap: 10 }}>
          <strong>New department</strong>
          <input style={inputStyle} value={deptName} onChange={(e) => setDeptName(e.target.value)} placeholder="Cuisine" />
          <select style={inputStyle} value={deptKind} onChange={(e) => setDeptKind(e.target.value)}>
            {DEPARTMENT_KINDS.map((kind) => <option key={kind} value={kind}>{kind}</option>)}
          </select>
          <button className="btn-gold" disabled={busy} type="submit">Create department</button>
        </form>

        <form onSubmit={handleItem} className="glass" style={{ padding: 20, display: "grid", gap: 10 }}>
          <strong>New item</strong>
          <input style={inputStyle} value={itemName} onChange={(e) => setItemName(e.target.value)} placeholder="Poulet" />
          <input style={inputStyle} value={itemCategory} onChange={(e) => setItemCategory(e.target.value)} placeholder="Category (Viandes)" />
          <select style={inputStyle} value={itemUnit} onChange={(e) => setItemUnit(e.target.value)}>
            {ITEM_UNITS.map((unit) => <option key={unit} value={unit}>{unit}</option>)}
          </select>
          <input style={inputStyle} value={itemCost} onChange={(e) => setItemCost(e.target.value)} placeholder="Unit cost MAD (optional)" inputMode="decimal" />
          <input style={inputStyle} value={itemMin} onChange={(e) => setItemMin(e.target.value)} placeholder="Minimum stock (optional)" inputMode="decimal" />
          <button className="btn-gold" disabled={busy} type="submit">Create item</button>
        </form>

        <form onSubmit={handleMovement} className="glass" style={{ padding: 20, display: "grid", gap: 10 }}>
          <strong>Record movement</strong>
          <select style={inputStyle} value={moveItem} onChange={(e) => setMoveItem(e.target.value)}>
            <option value="">Choose item</option>
            {items.map((item) => <option key={item.id} value={item.id}>{item.name} ({item.unit})</option>)}
          </select>
          <select style={inputStyle} value={moveType} onChange={(e) => setMoveType(e.target.value)}>
            {MOVEMENT_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
          </select>
          <select style={inputStyle} value={moveDept} onChange={(e) => setMoveDept(e.target.value)}>
            <option value="">From department</option>
            {departments.map((dept) => <option key={dept.id} value={dept.id}>{dept.name}</option>)}
          </select>
          {moveType === "TRANSFER" && (
            <select style={inputStyle} value={moveToDept} onChange={(e) => setMoveToDept(e.target.value)}>
              <option value="">To department</option>
              {departments.map((dept) => <option key={dept.id} value={dept.id}>{dept.name}</option>)}
            </select>
          )}
          <input style={inputStyle} value={moveQty} onChange={(e) => setMoveQty(e.target.value)} placeholder="Quantity" inputMode="decimal" />
          <input style={inputStyle} value={moveReason} onChange={(e) => setMoveReason(e.target.value)} placeholder="Reason (required for LOSS / ADJUSTMENT)" />
          <button className="btn-gold" disabled={busy} type="submit">Record movement</button>
        </form>
      </section>

      <section>
        <h2 style={{ fontSize: 22 }}>Recent movements</h2>
        {movements.length === 0 ? (
          <p style={{ color: "var(--muted)" }}>Movements are signed and immutable — corrections are new ADJUSTMENT movements with a reason.</p>
        ) : (
          <div style={{ display: "grid", gap: 8 }}>
            {movements.slice(0, 30).map((movement) => (
              <p key={movement.id} style={{ margin: 0, color: "var(--muted)", lineHeight: 1.6 }}>
                <strong style={{ color: "inherit" }}>{movement.type}</strong>{" "}
                {movement.quantity} {itemById.get(movement.item_id)?.unit} of{" "}
                {itemById.get(movement.item_id)?.name ?? "item"} ·{" "}
                {deptById.get(movement.department_id)?.name ?? "department"}
                {movement.to_department_id
                  ? ` → ${deptById.get(movement.to_department_id)?.name ?? "department"}`
                  : ""}
                {movement.reason ? ` · ${movement.reason}` : ""} ·{" "}
                {new Date(movement.created_at).toLocaleString()}
              </p>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
