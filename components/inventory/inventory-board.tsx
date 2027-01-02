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
import {
  adjustmentMovementsForCount,
  buildCountLines,
  computeVariances,
  expiryAlerts,
  type CountLine,
} from "@/lib/inventory/count";
import {
  purchaseTotalCents,
  receptionMovements,
  validatePurchaseInput,
  validateSupplierInput,
  type PurchaseLine,
  type PurchaseStatus,
  lastPurchasePriceCents,
} from "@/lib/inventory/purchase";
import {
  planProduction,
  productionMovements,
  type ProductionPlan,
} from "@/lib/inventory/production";
import type { Ingredient } from "@/lib/culinary/recipe";
import {
  departmentReports,
  filterByPeriod,
  movementsToCsv,
  topConsumedItems,
} from "@/lib/inventory/report";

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
  expiry_date: string | null;
  unit_cost_cents: number | null;
  created_at: string;
};
export type RecipeOptionRow = {
  id: string;
  title: string;
  servings: number;
  ingredients: Ingredient[];
};
export type ProductionRecordRow = {
  id: string;
  recipe_id: string;
  department_id: string;
  servings_produced: number;
  lines: ProductionPlan["lines"];
  unmatched: ProductionPlan["unmatched"];
  theoretical_cost_cents: number;
  actual_cost_cents: number | null;
  created_at: string;
};
export type SupplierRow = { id: string; name: string; phone: string | null; email: string | null };
export type PurchaseOrderRow = {
  id: string;
  supplier_id: string;
  department_id: string;
  status: PurchaseStatus;
  lines: PurchaseLine[];
  received_at: string | null;
  created_at: string;
};
export type CountRow = {
  id: string;
  department_id: string;
  status: "DRAFT" | "VALIDATED";
  lines: CountLine[];
  note: string | null;
  validated_at: string | null;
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
  initialCounts,
  initialSuppliers,
  initialOrders,
  initialRecipes,
  initialProductions,
}: {
  workspaceId: string;
  currentUserId: string;
  initialDepartments: DepartmentRow[];
  initialItems: ItemRow[];
  initialMovements: MovementRow[];
  initialCounts: CountRow[];
  initialSuppliers: SupplierRow[];
  initialOrders: PurchaseOrderRow[];
  initialRecipes: RecipeOptionRow[];
  initialProductions: ProductionRecordRow[];
}) {
  const [departments, setDepartments] = useState(initialDepartments);
  const [items, setItems] = useState(initialItems);
  const [movements, setMovements] = useState(initialMovements);
  const [counts, setCounts] = useState(initialCounts);
  const [suppliers, setSuppliers] = useState(initialSuppliers);
  const [orders, setOrders] = useState(initialOrders);
  const [productions, setProductions] = useState(initialProductions);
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
  const [moveExpiry, setMoveExpiry] = useState("");
  const [countDept, setCountDept] = useState("");
  const [countLines, setCountLines] = useState<CountLine[] | null>(null);
  const [supplierName, setSupplierName] = useState("");
  const [supplierPhone, setSupplierPhone] = useState("");
  const [poSupplier, setPoSupplier] = useState("");
  const [poDept, setPoDept] = useState("");
  const [poLines, setPoLines] = useState<PurchaseLine[]>([]);
  const [poItem, setPoItem] = useState("");
  const [poQty, setPoQty] = useState("");
  const [poCost, setPoCost] = useState("");
  const [prodRecipe, setProdRecipe] = useState("");
  const [prodDept, setProdDept] = useState("");
  const [prodServings, setProdServings] = useState("");
  const [reportDays, setReportDays] = useState<string>("30");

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
  const alerts = useMemo(() => expiryAlerts(movements, new Date()), [movements]);
  const countVariances = useMemo(
    () =>
      countLines
        ? computeVariances(countLines, new Map(items.map((i) => [i.id, i.unit_cost_cents])))
        : [],
    [countLines, items],
  );
  const selectedRecipe = initialRecipes.find((r) => r.id === prodRecipe) ?? null;
  const productionPlan = useMemo(() => {
    const servings = Number(prodServings);
    if (!selectedRecipe || !Number.isFinite(servings) || servings <= 0) return null;
    return planProduction({
      ingredients: selectedRecipe.ingredients,
      recipeServings: selectedRecipe.servings,
      servingsProduced: servings,
      items,
      lastPriceByItem: new Map(items.map((i) => [i.id, lastPurchasePriceCents(movements, i.id)])),
    });
  }, [selectedRecipe, prodServings, items, movements]);
  const reportMovements = useMemo(
    () => filterByPeriod(movements, reportDays === "all" ? null : Number(reportDays), new Date()),
    [movements, reportDays],
  );
  const unitCostByItem = useMemo(
    () => new Map(items.map((i) => [i.id, lastPurchasePriceCents(movements, i.id) ?? i.unit_cost_cents])),
    [items, movements],
  );
  const reports = useMemo(
    () => departmentReports(reportMovements, unitCostByItem),
    [reportMovements, unitCostByItem],
  );
  const topConsumed = useMemo(
    () => topConsumedItems(reportMovements, unitCostByItem),
    [reportMovements, unitCostByItem],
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
        expiry_date: validation.value.type === "IN" && moveExpiry ? moveExpiry : null,
        unit_cost_cents: null,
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
      setMoveExpiry("");
      return null;
    });
  }

  function startCount() {
    if (!countDept) return setErrors(["Choose a department to count."]);
    setErrors([]);
    setCountLines(buildCountLines(levels, countDept));
  }

  function validateCount() {
    if (!countLines || !countDept) return;
    const today = new Date().toISOString().slice(0, 10);
    const adjustments = adjustmentMovementsForCount(countVariances, countDept, today);
    void run(async () => {
      const supabase = createSupabaseBrowserClient()!;
      const countId = crypto.randomUUID();
      const { error: countError } = await supabase.from("inventory_counts").insert({
        id: countId,
        workspace_id: workspaceId,
        department_id: countDept,
        status: "DRAFT",
        lines: countLines,
        counted_by: currentUserId,
        created_by: currentUserId,
        updated_by: currentUserId,
      });
      if (countError) return "Could not save the count. Migration 0011 may not be applied yet, or your role cannot count here.";
      const newMovements: MovementRow[] = [];
      for (const adjustment of adjustments) {
        const row = {
          id: crypto.randomUUID(),
          workspace_id: workspaceId,
          ...adjustment,
          to_department_id: null,
          expiry_date: null,
          unit_cost_cents: null,
          created_by: currentUserId,
        };
        const { error } = await supabase.from("stock_movements").insert(row);
        if (error) return "Count saved as draft, but an adjustment movement failed. Check your role, then retry validation from the draft.";
        newMovements.push({ ...row, created_at: new Date().toISOString() });
      }
      const { error: validateError } = await supabase
        .from("inventory_counts")
        .update({
          status: "VALIDATED",
          validated_by: currentUserId,
          validated_at: new Date().toISOString(),
          updated_by: currentUserId,
        })
        .eq("id", countId);
      if (validateError) return "Adjustments recorded, but marking the count validated failed (EDIT permission needed).";
      setMovements((current) => [...newMovements, ...current]);
      setCounts((current) => [
        {
          id: countId, department_id: countDept, status: "VALIDATED",
          lines: countLines, note: null,
          validated_at: new Date().toISOString(), created_at: new Date().toISOString(),
        },
        ...current,
      ]);
      setCountLines(null);
      return null;
    });
  }

  function handleSupplier(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validation = validateSupplierInput({ name: supplierName, phone: supplierPhone, email: "" });
    if (!validation.ok) return setErrors(validation.errors);
    void run(async () => {
      const supabase = createSupabaseBrowserClient()!;
      const row = {
        id: crypto.randomUUID(), workspace_id: workspaceId,
        name: validation.value.name, phone: validation.value.phone, email: validation.value.email,
        created_by: currentUserId, updated_by: currentUserId,
      };
      const { error } = await supabase.from("suppliers").insert(row);
      if (error) return "Could not create the supplier. Migration 0012 may not be applied yet, or your role cannot create suppliers here.";
      setSuppliers((current) => [...current, { id: row.id, name: row.name, phone: row.phone, email: row.email }]);
      setSupplierName(""); setSupplierPhone("");
      return null;
    });
  }

  function addPoLine() {
    const quantity = Number(poQty);
    const costMad = Number(poCost);
    if (!poItem || !Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(costMad) || costMad < 0) {
      return setErrors(["A purchase line needs an item, a positive quantity and a unit cost in MAD."]);
    }
    setErrors([]);
    setPoLines((current) => [...current, { itemId: poItem, quantity, unitCostCents: Math.round(costMad * 100) }]);
    setPoQty(""); setPoCost("");
  }

  function handleOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validation = validatePurchaseInput({ supplierId: poSupplier, departmentId: poDept, lines: poLines });
    if (!validation.ok) return setErrors(validation.errors);
    void run(async () => {
      const supabase = createSupabaseBrowserClient()!;
      const row = {
        id: crypto.randomUUID(), workspace_id: workspaceId,
        supplier_id: validation.value.supplierId,
        department_id: validation.value.departmentId,
        status: "ORDERED" as PurchaseStatus,
        lines: validation.value.lines,
        created_by: currentUserId, updated_by: currentUserId,
      };
      const { error } = await supabase.from("purchase_orders").insert(row);
      if (error) return "Could not create the purchase order. Migration 0012 may not be applied yet, or your role cannot purchase here.";
      setOrders((current) => [{ ...row, received_at: null, created_at: new Date().toISOString() }, ...current]);
      setPoLines([]);
      return null;
    });
  }

  function receiveOrder(order: PurchaseOrderRow) {
    const supplier = suppliers.find((s) => s.id === order.supplier_id);
    void run(async () => {
      const supabase = createSupabaseBrowserClient()!;
      const newMovements: MovementRow[] = [];
      for (const movement of receptionMovements(order.lines, order.department_id, supplier?.name ?? "supplier")) {
        const row = {
          id: crypto.randomUUID(), workspace_id: workspaceId, ...movement,
          to_department_id: null, expiry_date: null, created_by: currentUserId,
        };
        const { error } = await supabase.from("stock_movements").insert(row);
        if (error) return "Reception stopped: a stock movement failed. The order stays ORDERED; check your role before retrying to avoid double reception.";
        newMovements.push({ ...row, created_at: new Date().toISOString() });
      }
      const { error } = await supabase
        .from("purchase_orders")
        .update({ status: "RECEIVED", received_by: currentUserId, received_at: new Date().toISOString(), updated_by: currentUserId })
        .eq("id", order.id);
      if (error) return "Stock received, but marking the order RECEIVED failed (EDIT permission needed). Do not receive it again.";
      setMovements((current) => [...newMovements, ...current]);
      setOrders((current) => current.map((o) => (o.id === order.id ? { ...o, status: "RECEIVED" as PurchaseStatus, received_at: new Date().toISOString() } : o)));
      return null;
    });
  }

  function cancelOrder(order: PurchaseOrderRow) {
    void run(async () => {
      const supabase = createSupabaseBrowserClient()!;
      const { error } = await supabase
        .from("purchase_orders")
        .update({ status: "CANCELLED", updated_by: currentUserId })
        .eq("id", order.id);
      if (error) return "Could not cancel the order (EDIT permission needed).";
      setOrders((current) => current.map((o) => (o.id === order.id ? { ...o, status: "CANCELLED" as PurchaseStatus } : o)));
      return null;
    });
  }

  function recordProduction() {
    if (!selectedRecipe || !productionPlan) return;
    if (!prodDept) return setErrors(["Choose the department producing this recipe."]);
    const servings = Number(prodServings);
    void run(async () => {
      const supabase = createSupabaseBrowserClient()!;
      const newMovements: MovementRow[] = [];
      for (const movement of productionMovements(productionPlan, prodDept, selectedRecipe.title, servings)) {
        const row = {
          id: crypto.randomUUID(), workspace_id: workspaceId, ...movement,
          to_department_id: null, expiry_date: null, unit_cost_cents: null,
          created_by: currentUserId,
        };
        const { error } = await supabase.from("stock_movements").insert(row);
        if (error) return "Production stopped: a consumption movement failed. Check your role before retrying to avoid double consumption.";
        newMovements.push({ ...row, created_at: new Date().toISOString() });
      }
      const record = {
        id: crypto.randomUUID(), workspace_id: workspaceId,
        recipe_id: selectedRecipe.id, department_id: prodDept,
        servings_produced: servings,
        lines: productionPlan.lines, unmatched: productionPlan.unmatched,
        theoretical_cost_cents: productionPlan.theoreticalTotalCents,
        actual_cost_cents: productionPlan.actualTotalCents,
        created_by: currentUserId,
      };
      const { error } = await supabase.from("production_records").insert(record);
      if (error) return "Consumption recorded, but saving the production record failed (migration 0013?). Do not record it again.";
      setMovements((current) => [...newMovements, ...current]);
      setProductions((current) => [{ ...record, created_at: new Date().toISOString() }, ...current]);
      setProdServings("");
      return null;
    });
  }

  function downloadCsv() {
    const csv = movementsToCsv(
      reportMovements,
      new Map(items.map((i) => [i.id, i.name])),
      new Map(departments.map((d) => [d.id, d.name])),
    );
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `operavia-movements-${reportDays === "all" ? "all" : `${reportDays}d`}.csv`;
    link.click();
    URL.revokeObjectURL(url);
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
          {moveType === "IN" && (
            <label style={{ color: "var(--muted)", fontSize: 14 }}>
              Expiry date (perishable batches)
              <input style={inputStyle} type="date" value={moveExpiry} onChange={(e) => setMoveExpiry(e.target.value)} />
            </label>
          )}
          <button className="btn-gold" disabled={busy} type="submit">Record movement</button>
        </form>
      </section>

      {alerts.length > 0 && (
        <section>
          <h2 style={{ fontSize: 22 }}>Expiry alerts</h2>
          <div style={{ display: "grid", gap: 8 }}>
            {alerts.map((alert, index) => (
              <p key={index} style={{ margin: 0, color: "var(--danger, #f97066)", lineHeight: 1.6 }}>
                {itemById.get(alert.itemId)?.name ?? "Item"} · {deptById.get(alert.departmentId)?.name ?? "department"} ·
                batch of {alert.quantity} {itemById.get(alert.itemId)?.unit} expires {alert.expiryDate}
                {alert.daysLeft < 0 ? ` (expired ${-alert.daysLeft}d ago)` : ` (in ${alert.daysLeft}d)`} — check this batch.
              </p>
            ))}
          </div>
        </section>
      )}

      <section className="glass" style={{ padding: 24, display: "grid", gap: 14 }}>
        <h2 style={{ fontSize: 22, margin: 0 }}>Physical count</h2>
        <p style={{ color: "var(--muted)", margin: 0, lineHeight: 1.6 }}>
          Count what is really on the shelf. Validating writes one signed
          ADJUSTMENT movement per variance, with this count as its reason —
          stock is never edited silently.
        </p>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <select style={{ ...inputStyle, width: "auto", minWidth: 220 }} value={countDept} onChange={(e) => { setCountDept(e.target.value); setCountLines(null); }}>
            <option value="">Choose department</option>
            {departments.map((dept) => <option key={dept.id} value={dept.id}>{dept.name}</option>)}
          </select>
          <button className="btn-gold" type="button" disabled={busy || !countDept} onClick={startCount}>Start count</button>
        </div>
        {countLines !== null && (
          countLines.length === 0 ? (
            <p style={{ color: "var(--muted)", margin: 0 }}>No stock lines in this department yet — nothing to count.</p>
          ) : (
            <div style={{ display: "grid", gap: 10 }}>
              {countVariances.map((line, index) => (
                <div key={line.itemId} style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                  <strong style={{ minWidth: 160 }}>{itemById.get(line.itemId)?.name ?? "Item"}</strong>
                  <span style={{ color: "var(--muted)" }}>theoretical {line.theoretical} {itemById.get(line.itemId)?.unit}</span>
                  <input
                    style={{ ...inputStyle, width: 120 }}
                    inputMode="decimal"
                    aria-label={`Counted quantity for ${itemById.get(line.itemId)?.name ?? "item"}`}
                    value={String(line.counted)}
                    onChange={(e) => {
                      const value = Number(e.target.value);
                      setCountLines((current) =>
                        current?.map((l, i) => (i === index ? { ...l, counted: Number.isFinite(value) ? value : 0 } : l)) ?? current,
                      );
                    }}
                  />
                  <span style={{ color: line.variance === 0 ? "var(--muted)" : "var(--danger, #f97066)", fontWeight: 700 }}>
                    {line.variance === 0
                      ? "exact"
                      : `${line.variance > 0 ? "+" : ""}${line.variance}${line.varianceValueCents !== null ? ` (${formatMad(line.varianceValueCents)})` : ""}`}
                  </span>
                </div>
              ))}
              <button className="btn-gold" type="button" disabled={busy} onClick={validateCount}>
                Validate count and record adjustments
              </button>
            </div>
          )
        )}
        {counts.length > 0 && (
          <div style={{ display: "grid", gap: 6 }}>
            {counts.slice(0, 10).map((count) => (
              <p key={count.id} style={{ margin: 0, color: "var(--muted)", lineHeight: 1.6 }}>
                {deptById.get(count.department_id)?.name ?? "Department"} · {count.status} · {count.lines.length} lines ·{" "}
                {new Date(count.created_at).toLocaleString()}
              </p>
            ))}
          </div>
        )}
      </section>

      <section className="glass" style={{ padding: 24, display: "grid", gap: 16 }}>
        <h2 style={{ fontSize: 22, margin: 0 }}>Suppliers & purchases</h2>
        <p style={{ color: "var(--muted)", margin: 0, lineHeight: 1.6 }}>
          Receiving an order is the only step that touches stock: one priced
          IN movement per line into the destination department. Those priced
          movements are your price history.
        </p>
        <form onSubmit={handleSupplier} style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <input style={{ ...inputStyle, width: "auto", flex: "1 1 200px" }} value={supplierName} onChange={(e) => setSupplierName(e.target.value)} placeholder="Supplier name" />
          <input style={{ ...inputStyle, width: "auto", flex: "1 1 160px" }} value={supplierPhone} onChange={(e) => setSupplierPhone(e.target.value)} placeholder="Phone (optional)" />
          <button className="btn-gold" disabled={busy} type="submit">Add supplier</button>
        </form>
        {suppliers.length > 0 && (
          <p style={{ color: "var(--muted)", margin: 0 }}>
            {suppliers.map((s) => s.name).join(" · ")}
          </p>
        )}
        <form onSubmit={handleOrder} style={{ display: "grid", gap: 10 }}>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <select style={{ ...inputStyle, width: "auto", flex: "1 1 200px" }} value={poSupplier} onChange={(e) => setPoSupplier(e.target.value)}>
              <option value="">Choose supplier</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <select style={{ ...inputStyle, width: "auto", flex: "1 1 200px" }} value={poDept} onChange={(e) => setPoDept(e.target.value)}>
              <option value="">Destination department</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <select style={{ ...inputStyle, width: "auto", flex: "1 1 200px" }} value={poItem} onChange={(e) => setPoItem(e.target.value)}>
              <option value="">Choose item</option>
              {items.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>)}
            </select>
            <input style={{ ...inputStyle, width: 120 }} value={poQty} onChange={(e) => setPoQty(e.target.value)} placeholder="Qty" inputMode="decimal" />
            <input style={{ ...inputStyle, width: 160 }} value={poCost} onChange={(e) => setPoCost(e.target.value)} placeholder="Unit cost MAD" inputMode="decimal" />
            <button className="btn-gold" type="button" disabled={busy} onClick={addPoLine}>Add line</button>
          </div>
          {poLines.length > 0 && (
            <div style={{ display: "grid", gap: 6 }}>
              {poLines.map((line, index) => (
                <p key={index} style={{ margin: 0, color: "var(--muted)" }}>
                  {itemById.get(line.itemId)?.name ?? "Item"} · {line.quantity} × {formatMad(line.unitCostCents)} ={" "}
                  {formatMad(Math.round(line.quantity * line.unitCostCents))}
                </p>
              ))}
              <strong>Total {formatMad(purchaseTotalCents(poLines))}</strong>
            </div>
          )}
          <button className="btn-gold" disabled={busy || poLines.length === 0} type="submit">Place order</button>
        </form>
        {orders.length > 0 && (
          <div style={{ display: "grid", gap: 10 }}>
            {orders.slice(0, 20).map((order) => (
              <article key={order.id} style={{ display: "flex", justifyContent: "space-between", gap: 14, flexWrap: "wrap", alignItems: "center" }}>
                <div>
                  <strong>{suppliers.find((s) => s.id === order.supplier_id)?.name ?? "Supplier"}</strong>
                  <p style={{ color: "var(--muted)", margin: "4px 0 0" }}>
                    {order.status} · {deptById.get(order.department_id)?.name ?? "department"} · {order.lines.length} lines ·{" "}
                    {formatMad(purchaseTotalCents(order.lines))} · {new Date(order.created_at).toLocaleDateString()}
                  </p>
                </div>
                {order.status === "ORDERED" && (
                  <div style={{ display: "flex", gap: 8 }}>
                    <button className="btn-gold" type="button" disabled={busy} onClick={() => receiveOrder(order)}>Receive into stock</button>
                    <button type="button" disabled={busy} onClick={() => cancelOrder(order)} style={{ background: "none", border: "none", color: "var(--danger, #f97066)", cursor: "pointer", fontWeight: 700 }}>Cancel</button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="glass" style={{ padding: 24, display: "grid", gap: 14 }}>
        <h2 style={{ fontSize: 22, margin: 0 }}>Production (Culinary link)</h2>
        <p style={{ color: "var(--muted)", margin: 0, lineHeight: 1.6 }}>
          Producing a recipe consumes stock from the department, scaled by
          servings. Ingredients match inventory items by name and unit;
          unmatched ones are shown, never guessed. Food cost theoretical
          (recipe) vs actual (last purchase price) is recorded each time.
        </p>
        {initialRecipes.length === 0 ? (
          <p style={{ color: "var(--muted)", margin: 0 }}>No recipes yet — create one in Culinary, with ingredient names matching your inventory items.</p>
        ) : (
          <>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <select style={{ ...inputStyle, width: "auto", flex: "1 1 200px" }} value={prodRecipe} onChange={(e) => setProdRecipe(e.target.value)}>
                <option value="">Choose recipe</option>
                {initialRecipes.map((r) => <option key={r.id} value={r.id}>{r.title} ({r.servings} servings)</option>)}
              </select>
              <select style={{ ...inputStyle, width: "auto", flex: "1 1 200px" }} value={prodDept} onChange={(e) => setProdDept(e.target.value)}>
                <option value="">Producing department</option>
                {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
              <input style={{ ...inputStyle, width: 160 }} value={prodServings} onChange={(e) => setProdServings(e.target.value)} placeholder="Servings produced" inputMode="numeric" />
            </div>
            {productionPlan && (
              <div style={{ display: "grid", gap: 6 }}>
                {productionPlan.lines.map((line) => (
                  <p key={line.itemId} style={{ margin: 0, color: "var(--muted)" }}>
                    −{line.quantity} {line.unit} {line.itemName} · theoretical {formatMad(line.theoreticalCostCents)} · actual{" "}
                    {line.actualCostCents === null ? "unknown" : formatMad(line.actualCostCents)}
                  </p>
                ))}
                {productionPlan.unmatched.map((entry, index) => (
                  <p key={index} style={{ margin: 0, color: "var(--danger, #f97066)" }}>
                    Not consumed: {entry.quantity} {entry.unit} {entry.name} — {entry.reason}. Create or rename the item to link it.
                  </p>
                ))}
                <strong>
                  Food cost — theoretical {formatMad(productionPlan.theoreticalTotalCents)} · actual{" "}
                  {productionPlan.actualTotalCents === null ? "unknown (a real price is missing)" : formatMad(productionPlan.actualTotalCents)}
                </strong>
                <button className="btn-gold" type="button" disabled={busy || productionPlan.lines.length === 0} onClick={recordProduction}>
                  Record production and consume stock
                </button>
              </div>
            )}
          </>
        )}
        {productions.length > 0 && (
          <div style={{ display: "grid", gap: 6 }}>
            {productions.slice(0, 10).map((record) => (
              <p key={record.id} style={{ margin: 0, color: "var(--muted)", lineHeight: 1.6 }}>
                {initialRecipes.find((r) => r.id === record.recipe_id)?.title ?? "Recipe"} × {record.servings_produced} ·{" "}
                {deptById.get(record.department_id)?.name ?? "department"} · theoretical {formatMad(record.theoretical_cost_cents)} · actual{" "}
                {record.actual_cost_cents === null ? "unknown" : formatMad(record.actual_cost_cents)}
                {record.unmatched.length ? ` · ${record.unmatched.length} unmatched` : ""} ·{" "}
                {new Date(record.created_at).toLocaleString()}
              </p>
            ))}
          </div>
        )}
      </section>

      <section className="glass" style={{ padding: 24, display: "grid", gap: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
          <h2 style={{ fontSize: 22, margin: 0 }}>Reports & optimization</h2>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {[
              { value: "7", label: "7 days" },
              { value: "30", label: "30 days" },
              { value: "90", label: "90 days" },
              { value: "all", label: "All" },
            ].map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => setReportDays(option.value)}
                style={{
                  padding: "8px 14px", borderRadius: 999, cursor: "pointer", fontWeight: 700,
                  border: "1px solid var(--border, rgba(255,255,255,0.25))",
                  background: reportDays === option.value ? "var(--accent, #c9a227)" : "transparent",
                  color: reportDays === option.value ? "#14100a" : "inherit",
                }}
              >
                {option.label}
              </button>
            ))}
            <button className="btn-gold" type="button" onClick={downloadCsv}>Export CSV</button>
          </div>
        </div>
        {reports.length === 0 ? (
          <p style={{ color: "var(--muted)", margin: 0 }}>No movements in this period yet.</p>
        ) : (
          <div style={{ display: "grid", gap: 10 }}>
            {reports.map((report) => (
              <article key={report.departmentId} style={{ display: "grid", gap: 4 }}>
                <strong>{deptById.get(report.departmentId)?.name ?? "Department"}</strong>
                <p style={{ color: "var(--muted)", margin: 0, lineHeight: 1.6 }}>
                  In {report.inQty} · consumed {report.outQty} (
                  {report.consumptionValueCents === null ? "value unknown" : formatMad(report.consumptionValueCents)}) ·
                  losses {report.lossQty} (
                  {report.lossValueCents === null ? "value unknown" : formatMad(report.lossValueCents)}
                  {report.lossRate !== null ? `, ${(report.lossRate * 100).toFixed(1)}% of outflow` : ""}) ·
                  transfers in {report.transferInQty} / out {report.transferOutQty} ·
                  adjustments {report.adjustmentQty}
                </p>
              </article>
            ))}
          </div>
        )}
        {topConsumed.length > 0 && (
          <div style={{ display: "grid", gap: 6 }}>
            <strong>Most consumed</strong>
            {topConsumed.map((entry) => (
              <p key={entry.itemId} style={{ margin: 0, color: "var(--muted)" }}>
                {itemById.get(entry.itemId)?.name ?? "Item"} · {entry.quantity} {itemById.get(entry.itemId)?.unit} ·{" "}
                {entry.valueCents === null ? "value unknown" : formatMad(entry.valueCents)}
              </p>
            ))}
          </div>
        )}
        <p style={{ color: "var(--muted)", margin: 0, lineHeight: 1.6 }}>
          Values use the last purchase price per item (fallback item cost);
          where no real price exists the value stays unknown. Watch the loss
          rate per department — it is where margin leaks.
        </p>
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
