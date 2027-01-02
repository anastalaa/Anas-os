/**
 * Operavia Inventory — slice 1 deterministic stock logic.
 * Stock is never stored as a mutable number: it is the sum of signed,
 * immutable movements, computed here and mirrored by the SQL view
 * inventory_stock_levels (migration 0010). Code calculates, never guesses.
 */

export const DEPARTMENT_KINDS = [
  "KITCHEN",
  "PASTRY",
  "BAR",
  "SERVICE",
  "CASHIER",
  "OFFICE",
  "CENTRAL_STORE",
  "OTHER",
] as const;
export type DepartmentKind = (typeof DEPARTMENT_KINDS)[number];

export const ITEM_UNITS = ["KG", "G", "L", "ML", "PIECE", "BOX"] as const;
export type ItemUnit = (typeof ITEM_UNITS)[number];

export const MOVEMENT_TYPES = [
  "IN",
  "OUT",
  "TRANSFER",
  "ADJUSTMENT",
  "LOSS",
  "RETURN",
] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

export type Movement = {
  item_id: string;
  department_id: string;
  to_department_id: string | null;
  type: MovementType;
  quantity: number;
};

export type StockLevel = {
  itemId: string;
  departmentId: string;
  quantity: number;
};

/** Signed effect of one movement on its source department. */
export function movementDelta(movement: Movement): number {
  switch (movement.type) {
    case "IN":
      return movement.quantity;
    case "OUT":
    case "LOSS":
    case "RETURN":
    case "TRANSFER":
      return -movement.quantity;
    case "ADJUSTMENT":
      return movement.quantity; // signed by the counter
  }
}

/** Current stock per item per department, from movements only. */
export function computeStockLevels(movements: Movement[]): StockLevel[] {
  const levels = new Map<string, StockLevel>();
  const add = (itemId: string, departmentId: string, delta: number) => {
    const key = `${itemId}:${departmentId}`;
    const current = levels.get(key) ?? { itemId, departmentId, quantity: 0 };
    current.quantity = round3(current.quantity + delta);
    levels.set(key, current);
  };
  for (const movement of movements) {
    add(movement.item_id, movement.department_id, movementDelta(movement));
    if (movement.type === "TRANSFER" && movement.to_department_id) {
      add(movement.item_id, movement.to_department_id, movement.quantity);
    }
  }
  return [...levels.values()].sort(
    (a, b) =>
      a.departmentId.localeCompare(b.departmentId) ||
      a.itemId.localeCompare(b.itemId),
  );
}

export function isLowStock(quantity: number, minStock: number): boolean {
  return minStock > 0 && quantity <= minStock;
}

/** Stock value in integer cents; unknown unit cost stays unknown (null). */
export function stockValueCents(
  quantity: number,
  unitCostCents: number | null,
): number | null {
  if (unitCostCents === null) return null;
  return Math.round(quantity * unitCostCents);
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

type Validation<T> = { ok: true; value: T } | { ok: false; errors: string[] };

export function validateDepartmentInput(input: {
  name: string;
  kind: string;
}): Validation<{ name: string; kind: DepartmentKind }> {
  const errors: string[] = [];
  const name = input.name.trim();
  if (name.length < 2 || name.length > 80) errors.push("Department name must be 2–80 characters.");
  if (!DEPARTMENT_KINDS.includes(input.kind as DepartmentKind)) errors.push("Unknown department kind.");
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { name, kind: input.kind as DepartmentKind } };
}

export function validateItemInput(input: {
  name: string;
  category: string;
  sku: string;
  barcode: string;
  unit: string;
  unitCostMad: string;
  minStock: string;
  perishable: boolean;
}): Validation<{
  name: string;
  category: string;
  sku: string | null;
  barcode: string | null;
  unit: ItemUnit;
  unitCostCents: number | null;
  minStock: number;
  perishable: boolean;
}> {
  const errors: string[] = [];
  const name = input.name.trim();
  if (name.length < 2 || name.length > 160) errors.push("Item name must be 2–160 characters.");
  if (!ITEM_UNITS.includes(input.unit as ItemUnit)) errors.push("Unknown unit.");
  const cost = input.unitCostMad.trim() === "" ? null : Number(input.unitCostMad);
  if (cost !== null && (!Number.isFinite(cost) || cost < 0)) errors.push("Unit cost must be a positive amount in MAD, or empty if unknown.");
  const minStock = input.minStock.trim() === "" ? 0 : Number(input.minStock);
  if (!Number.isFinite(minStock) || minStock < 0) errors.push("Minimum stock cannot be negative.");
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      name,
      category: input.category.trim() || "General",
      sku: input.sku.trim() || null,
      barcode: input.barcode.trim() || null,
      unit: input.unit as ItemUnit,
      unitCostCents: cost === null ? null : Math.round(cost * 100),
      minStock,
      perishable: input.perishable,
    },
  };
}

export function validateMovementInput(input: {
  itemId: string;
  departmentId: string;
  toDepartmentId: string;
  type: string;
  quantity: string;
  reason: string;
}): Validation<{
  itemId: string;
  departmentId: string;
  toDepartmentId: string | null;
  type: MovementType;
  quantity: number;
  reason: string;
}> {
  const errors: string[] = [];
  if (!input.itemId) errors.push("Choose an item.");
  if (!input.departmentId) errors.push("Choose a department.");
  if (!MOVEMENT_TYPES.includes(input.type as MovementType)) errors.push("Unknown movement type.");
  const quantity = Number(input.quantity);
  if (!Number.isFinite(quantity) || quantity === 0) {
    errors.push("Quantity cannot be zero.");
  } else if (input.type !== "ADJUSTMENT" && quantity < 0) {
    errors.push("Quantity must be positive; use ADJUSTMENT for a signed correction.");
  }
  if (input.type === "TRANSFER") {
    if (!input.toDepartmentId) errors.push("Transfer needs a destination department.");
    if (input.toDepartmentId === input.departmentId) errors.push("Transfer destination must differ from the source.");
  }
  const reason = input.reason.trim();
  if ((input.type === "LOSS" || input.type === "ADJUSTMENT") && reason.length < 3) {
    errors.push("Loss and adjustment movements need a reason — control first.");
  }
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      itemId: input.itemId,
      departmentId: input.departmentId,
      toDepartmentId: input.type === "TRANSFER" ? input.toDepartmentId : null,
      type: input.type as MovementType,
      quantity: round3(quantity),
      reason,
    },
  };
}
