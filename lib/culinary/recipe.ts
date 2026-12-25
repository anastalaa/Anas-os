export const RECIPE_CATEGORIES = [
  "STARTER",
  "MAIN",
  "DESSERT",
  "BAKERY",
  "SAUCE",
  "DRINK",
  "OTHER",
] as const;
export type RecipeCategory = (typeof RECIPE_CATEGORIES)[number];

export type Ingredient = {
  name: string;
  quantity: number;
  unit: string;
  /** Cost of one unit, in cents (1/100 MAD). Money stays integer-based. */
  unitCostCents: number;
};

export type RecipeInput = {
  title: string;
  description: string;
  category: string;
  servings: number;
  prepMinutes: number;
  cookMinutes: number;
  ingredientsText: string;
  instructions: string;
};

export type ValidRecipe = {
  title: string;
  description: string;
  category: RecipeCategory;
  servings: number;
  prepMinutes: number;
  cookMinutes: number;
  ingredients: Ingredient[];
  instructions: string;
};

/**
 * Ingredient lines, one per line:
 *   name | quantity | unit | cost per unit in MAD
 * Example: "Safran | 0.5 | g | 30"  /  "Poulet | 1.2 | kg | 45"
 * Cost is optional and defaults to 0 (unknown cost, shown honestly).
 */
export function parseIngredients(text: string): {
  ingredients: Ingredient[];
  errors: string[];
} {
  const ingredients: Ingredient[] = [];
  const errors: string[] = [];
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length > 100) {
    errors.push("A recipe can have at most 100 ingredients.");
  }

  lines.slice(0, 100).forEach((line, index) => {
    const parts = line.split("|").map((part) => part.trim());
    const [name, quantityRaw, unit, costRaw] = parts;
    const quantity = Number((quantityRaw ?? "").replace(",", "."));
    const costMad = costRaw ? Number(costRaw.replace(",", ".")) : 0;
    if (!name || name.length > 120) {
      errors.push(`Ingredient ${index + 1}: a name up to 120 characters is required.`);
      return;
    }
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 100000) {
      errors.push(`Ingredient ${index + 1} (${name}): quantity must be a positive number.`);
      return;
    }
    if (!unit || unit.length > 20) {
      errors.push(`Ingredient ${index + 1} (${name}): a unit is required (g, kg, ml, L, piece…).`);
      return;
    }
    if (!Number.isFinite(costMad) || costMad < 0 || costMad > 100000) {
      errors.push(`Ingredient ${index + 1} (${name}): cost per unit must be 0 or more.`);
      return;
    }
    ingredients.push({
      name,
      quantity,
      unit,
      unitCostCents: Math.round(costMad * 100),
    });
  });

  return { ingredients, errors };
}

export function ingredientsToText(ingredients: Ingredient[]): string {
  return ingredients
    .map(
      (item) =>
        `${item.name} | ${item.quantity} | ${item.unit} | ${(item.unitCostCents / 100).toFixed(2)}`,
    )
    .join("\n");
}

/** Deterministic costing: integer cents in, integer cents out. No AI math. */
export function totalCostCents(ingredients: Ingredient[]): number {
  return ingredients.reduce(
    (sum, item) => sum + Math.round(item.quantity * item.unitCostCents),
    0,
  );
}

export function costPerServingCents(
  ingredients: Ingredient[],
  servings: number,
): number {
  if (servings <= 0) return 0;
  return Math.round(totalCostCents(ingredients) / servings);
}

export function scaleIngredients(
  ingredients: Ingredient[],
  baseServings: number,
  targetServings: number,
): Ingredient[] {
  if (baseServings <= 0 || targetServings <= 0) return ingredients;
  const factor = targetServings / baseServings;
  return ingredients.map((item) => ({
    ...item,
    quantity: Math.round(item.quantity * factor * 1000) / 1000,
  }));
}

export function formatMad(cents: number): string {
  return `${(cents / 100).toFixed(2)} MAD`;
}

export function validateRecipeInput(
  input: RecipeInput,
): { ok: true; value: ValidRecipe } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const title = input.title.trim();
  if (title.length < 2 || title.length > 200) {
    errors.push("A title between 2 and 200 characters is required.");
  }
  if (!RECIPE_CATEGORIES.includes(input.category as RecipeCategory)) {
    errors.push("Choose a valid category.");
  }
  if (!Number.isInteger(input.servings) || input.servings < 1 || input.servings > 1000) {
    errors.push("Servings must be a whole number between 1 and 1000.");
  }
  for (const [label, value] of [
    ["Prep time", input.prepMinutes],
    ["Cook time", input.cookMinutes],
  ] as const) {
    if (!Number.isInteger(value) || value < 0 || value > 10080) {
      errors.push(`${label} must be whole minutes between 0 and 10080.`);
    }
  }
  if (input.description.trim().length > 1000) {
    errors.push("Description is limited to 1000 characters.");
  }
  if (input.instructions.trim().length > 20000) {
    errors.push("Instructions are limited to 20000 characters.");
  }
  const parsed = parseIngredients(input.ingredientsText);
  errors.push(...parsed.errors);
  if (parsed.ingredients.length === 0 && parsed.errors.length === 0) {
    errors.push("Add at least one ingredient line: name | quantity | unit | cost per unit.");
  }

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      title,
      description: input.description.trim(),
      category: input.category as RecipeCategory,
      servings: input.servings,
      prepMinutes: input.prepMinutes,
      cookMinutes: input.cookMinutes,
      ingredients: parsed.ingredients,
      instructions: input.instructions.trim(),
    },
  };
}
