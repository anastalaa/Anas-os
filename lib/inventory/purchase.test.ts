import { describe, expect, it } from "vitest";
import {
  lastPurchasePriceCents,
  purchaseTotalCents,
  receptionMovements,
  validatePurchaseInput,
  validateSupplierInput,
} from "./purchase";

describe("purchases", () => {
  it("total is quantity times unit cost, in cents", () => {
    expect(
      purchaseTotalCents([
        { itemId: "a", quantity: 10, unitCostCents: 4500 },
        { itemId: "b", quantity: 2.5, unitCostCents: 1200 },
      ]),
    ).toBe(48000);
  });

  it("reception writes priced IN movements into the destination department", () => {
    const movements = receptionMovements(
      [{ itemId: "a", quantity: 10, unitCostCents: 4500 }],
      "store",
      "Atlas Foods",
    );
    expect(movements).toEqual([
      {
        item_id: "a",
        department_id: "store",
        type: "IN",
        quantity: 10,
        unit_cost_cents: 4500,
        reason: "Purchase received from Atlas Foods",
      },
    ]);
  });

  it("rejects empty orders and non-positive lines", () => {
    expect(validatePurchaseInput({ supplierId: "s", departmentId: "d", lines: [] }).ok).toBe(false);
    expect(
      validatePurchaseInput({
        supplierId: "s", departmentId: "d",
        lines: [{ itemId: "a", quantity: 0, unitCostCents: 100 }],
      }).ok,
    ).toBe(false);
  });

  it("supplier needs a real name; email validated when present", () => {
    expect(validateSupplierInput({ name: "A", phone: "", email: "" }).ok).toBe(false);
    expect(validateSupplierInput({ name: "Atlas", phone: "", email: "not-an-email" }).ok).toBe(false);
    expect(validateSupplierInput({ name: "Atlas", phone: "0600", email: "a@b.ma" }).ok).toBe(true);
  });

  it("last purchase price comes from the newest priced reception", () => {
    const price = lastPurchasePriceCents(
      [
        { item_id: "a", type: "IN", unit_cost_cents: 4000, created_at: "2027-01-01T00:00:00Z" },
        { item_id: "a", type: "IN", unit_cost_cents: 4500, created_at: "2027-01-02T00:00:00Z" },
        { item_id: "a", type: "OUT", unit_cost_cents: 9999, created_at: "2027-01-03T00:00:00Z" },
        { item_id: "b", type: "IN", unit_cost_cents: 100, created_at: "2027-01-03T00:00:00Z" },
      ],
      "a",
    );
    expect(price).toBe(4500);
    expect(lastPurchasePriceCents([], "a")).toBeNull();
  });
});
