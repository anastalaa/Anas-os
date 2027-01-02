import { describe, expect, it } from "vitest";
import {
  computeStockLevels,
  isLowStock,
  stockValueCents,
  validateMovementInput,
  type Movement,
} from "./stock";

const move = (partial: Partial<Movement>): Movement => ({
  item_id: "item-1",
  department_id: "kitchen",
  to_department_id: null,
  type: "IN",
  quantity: 10,
  ...partial,
});

describe("computeStockLevels", () => {
  it("sums signed movements per department", () => {
    const levels = computeStockLevels([
      move({ type: "IN", quantity: 20 }),
      move({ type: "OUT", quantity: 3.5 }),
      move({ type: "LOSS", quantity: 0.5 }),
      move({ type: "ADJUSTMENT", quantity: -1 }),
    ]);
    expect(levels).toEqual([{ itemId: "item-1", departmentId: "kitchen", quantity: 15 }]);
  });

  it("transfer moves stock between departments, total unchanged", () => {
    const levels = computeStockLevels([
      move({ department_id: "store", type: "IN", quantity: 10 }),
      move({ department_id: "store", to_department_id: "kitchen", type: "TRANSFER", quantity: 4 }),
    ]);
    const total = levels.reduce((sum, level) => sum + level.quantity, 0);
    expect(total).toBe(10);
    expect(levels.find((l) => l.departmentId === "kitchen")?.quantity).toBe(4);
    expect(levels.find((l) => l.departmentId === "store")?.quantity).toBe(6);
  });

  it("keeps departments and items separate", () => {
    const levels = computeStockLevels([
      move({ item_id: "a", department_id: "bar", quantity: 2 }),
      move({ item_id: "b", department_id: "bar", quantity: 3 }),
      move({ item_id: "a", department_id: "kitchen", quantity: 5 }),
    ]);
    expect(levels).toHaveLength(3);
  });
});

describe("control rules", () => {
  it("flags low stock only when a minimum is set", () => {
    expect(isLowStock(2, 5)).toBe(true);
    expect(isLowStock(2, 0)).toBe(false);
    expect(isLowStock(9, 5)).toBe(false);
  });

  it("unknown unit cost stays unknown, never guessed as zero", () => {
    expect(stockValueCents(10, null)).toBeNull();
    expect(stockValueCents(2.5, 4500)).toBe(11250);
  });

  it("loss and adjustment require a reason", () => {
    const base = { itemId: "i", departmentId: "d", toDepartmentId: "", quantity: "1", reason: "" };
    expect(validateMovementInput({ ...base, type: "LOSS" }).ok).toBe(false);
    expect(validateMovementInput({ ...base, type: "OUT" }).ok).toBe(true);
  });

  it("transfer to the same department is rejected", () => {
    const result = validateMovementInput({
      itemId: "i", departmentId: "d", toDepartmentId: "d",
      type: "TRANSFER", quantity: "1", reason: "",
    });
    expect(result.ok).toBe(false);
  });

  it("negative quantity only allowed for adjustment", () => {
    const base = { itemId: "i", departmentId: "d", toDepartmentId: "", quantity: "-2", reason: "count fix" };
    expect(validateMovementInput({ ...base, type: "OUT" }).ok).toBe(false);
    expect(validateMovementInput({ ...base, type: "ADJUSTMENT" }).ok).toBe(true);
  });
});
