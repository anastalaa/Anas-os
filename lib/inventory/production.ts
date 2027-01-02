/**
 * Operavia Inventory slice 4 — Culinary production link.
 * Producing a recipe consumes stock: ingredient quantities scale by
 * servings produced / recipe servings, matched to inventory items by
 * normalized name and unit. Unmatched ingredients are reported, never
 * silently dropped or guessed. Theoretical food cost (recipe costs) is
 * compared with actual cost (consumption valued at last purchase price,
 * falling back to the item's unit cost; unknown stays unknown).
 */

import type { Ingredient } from "@/lib/culinary/recipe";

export type MatchableItem = {
  id: string;
  name: string;
  unit: string;
  unit_cost_cents: number | null;
};

export type ConsumptionLine = {
  itemId: string;
  itemName: string;
  quantity: number;
  unit: string;
  theoreticalCostCents: number;
  actualCostCents: number | null;
};

export type ProductionPlan = {
  lines: ConsumptionLine[];
  unmatched: Array<{ name: string; quantity: number; unit: string; reason: string }>;
  theoreticalTotalCents: number;
  actualTotalCents: number | null; // null when any line's real cost is unknown
};

function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase();
}

export function planProduction(input: {
  ingredients: Ingredient[];
  recipeServings: number;
  servingsProduced: number;
  items: MatchableItem[];
  lastPriceByItem: Map<string, number | null>;
}): ProductionPlan {
  const factor =
    input.recipeServings > 0 ? input.servingsProduced / input.recipeServings : 0;
  const lines: ConsumptionLine[] = [];
  const unmatched: ProductionPlan["unmatched"] = [];

  for (const ingredient of input.ingredients) {
    const quantity = round3(ingredient.quantity * factor);
    const item = input.items.find(
      (candidate) => normalize(candidate.name) === normalize(ingredient.name),
    );
    if (!item) {
      unmatched.push({
        name: ingredient.name,
        quantity,
        unit: ingredient.unit,
        reason: "no inventory item with this name",
      });
      continue;
    }
    if (normalize(item.unit) !== normalize(ingredient.unit)) {
      unmatched.push({
        name: ingredient.name,
        quantity,
        unit: ingredient.unit,
        reason: `unit mismatch: recipe uses ${ingredient.unit}, item is stocked in ${item.unit}`,
      });
      continue;
    }
    const actualUnitCost =
      input.lastPriceByItem.get(item.id) ?? item.unit_cost_cents;
    lines.push({
      itemId: item.id,
      itemName: item.name,
      quantity,
      unit: item.unit,
      theoreticalCostCents: Math.round(quantity * ingredient.unitCostCents),
      actualCostCents:
        actualUnitCost === null ? null : Math.round(quantity * actualUnitCost),
    });
  }

  const theoreticalTotalCents = lines.reduce(
    (sum, line) => sum + line.theoreticalCostCents,
    0,
  );
  const actualTotalCents = lines.some((line) => line.actualCostCents === null)
    ? null
    : lines.reduce((sum, line) => sum + (line.actualCostCents ?? 0), 0);

  return { lines, unmatched, theoreticalTotalCents, actualTotalCents };
}

/** OUT movements written when production is recorded. */
export function productionMovements(
  plan: ProductionPlan,
  departmentId: string,
  recipeTitle: string,
  servingsProduced: number,
): Array<{
  item_id: string;
  department_id: string;
  type: "OUT";
  quantity: number;
  reason: string;
}> {
  return plan.lines.map((line) => ({
    item_id: line.itemId,
    department_id: departmentId,
    type: "OUT" as const,
    quantity: line.quantity,
    reason: `Production: ${recipeTitle} × ${servingsProduced} servings`,
  }));
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}
