/**
 * Operavia Inventory slice 3 — suppliers and purchases.
 * A purchase order is DRAFT -> ORDERED -> RECEIVED (or CANCELLED). Receiving
 * is the only step that touches stock: it writes one IN movement per line
 * into the destination department, carrying the real unit cost paid, so the
 * movement ledger doubles as price history. Nothing is received silently.
 */

export const PURCHASE_STATUSES = ["DRAFT", "ORDERED", "RECEIVED", "CANCELLED"] as const;
export type PurchaseStatus = (typeof PURCHASE_STATUSES)[number];

export type PurchaseLine = {
  itemId: string;
  quantity: number;
  unitCostCents: number;
};

export function purchaseTotalCents(lines: PurchaseLine[]): number {
  return lines.reduce(
    (sum, line) => sum + Math.round(line.quantity * line.unitCostCents),
    0,
  );
}

type Validation<T> = { ok: true; value: T } | { ok: false; errors: string[] };

export function validateSupplierInput(input: {
  name: string;
  phone: string;
  email: string;
}): Validation<{ name: string; phone: string | null; email: string | null }> {
  const errors: string[] = [];
  const name = input.name.trim();
  if (name.length < 2 || name.length > 160) errors.push("Supplier name must be 2–160 characters.");
  const email = input.email.trim();
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) errors.push("Supplier email looks invalid.");
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { name, phone: input.phone.trim() || null, email: email || null } };
}

export function validatePurchaseInput(input: {
  supplierId: string;
  departmentId: string;
  lines: PurchaseLine[];
}): Validation<{ supplierId: string; departmentId: string; lines: PurchaseLine[] }> {
  const errors: string[] = [];
  if (!input.supplierId) errors.push("Choose a supplier.");
  if (!input.departmentId) errors.push("Choose the destination department.");
  if (input.lines.length === 0) errors.push("Add at least one line.");
  for (const line of input.lines) {
    if (!line.itemId) errors.push("Every line needs an item.");
    if (!Number.isFinite(line.quantity) || line.quantity <= 0) errors.push("Line quantities must be positive.");
    if (!Number.isFinite(line.unitCostCents) || line.unitCostCents < 0) errors.push("Line unit costs cannot be negative.");
  }
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: input };
}

/** IN movements written when an order is received into its department. */
export function receptionMovements(
  lines: PurchaseLine[],
  departmentId: string,
  supplierName: string,
): Array<{
  item_id: string;
  department_id: string;
  type: "IN";
  quantity: number;
  unit_cost_cents: number;
  reason: string;
}> {
  return lines.map((line) => ({
    item_id: line.itemId,
    department_id: departmentId,
    type: "IN" as const,
    quantity: line.quantity,
    unit_cost_cents: line.unitCostCents,
    reason: `Purchase received from ${supplierName}`,
  }));
}

export type PricedMovement = {
  item_id: string;
  type: string;
  unit_cost_cents: number | null;
  created_at: string;
};

/** Last known purchase price per item, from priced IN movements. */
export function lastPurchasePriceCents(
  movements: PricedMovement[],
  itemId: string,
): number | null {
  const priced = movements
    .filter((m) => m.item_id === itemId && m.type === "IN" && m.unit_cost_cents !== null)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  return priced[0]?.unit_cost_cents ?? null;
}
