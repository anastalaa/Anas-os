import { describe, expect, it } from "vitest";
import {
  costPerServingCents,
  formatMad,
  ingredientsToText,
  parseIngredients,
  scaleIngredients,
  totalCostCents,
  validateRecipeInput,
} from "./recipe";

describe("parseIngredients", () => {
  it("parses lines with MAD costs into integer cents", () => {
    const { ingredients, errors } = parseIngredients(
      "Poulet | 1.2 | kg | 45\nSafran | 0,5 | g | 30\nCitron confit | 2 | piece",
    );
    expect(errors).toEqual([]);
    expect(ingredients).toEqual([
      { name: "Poulet", quantity: 1.2, unit: "kg", unitCostCents: 4500 },
      { name: "Safran", quantity: 0.5, unit: "g", unitCostCents: 3000 },
      { name: "Citron confit", quantity: 2, unit: "piece", unitCostCents: 0 },
    ]);
  });

  it("reports bad lines instead of guessing", () => {
    const { errors } = parseIngredients("Poulet | abc | kg | 45\n| 1 | kg | 10");
    expect(errors.length).toBe(2);
  });

  it("round-trips through text", () => {
    const { ingredients } = parseIngredients("Riz | 500 | g | 0.02");
    const again = parseIngredients(ingredientsToText(ingredients));
    expect(again.ingredients).toEqual(ingredients);
  });
});

describe("deterministic costing", () => {
  const ingredients = [
    { name: "Poulet", quantity: 1.2, unit: "kg", unitCostCents: 4500 },
    { name: "Safran", quantity: 0.5, unit: "g", unitCostCents: 3000 },
  ];

  it("computes total and per-serving cost in cents", () => {
    // 1.2*4500 = 5400 ; 0.5*3000 = 1500 ; total 6900 ; /4 = 1725
    expect(totalCostCents(ingredients)).toBe(6900);
    expect(costPerServingCents(ingredients, 4)).toBe(1725);
    expect(formatMad(1725)).toBe("17.25 MAD");
  });

  it("scales quantities for a target serving count", () => {
    const scaled = scaleIngredients(ingredients, 4, 10);
    expect(scaled[0].quantity).toBe(3);
    expect(scaled[1].quantity).toBe(1.25);
    expect(totalCostCents(scaled)).toBe(17250);
  });
});

describe("validateRecipeInput", () => {
  it("accepts a complete recipe", () => {
    const result = validateRecipeInput({
      title: "Tajine poulet safran",
      description: "Classique",
      category: "MAIN",
      servings: 4,
      prepMinutes: 20,
      cookMinutes: 60,
      ingredientsText: "Poulet | 1.2 | kg | 45",
      instructions: "Mariner, puis mijoter.",
    });
    expect(result.ok).toBe(true);
  });

  it("rejects invalid servings, category, and empty ingredients", () => {
    const result = validateRecipeInput({
      title: "X",
      description: "",
      category: "NOPE",
      servings: 0,
      prepMinutes: -1,
      cookMinutes: 10,
      ingredientsText: "",
      instructions: "",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.length).toBeGreaterThanOrEqual(4);
  });
});
