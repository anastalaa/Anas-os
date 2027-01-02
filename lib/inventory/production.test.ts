import { describe, expect, it } from "vitest";
import { planProduction, productionMovements } from "./production";

const items = [
  { id: "chicken", name: "Poulet", unit: "KG", unit_cost_cents: 4000 },
  { id: "saffron", name: "Safran", unit: "G", unit_cost_cents: null },
  { id: "lemon", name: "Citron confit", unit: "PIECE", unit_cost_cents: 300 },
];

describe("planProduction", () => {
  it("scales quantities by servings and matches by normalized name", () => {
    const plan = planProduction({
      ingredients: [
        { name: "poulet", quantity: 1.2, unit: "kg", unitCostCents: 4500 },
        { name: "Citron confit", quantity: 2, unit: "piece", unitCostCents: 300 },
      ],
      recipeServings: 4,
      servingsProduced: 10,
      items,
      lastPriceByItem: new Map([["chicken", 4800]]),
    });
    expect(plan.unmatched).toHaveLength(0);
    expect(plan.lines[0].quantity).toBe(3);
    expect(plan.lines[0].theoreticalCostCents).toBe(13500);
    expect(plan.lines[0].actualCostCents).toBe(14400); // last purchase price wins
    expect(plan.lines[1].quantity).toBe(5);
    expect(plan.actualTotalCents).toBe(14400 + 1500);
  });

  it("reports unmatched ingredients instead of dropping them", () => {
    const plan = planProduction({
      ingredients: [
        { name: "Huile d'olive", quantity: 0.2, unit: "L", unitCostCents: 6000 },
        { name: "Safran", quantity: 0.5, unit: "kg", unitCostCents: 3000 },
      ],
      recipeServings: 4,
      servingsProduced: 4,
      items,
      lastPriceByItem: new Map(),
    });
    expect(plan.lines).toHaveLength(0);
    expect(plan.unmatched).toHaveLength(2);
    expect(plan.unmatched[0].reason).toContain("no inventory item");
    expect(plan.unmatched[1].reason).toContain("unit mismatch");
  });

  it("unknown real cost makes the actual total unknown, not zero", () => {
    const plan = planProduction({
      ingredients: [{ name: "Safran", quantity: 0.5, unit: "g", unitCostCents: 3000 }],
      recipeServings: 4,
      servingsProduced: 4,
      items,
      lastPriceByItem: new Map(),
    });
    expect(plan.lines[0].actualCostCents).toBeNull();
    expect(plan.actualTotalCents).toBeNull();
    expect(plan.theoreticalTotalCents).toBe(1500);
  });

  it("production movements are OUT with recipe and servings as reason", () => {
    const plan = planProduction({
      ingredients: [{ name: "Poulet", quantity: 1.2, unit: "kg", unitCostCents: 4500 }],
      recipeServings: 4,
      servingsProduced: 8,
      items,
      lastPriceByItem: new Map(),
    });
    expect(productionMovements(plan, "kitchen", "Tajine", 8)).toEqual([
      {
        item_id: "chicken",
        department_id: "kitchen",
        type: "OUT",
        quantity: 2.4,
        reason: "Production: Tajine × 8 servings",
      },
    ]);
  });
});
