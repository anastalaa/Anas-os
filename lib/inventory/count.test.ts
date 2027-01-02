import { describe, expect, it } from "vitest";
import {
  adjustmentMovementsForCount,
  buildCountLines,
  computeVariances,
  expiryAlerts,
  type ExpiryMovement,
} from "./count";

describe("physical counts", () => {
  it("builds lines from theoretical stock of one department only", () => {
    const lines = buildCountLines(
      [
        { itemId: "a", departmentId: "kitchen", quantity: 10 },
        { itemId: "b", departmentId: "bar", quantity: 3 },
      ],
      "kitchen",
    );
    expect(lines).toEqual([{ itemId: "a", theoretical: 10, counted: 10 }]);
  });

  it("variance is counted minus theoretical, valued when cost is known", () => {
    const variances = computeVariances(
      [
        { itemId: "a", theoretical: 10, counted: 8 },
        { itemId: "b", theoretical: 5, counted: 5 },
      ],
      new Map([["a", 4500], ["b", null]]),
    );
    expect(variances[0].variance).toBe(-2);
    expect(variances[0].varianceValueCents).toBe(-9000);
    expect(variances[1].varianceValueCents).toBeNull();
  });

  it("validation writes adjustments only for real variances, with reason", () => {
    const variances = computeVariances(
      [
        { itemId: "a", theoretical: 10, counted: 8 },
        { itemId: "b", theoretical: 5, counted: 5 },
        { itemId: "c", theoretical: 2, counted: 3.5 },
      ],
      new Map(),
    );
    const adjustments = adjustmentMovementsForCount(variances, "kitchen", "2027-01-02");
    expect(adjustments).toHaveLength(2);
    expect(adjustments[0].quantity).toBe(-2);
    expect(adjustments[0].reason).toContain("Physical count 2027-01-02");
    expect(adjustments[1].quantity).toBe(1.5);
  });
});

describe("expiry alerts", () => {
  const move = (partial: Partial<ExpiryMovement>): ExpiryMovement => ({
    item_id: "milk",
    department_id: "kitchen",
    to_department_id: null,
    type: "IN",
    quantity: 12,
    expiry_date: "2027-01-05",
    created_at: "2027-01-01T00:00:00Z",
    ...partial,
  });

  it("alerts inside the window, sorted most urgent first", () => {
    const alerts = expiryAlerts(
      [
        move({ item_id: "a", expiry_date: "2027-01-08" }),
        move({ item_id: "b", expiry_date: "2027-01-03" }),
        move({ item_id: "c", expiry_date: "2027-02-01" }),
        move({ item_id: "d", type: "OUT", expiry_date: "2027-01-03" }),
        move({ item_id: "e", expiry_date: null }),
      ],
      new Date("2027-01-02T12:00:00Z"),
    );
    expect(alerts.map((alert) => alert.itemId)).toEqual(["b", "a"]);
    expect(alerts[0].daysLeft).toBe(1);
  });

  it("expired batches alert with negative days", () => {
    const alerts = expiryAlerts(
      [move({ expiry_date: "2026-12-31" })],
      new Date("2027-01-02T00:00:00Z"),
    );
    expect(alerts[0].daysLeft).toBe(-2);
  });
});
