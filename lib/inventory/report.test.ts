import { describe, expect, it } from "vitest";
import {
  departmentReports,
  filterByPeriod,
  movementsToCsv,
  topConsumedItems,
  type ReportMovement,
} from "./report";

const move = (partial: Partial<ReportMovement>): ReportMovement => ({
  item_id: "chicken",
  department_id: "kitchen",
  to_department_id: null,
  type: "IN",
  quantity: 10,
  unit_cost_cents: null,
  created_at: "2027-01-02T00:00:00Z",
  ...partial,
});
const costs = new Map<string, number | null>([["chicken", 4500], ["saffron", null]]);

describe("departmentReports", () => {
  it("aggregates per department with transfer both sides and loss rate", () => {
    const reports = departmentReports(
      [
        move({ department_id: "store", type: "IN", quantity: 20 }),
        move({ department_id: "store", to_department_id: "kitchen", type: "TRANSFER", quantity: 12 }),
        move({ type: "OUT", quantity: 9 }),
        move({ type: "LOSS", quantity: 1 }),
        move({ type: "ADJUSTMENT", quantity: -0.5 }),
      ],
      costs,
    );
    const kitchen = reports.find((r) => r.departmentId === "kitchen")!;
    const store = reports.find((r) => r.departmentId === "store")!;
    expect(store.inQty).toBe(20);
    expect(store.transferOutQty).toBe(12);
    expect(kitchen.transferInQty).toBe(12);
    expect(kitchen.outQty).toBe(9);
    expect(kitchen.consumptionValueCents).toBe(40500);
    expect(kitchen.lossValueCents).toBe(4500);
    expect(kitchen.lossRate).toBeCloseTo(0.1);
    expect(kitchen.adjustmentQty).toBe(-0.5);
  });

  it("unknown cost makes the value unknown, not zero", () => {
    const reports = departmentReports(
      [move({ item_id: "saffron", type: "OUT", quantity: 2 })],
      costs,
    );
    expect(reports[0].consumptionValueCents).toBeNull();
  });
});

describe("period, top items, csv", () => {
  it("filters by period", () => {
    const rows = [
      move({ created_at: "2027-01-02T00:00:00Z" }),
      move({ created_at: "2026-12-01T00:00:00Z" }),
    ];
    expect(filterByPeriod(rows, 7, new Date("2027-01-02T12:00:00Z"))).toHaveLength(1);
    expect(filterByPeriod(rows, null, new Date())).toHaveLength(2);
  });

  it("top consumed ranks by quantity", () => {
    const top = topConsumedItems(
      [
        move({ type: "OUT", quantity: 3 }),
        move({ type: "OUT", quantity: 4 }),
        move({ item_id: "saffron", type: "OUT", quantity: 1 }),
        move({ type: "IN", quantity: 100 }),
      ],
      costs,
    );
    expect(top[0]).toEqual({ itemId: "chicken", quantity: 7, valueCents: 31500 });
    expect(top[1].valueCents).toBeNull();
  });

  it("csv escapes names and keeps unknown cost empty", () => {
    const csv = movementsToCsv(
      [{ ...move({ type: "LOSS", quantity: 1 }), reason: 'broken "box"' }],
      new Map([["chicken", "Poulet"]]),
      new Map([["kitchen", "Cuisine"]]),
    );
    expect(csv).toContain('"Poulet"');
    expect(csv).toContain('"broken ""box"""');
    expect(csv.split("\n")[1]).toContain(",,");
  });
});
