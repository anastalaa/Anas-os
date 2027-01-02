/**
 * Operavia Inventory slice 5 — reports and optimization.
 * Everything is computed from the movement ledger for a chosen period:
 * entries, consumption, losses, transfers and adjustments per department,
 * valued at last purchase price (fallback item cost, unknown stays
 * unknown), loss rate, most-consumed items, and a CSV export. Read-only:
 * reports never write stock.
 */

import type { MovementType } from "./stock";

export type ReportMovement = {
  item_id: string;
  department_id: string;
  to_department_id: string | null;
  type: MovementType;
  quantity: number;
  unit_cost_cents: number | null;
  created_at: string;
};

export type DepartmentReport = {
  departmentId: string;
  inQty: number;
  outQty: number;
  lossQty: number;
  transferInQty: number;
  transferOutQty: number;
  adjustmentQty: number;
  consumptionValueCents: number | null;
  lossValueCents: number | null;
  /** losses / (consumption + losses), 0..1, null when nothing left the shelf */
  lossRate: number | null;
};

export function filterByPeriod<T extends { created_at: string }>(
  rows: T[],
  days: number | null,
  now: Date,
): T[] {
  if (days === null) return rows;
  const cutoff = now.getTime() - days * 86_400_000;
  return rows.filter((row) => new Date(row.created_at).getTime() >= cutoff);
}

function valueOf(
  movement: ReportMovement,
  unitCostByItem: Map<string, number | null>,
): number | null {
  const cost = movement.unit_cost_cents ?? unitCostByItem.get(movement.item_id) ?? null;
  return cost === null ? null : Math.round(Math.abs(movement.quantity) * cost);
}

export function departmentReports(
  movements: ReportMovement[],
  unitCostByItem: Map<string, number | null>,
): DepartmentReport[] {
  const byDepartment = new Map<string, DepartmentReport>();
  const ensure = (departmentId: string) => {
    let report = byDepartment.get(departmentId);
    if (!report) {
      report = {
        departmentId,
        inQty: 0, outQty: 0, lossQty: 0,
        transferInQty: 0, transferOutQty: 0, adjustmentQty: 0,
        consumptionValueCents: 0, lossValueCents: 0, lossRate: null,
      };
      byDepartment.set(departmentId, report);
    }
    return report;
  };
  const addValue = (
    report: DepartmentReport,
    field: "consumptionValueCents" | "lossValueCents",
    movement: ReportMovement,
  ) => {
    const value = valueOf(movement, unitCostByItem);
    if (value === null) report[field] = null;
    else if (report[field] !== null) report[field] = (report[field] as number) + value;
  };

  for (const movement of movements) {
    const report = ensure(movement.department_id);
    switch (movement.type) {
      case "IN":
        report.inQty = round3(report.inQty + movement.quantity);
        break;
      case "OUT":
        report.outQty = round3(report.outQty + movement.quantity);
        addValue(report, "consumptionValueCents", movement);
        break;
      case "LOSS":
        report.lossQty = round3(report.lossQty + movement.quantity);
        addValue(report, "lossValueCents", movement);
        break;
      case "RETURN":
        report.outQty = round3(report.outQty + movement.quantity);
        break;
      case "TRANSFER":
        report.transferOutQty = round3(report.transferOutQty + movement.quantity);
        if (movement.to_department_id) {
          const target = ensure(movement.to_department_id);
          target.transferInQty = round3(target.transferInQty + movement.quantity);
        }
        break;
      case "ADJUSTMENT":
        report.adjustmentQty = round3(report.adjustmentQty + movement.quantity);
        break;
    }
  }

  for (const report of byDepartment.values()) {
    const denominator = report.outQty + report.lossQty;
    report.lossRate = denominator > 0 ? report.lossQty / denominator : null;
  }
  return [...byDepartment.values()].sort((a, b) =>
    a.departmentId.localeCompare(b.departmentId),
  );
}

export type ConsumedItem = {
  itemId: string;
  quantity: number;
  valueCents: number | null;
};

export function topConsumedItems(
  movements: ReportMovement[],
  unitCostByItem: Map<string, number | null>,
  limit = 10,
): ConsumedItem[] {
  const byItem = new Map<string, ConsumedItem>();
  for (const movement of movements) {
    if (movement.type !== "OUT") continue;
    const entry = byItem.get(movement.item_id) ?? {
      itemId: movement.item_id,
      quantity: 0,
      valueCents: 0,
    };
    entry.quantity = round3(entry.quantity + movement.quantity);
    const value = valueOf(movement, unitCostByItem);
    if (value === null) entry.valueCents = null;
    else if (entry.valueCents !== null) entry.valueCents += value;
    byItem.set(movement.item_id, entry);
  }
  return [...byItem.values()]
    .sort((a, b) => b.quantity - a.quantity)
    .slice(0, limit);
}

export function movementsToCsv(
  movements: Array<ReportMovement & { reason?: string | null }>,
  itemNameById: Map<string, string>,
  departmentNameById: Map<string, string>,
): string {
  const escape = (value: string) => `"${value.replace(/"/g, '""')}"`;
  const rows = [
    "date,type,item,department,to_department,quantity,unit_cost_mad,reason",
    ...movements.map((movement) =>
      [
        movement.created_at,
        movement.type,
        escape(itemNameById.get(movement.item_id) ?? movement.item_id),
        escape(departmentNameById.get(movement.department_id) ?? movement.department_id),
        escape(
          movement.to_department_id
            ? (departmentNameById.get(movement.to_department_id) ?? movement.to_department_id)
            : "",
        ),
        String(movement.quantity),
        movement.unit_cost_cents === null
          ? ""
          : (movement.unit_cost_cents / 100).toFixed(2),
        escape(movement.reason ?? ""),
      ].join(","),
    ),
  ];
  return rows.join("\n");
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}
