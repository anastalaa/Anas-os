import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { SignOutButton } from "@/components/sign-out-button";
import { RecipeBoard, type RecipeRow } from "@/components/culinary/recipe-board";
import { hasSupabaseConfig } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function WorkspaceCulinaryPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  if (!hasSupabaseConfig()) redirect("/dashboard");

  const { id } = await params;
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=/workspaces/${id}/culinary`);

  const { data: workspaceData } = await supabase
    .from("workspaces")
    .select("id,name")
    .eq("id", id)
    .maybeSingle();
  const workspace = workspaceData as { id: string; name: string } | null;
  if (!workspace) notFound();

  const { data: recipeData, error } = await supabase
    .from("recipes")
    .select(
      "id,title,description,category,servings,prep_minutes,cook_minutes,ingredients,instructions,updated_at",
    )
    .eq("workspace_id", id)
    .is("deleted_at", null)
    .order("updated_at", { ascending: false })
    .limit(200);

  return (
    <main style={{ minHeight: "100vh", padding: "48px 24px" }}>
      <section style={{ maxWidth: 1100, margin: "0 auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
          <Link href={`/workspaces/${id}`} style={{ color: "var(--accent)", fontWeight: 700 }}>
            ← {workspace.name}
          </Link>
          <SignOutButton />
        </div>
        <h1 style={{ fontSize: "clamp(2.2rem, 6vw, 3.6rem)", lineHeight: 1, margin: "28px 0 10px" }}>
          Culinary
        </h1>
        <p style={{ color: "var(--muted)", lineHeight: 1.6, maxWidth: 760 }}>
          Fiches techniques inside <strong>{workspace.name}</strong>, scoped by
          your role. Ingredient costs are stored as integer cents and totals
          are computed by deterministic code — scale any recipe to a new
          serving count and the cost follows exactly.
        </p>

        {error ? (
          <p role="alert" style={{ color: "var(--danger, #f97066)", lineHeight: 1.6 }}>
            Could not load recipes. If this is a new environment, apply the
            Supabase migrations (including 0009_culinary) first, then reload.
          </p>
        ) : (
          <RecipeBoard
            workspaceId={id}
            currentUserId={user.id}
            initialRecipes={(recipeData ?? []) as RecipeRow[]}
          />
        )}
      </section>
    </main>
  );
}
