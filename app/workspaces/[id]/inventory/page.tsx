import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { SignOutButton } from "@/components/sign-out-button";
import {
  InventoryBoard,
  type DepartmentRow,
  type ItemRow,
  type CountRow,
  type MovementRow,
  type ProductionRecordRow,
  type PurchaseOrderRow,
  type RecipeOptionRow,
  type SupplierRow,
} from "@/components/inventory/inventory-board";
import { hasSupabaseConfig } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function WorkspaceInventoryPage({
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
  if (!user) redirect(`/login?next=/workspaces/${id}/inventory`);

  const { data: workspaceData } = await supabase
    .from("workspaces")
    .select("id,name")
    .eq("id", id)
    .maybeSingle();
  const workspace = workspaceData as { id: string; name: string } | null;
  if (!workspace) notFound();

  const [departments, items, movements, counts, suppliers, orders, recipes, productions] = await Promise.all([
    supabase
      .from("departments")
      .select("id,name,kind")
      .eq("workspace_id", id)
      .is("deleted_at", null)
      .order("name")
      .limit(200),
    supabase
      .from("inventory_items")
      .select("id,name,category,sku,barcode,unit,unit_cost_cents,min_stock,perishable")
      .eq("workspace_id", id)
      .is("deleted_at", null)
      .order("name")
      .limit(500),
    supabase
      .from("stock_movements")
      .select("id,item_id,department_id,to_department_id,type,quantity,reason,expiry_date,unit_cost_cents,created_at")
      .eq("workspace_id", id)
      .order("created_at", { ascending: false })
      .limit(500),
    supabase
      .from("inventory_counts")
      .select("id,department_id,status,lines,note,validated_at,created_at")
      .eq("workspace_id", id)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("suppliers")
      .select("id,name,phone,email")
      .eq("workspace_id", id)
      .is("deleted_at", null)
      .order("name")
      .limit(200),
    supabase
      .from("purchase_orders")
      .select("id,supplier_id,department_id,status,lines,received_at,created_at")
      .eq("workspace_id", id)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("recipes")
      .select("id,title,servings,ingredients")
      .eq("workspace_id", id)
      .is("deleted_at", null)
      .order("title")
      .limit(200),
    supabase
      .from("production_records")
      .select("id,recipe_id,department_id,servings_produced,lines,unmatched,theoretical_cost_cents,actual_cost_cents,created_at")
      .eq("workspace_id", id)
      .order("created_at", { ascending: false })
      .limit(50),
  ]);
  const error = departments.error ?? items.error ?? movements.error ?? counts.error ?? suppliers.error ?? orders.error ?? recipes.error ?? productions.error;

  return (
    <main className="shell">
      <section className="shell-inner">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
          <Link href={`/workspaces/${id}`} style={{ color: "var(--accent)", fontWeight: 700 }}>
            ← {workspace.name}
          </Link>
          <SignOutButton />
        </div>
        <h1 className="display-serif" style={{ fontSize: "clamp(2.6rem, 7vw, 4.2rem)", lineHeight: 1.02, margin: "30px 0 12px" }}>
          Inventory
        </h1>
        <p style={{ color: "var(--muted)", lineHeight: 1.6, maxWidth: 760 }}>
          Each department of <strong>{workspace.name}</strong> keeps its own
          stock. Stock is the sum of signed, immutable movements — entries,
          consumption, transfers, losses and adjustments with a reason —
          computed by deterministic code, never guessed.
        </p>

        {error ? (
          <p role="alert" style={{ color: "var(--danger, #f97066)", lineHeight: 1.6 }}>
            Could not load inventory. If this is a new environment, apply the
            Supabase migrations (including 0010_inventory, 0011_inventory_counts and 0012_suppliers_purchases and 0013_production_records) first, then reload.
          </p>
        ) : (
          <InventoryBoard
            workspaceId={id}
            currentUserId={user.id}
            initialDepartments={(departments.data ?? []) as DepartmentRow[]}
            initialItems={(items.data ?? []) as ItemRow[]}
            initialMovements={(movements.data ?? []) as MovementRow[]}
            initialCounts={(counts.data ?? []) as CountRow[]}
            initialSuppliers={(suppliers.data ?? []) as SupplierRow[]}
            initialOrders={(orders.data ?? []) as PurchaseOrderRow[]}
            initialRecipes={(recipes.data ?? []) as RecipeOptionRow[]}
            initialProductions={(productions.data ?? []) as ProductionRecordRow[]}
          />
        )}
      </section>
    </main>
  );
}
