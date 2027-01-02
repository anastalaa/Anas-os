/**
 * Operavia Inventory slice 2 — physical counts and expiry alerts.
 * A count compares theoretical stock (sum of movements) with what a person
 * physically counted. Validating a count writes one signed ADJUSTMENT
 * movement per variance, with the count as its reason: the ledger stays the
 * single source of truth and every correction is auditable.
 */

import type { Movement, StockLevel } from "./stock";

export type CountLine = {
  itemId: string;
  theoretical: number;
  counted: number;
};

export type VarianceLine = CountLine & {
  variance: number; // counted - theoretical
  varianceValueCents: number | null;
};

export function buildCountLines(
  levels: StockLevel[],
  departmentId: string,
): CountLine[] {
  return levels
    .filter((level) => level.departmentId === departmentId)
    .map((level) => ({
      itemId: level.itemId,
      theoretical: level.quantity,
      counted: level.quantity,
    }));
}

export function computeVariances(
  lines: CountLine[],
  unitCostCentsByItem: Map<string, number | null>,
): VarianceLine[] {
  return lines.map((line) => {
    const variance = round3(line.counted - line.theoretical);
    const cost = unitCostCentsByItem.get(line.itemId) ?? null;
    return {
      ...line,
      variance,
      varianceValueCents: cost === null ? null : Math.round(variance * cost),
    };
  });
}

/** Only non-zero variances become ADJUSTMENT movements on validation. */
export function adjustmentMovementsForCount(
  lines: VarianceLine[],
  departmentId: string,
  countDate: string,
): Array<{
  item_id: string;
  department_id: string;
  type: "ADJUSTMENT";
  quantity: number;
  reason: string;
}> {
  return lines
    .filter((line) => line.variance !== 0)
    .map((line) => ({
      item_id: line.itemId,
      department_id: departmentId,
      type: "ADJUSTMENT" as const,
      quantity: line.variance,
      reason: `Physical count ${countDate}: counted ${line.counted}, theoretical ${line.theoretical}`,
    }));
}

export type ExpiryMovement = Movement & {
  expiry_date: string | null;
  created_at: string;
};

export type ExpiryAlert = {
  itemId: string;
  departmentId: string;
  expiryDate: string;
  daysLeft: number;
  quantity: number;
};

/**
 * Expiry alerts from IN movements carrying an expiry date. Quantity shown is
 * the received quantity of that batch (batch-level consumption tracking is a
 * later slice), so an alert means "check this batch", never a guessed rest.
 */
export function expiryAlerts(
  movements: ExpiryMovement[],
  today: Date,
  withinDays = 7,
): ExpiryAlert[] {
  const alerts: ExpiryAlert[] = [];
  for (const movement of movements) {
    if (movement.type !== "IN" || !movement.expiry_date) continue;
    const expiry = new Date(`${movement.expiry_date}T00:00:00Z`);
    const daysLeft = Math.round(
      (expiry.getTime() - Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())) /
        86_400_000,
    );
    if (daysLeft <= withinDays) {
      alerts.push({
        itemId: movement.item_id,
        departmentId: movement.department_id,
        expiryDate: movement.expiry_date,
        daysLeft,
        quantity: movement.quantity,
      });
    }
  }
  return alerts.sort((a, b) => a.daysLeft - b.daysLeft);
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}
