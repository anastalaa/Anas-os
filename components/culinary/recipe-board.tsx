"use client";

import { type FormEvent, useMemo, useState } from "react";
import NumberFlow from "@number-flow/react";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import { matchesQuery } from "@/lib/ai/proposal";
import {
  RECIPE_CATEGORIES,
  costPerServingCents,
  formatMad,
  scaleIngredients,
  totalCostCents,
  validateRecipeInput,
  type Ingredient,
  type RecipeCategory,
} from "@/lib/culinary/recipe";

export type RecipeRow = {
  id: string;
  title: string;
  description: string | null;
  category: RecipeCategory;
  servings: number;
  prep_minutes: number;
  cook_minutes: number;
  ingredients: Ingredient[];
  instructions: string | null;
  updated_at: string;
};

export function RecipeBoard({
  workspaceId,
  currentUserId,
  initialRecipes,
}: {
  workspaceId: string;
  currentUserId: string;
  initialRecipes: RecipeRow[];
}) {
  const [recipes, setRecipes] = useState<RecipeRow[]>(initialRecipes);
  const [query, setQuery] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<string>("MAIN");
  const [servings, setServings] = useState("4");
  const [prepMinutes, setPrepMinutes] = useState("15");
  const [cookMinutes, setCookMinutes] = useState("30");
  const [ingredientsText, setIngredientsText] = useState(
    "Poulet | 1.2 | kg | 45\nSafran | 0.5 | g | 30\nCitron confit | 2 | piece | 3",
  );
  const [instructions, setInstructions] = useState("");
  const [scaleTargets, setScaleTargets] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const visible = useMemo(
    () =>
      recipes.filter((recipe) =>
        matchesQuery(
          query || recipe.title,
          `${recipe.title} ${recipe.category} ${recipe.description ?? ""} ${recipe.ingredients
            .map((item) => item.name)
            .join(" ")}`,
        ),
      ),
    [recipes, query],
  );

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrors([]);
    const validation = validateRecipeInput({
      title,
      description,
      category,
      servings: Number(servings),
      prepMinutes: Number(prepMinutes),
      cookMinutes: Number(cookMinutes),
      ingredientsText,
      instructions,
    });
    if (!validation.ok) {
      setErrors(validation.errors);
      return;
    }
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setErrors(["Supabase is not configured for this environment."]);
      return;
    }
    setBusy(true);
    try {
      const id = crypto.randomUUID();
      const row = {
        id,
        workspace_id: workspaceId,
        title: validation.value.title,
        description: validation.value.description || null,
        category: validation.value.category,
        servings: validation.value.servings,
        prep_minutes: validation.value.prepMinutes,
        cook_minutes: validation.value.cookMinutes,
        ingredients: validation.value.ingredients,
        instructions: validation.value.instructions || null,
        owner_id: currentUserId,
        created_by: currentUserId,
        updated_by: currentUserId,
      };
      const { error } = await supabase.from("recipes").insert(row);
      if (error) {
        setErrors([
          "Could not create the recipe. The Culinary migration (0009) may not be applied yet, or your role cannot create recipes here.",
        ]);
        return;
      }
      setRecipes((current) => [
        {
          id,
          title: row.title,
          description: row.description,
          category: row.category,
          servings: row.servings,
          prep_minutes: row.prep_minutes,
          cook_minutes: row.cook_minutes,
          ingredients: row.ingredients,
          instructions: row.instructions,
          updated_at: new Date().toISOString(),
        },
        ...current,
      ]);
      setTitle("");
      setDescription("");
      setInstructions("");
    } finally {
      setBusy(false);
    }
  }

  async function deleteRecipe(recipe: RecipeRow) {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    setBusy(true);
    setErrors([]);
    try {
      const { error } = await supabase
        .from("recipes")
        .update({ deleted_at: new Date().toISOString(), updated_by: currentUserId })
        .eq("id", recipe.id)
        .eq("workspace_id", workspaceId);
      if (error) {
        setErrors(["Could not delete the recipe. Your role may not allow editing recipes here."]);
        return;
      }
      setRecipes((current) => current.filter((item) => item.id !== recipe.id));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: "grid", gap: 24, marginTop: 24 }}>
      <form
        onSubmit={handleCreate}
        className="glass glass-panel" style={{ padding: 24, display: "grid", gap: 14 }}
      >
        <strong>New recipe</strong>
        <input
          required
          value={title}
          maxLength={200}
          placeholder="Recipe title — e.g. Tajine poulet safran"
          onChange={(event) => setTitle(event.target.value)}
          style={inputStyle}
        />
        <input
          value={description}
          maxLength={1000}
          placeholder="Description (optional)"
          onChange={(event) => setDescription(event.target.value)}
          style={inputStyle}
        />
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 12 }}>
          <label style={labelStyle}>
            <span style={labelTextStyle}>Category</span>
            <select value={category} onChange={(event) => setCategory(event.target.value)} style={inputStyle}>
              {RECIPE_CATEGORIES.map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </label>
          <label style={labelStyle}>
            <span style={labelTextStyle}>Servings</span>
            <input type="number" min={1} max={1000} value={servings} onChange={(event) => setServings(event.target.value)} style={inputStyle} />
          </label>
          <label style={labelStyle}>
            <span style={labelTextStyle}>Prep (min)</span>
            <input type="number" min={0} value={prepMinutes} onChange={(event) => setPrepMinutes(event.target.value)} style={inputStyle} />
          </label>
          <label style={labelStyle}>
            <span style={labelTextStyle}>Cook (min)</span>
            <input type="number" min={0} value={cookMinutes} onChange={(event) => setCookMinutes(event.target.value)} style={inputStyle} />
          </label>
        </div>
        <label style={labelStyle}>
          <span style={labelTextStyle}>
            Ingredients — one per line: name | quantity | unit | cost per unit (MAD)
          </span>
          <textarea
            value={ingredientsText}
            rows={6}
            onChange={(event) => setIngredientsText(event.target.value)}
            style={{ ...inputStyle, resize: "vertical", lineHeight: 1.6, fontFamily: "monospace" }}
          />
        </label>
        <textarea
          value={instructions}
          maxLength={20000}
          rows={4}
          placeholder="Instructions…"
          onChange={(event) => setInstructions(event.target.value)}
          style={{ ...inputStyle, resize: "vertical", lineHeight: 1.6 }}
        />
        {errors.length > 0 ? (
          <div role="alert" style={{ color: "var(--danger, #f97066)" }}>
            {errors.map((error) => (
              <p key={error} style={{ margin: "4px 0" }}>{error}</p>
            ))}
          </div>
        ) : null}
        <button disabled={busy} type="submit" style={buttonStyle}>
          {busy ? "Saving…" : "Create recipe"}
        </button>
        <span style={{ color: "var(--muted)", fontSize: 13 }}>
          Costs are computed by deterministic code from your unit costs — never
          estimated by AI. Ingredients without a cost count as 0.
        </span>
      </form>

      <input
        value={query}
        placeholder="Search recipes or ingredients…"
        onChange={(event) => setQuery(event.target.value)}
        style={inputStyle}
      />

      {visible.length === 0 ? (
        <p style={{ color: "var(--muted)", lineHeight: 1.6 }}>
          {recipes.length === 0
            ? "No recipes yet in this workspace. Create the first fiche technique above."
            : "No recipes match that search."}
        </p>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 16 }}>
          {visible.map((recipe) => {
            const target = Number(scaleTargets[recipe.id] ?? recipe.servings);
            const scaled =
              Number.isFinite(target) && target > 0 && target !== recipe.servings
                ? scaleIngredients(recipe.ingredients, recipe.servings, target)
                : recipe.ingredients;
            const shownServings =
              Number.isFinite(target) && target > 0 ? target : recipe.servings;
            return (
              <article
                key={recipe.id}
                className="glass glass-olive" style={{ padding: 22, display: "grid", gap: 10, alignContent: "start" }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                  <strong style={{ fontSize: 18 }}>{recipe.title}</strong>
                  <span style={{ color: "var(--accent)", fontWeight: 700, fontSize: 12 }}>{recipe.category}</span>
                </div>
                {recipe.description ? (
                  <p style={{ color: "var(--muted)", margin: 0, lineHeight: 1.6 }}>{recipe.description}</p>
                ) : null}
                <p style={{ color: "var(--muted)", fontSize: 14, margin: 0 }}>
                  {recipe.servings} servings · prep {recipe.prep_minutes} min · cook {recipe.cook_minutes} min
                </p>
                <p style={{ margin: 0, fontWeight: 700 }}>
                  Cost{" "}
                  <NumberFlow
                    value={totalCostCents(scaled) / 100}
                    format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }}
                  />{" "}
                  MAD ·{" "}
                  <NumberFlow
                    value={costPerServingCents(scaled, shownServings) / 100}
                    format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }}
                  />{" "}
                  MAD / serving
                </p>
                <ul style={{ margin: 0, paddingLeft: 18, color: "var(--muted)", lineHeight: 1.7 }}>
                  {scaled.map((item, index) => (
                    <li key={`${item.name}-${index}`}>
                      {item.name} — {item.quantity} {item.unit}
                      {item.unitCostCents > 0
                        ? ` · ${formatMad(Math.round(item.quantity * item.unitCostCents))}`
                        : " · cost unknown"}
                    </li>
                  ))}
                </ul>
                {recipe.instructions ? (
                  <p style={{ color: "var(--muted)", margin: 0, lineHeight: 1.6, whiteSpace: "pre-wrap" }}>
                    {recipe.instructions.length > 500
                      ? `${recipe.instructions.slice(0, 500)}…`
                      : recipe.instructions}
                  </p>
                ) : null}
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "end" }}>
                  <label style={labelStyle}>
                    <span style={labelTextStyle}>Scale to servings</span>
                    <input
                      type="number"
                      min={1}
                      max={1000}
                      value={scaleTargets[recipe.id] ?? String(recipe.servings)}
                      onChange={(event) =>
                        setScaleTargets((current) => ({
                          ...current,
                          [recipe.id]: event.target.value,
                        }))
                      }
                      style={{ ...inputStyle, width: 110 }}
                    />
                  </label>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm(`Delete "${recipe.title}"? It is soft-deleted and recorded in the audit log.`)) {
                        void deleteRecipe(recipe);
                      }
                    }}
                    style={{ ...secondaryButtonStyle, color: "var(--danger, #f97066)" }}
                  >
                    Delete
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

const inputStyle = {
  width: "100%",
  boxSizing: "border-box" as const,
  border: "1px solid var(--border)",
  borderRadius: 14,
  padding: "12px 14px",
  background: "rgba(10, 15, 22, 0.55)",
  color: "inherit",
};

const labelStyle = { display: "grid", gap: 6 } as const;
const labelTextStyle = { color: "var(--muted)", fontSize: 13 } as const;

const buttonStyle = {
  border: "1px solid rgba(255, 236, 196, 0.65)",
  borderRadius: 999,
  padding: "12px 20px",
  fontWeight: 700,
  cursor: "pointer",
  background: "linear-gradient(160deg, #f8d89c, #c68e46)",
  boxShadow: "0 14px 34px rgba(198, 142, 70, 0.34), inset 0 1px 0 rgba(255,255,255,0.75)",
  color: "var(--accent-foreground, #14100a)",
};

const secondaryButtonStyle = {
  border: "1px solid var(--glass-border)",
  borderRadius: 999,
  padding: "10px 16px",
  background: "rgba(255, 255, 255, 0.08)",
  boxShadow: "inset 0 1px 0 var(--glass-highlight)",
  backdropFilter: "blur(16px) saturate(150%)",
  color: "inherit",
  cursor: "pointer",
  fontWeight: 600,
};
