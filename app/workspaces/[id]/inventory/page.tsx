"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  InventoryBoard,
  type CountRow,
  type DepartmentRow,
  type ItemRow,
  type MovementRow,
  type ProductionRecordRow,
  type PurchaseOrderRow,
  type RecipeOptionRow,
  type SupplierRow,
} from "@/components/inventory/inventory-board";
import { ApiError, apiFetch, getToken } from "@/lib/api/client";

type Overview = {
  departments: DepartmentRow[];
  items: ItemRow[];
  movements: MovementRow[];
  counts: CountRow[];
  suppliers: SupplierRow[];
  orders: PurchaseOrderRow[];
  recipes: RecipeOptionRow[];
  productions: ProductionRecordRow[];
};

export default function WorkspaceInventoryPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const router = useRouter();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const data = await apiFetch<Overview>(`/workspaces/${id}/inventory`);
    setOverview(data);
    setVersion((current) => current + 1);
  }, [id]);

  useEffect(() => {
    if (!getToken()) {
      router.replace(`/login?next=/workspaces/${id}/inventory`);
      return;
    }
    load().catch((caught) => {
      if (caught instanceof ApiError && caught.status === 401) {
        router.replace(`/login?next=/workspaces/${id}/inventory`);
      } else {
        setError(caught instanceof Error ? caught.message : "Could not load inventory.");
      }
    });
  }, [id, load, router]);

  return (
    <main className="shell">
      <section className="shell-inner">
        <Link href="/dashboard" style={{ color: "var(--accent)", fontWeight: 700 }}>
          ← Entreprises
        </Link>
        <h1 className="display-serif" style={{ fontSize: "clamp(2.6rem, 7vw, 4.2rem)", lineHeight: 1.02, margin: "30px 0 12px" }}>
          Inventory
        </h1>
        <p style={{ color: "var(--muted)", lineHeight: 1.6, maxWidth: 760 }}>
          Each department keeps its own stock. Stock is the sum of signed,
          immutable movements — entries, consumption, transfers, losses and
          adjustments with a reason — computed by deterministic code, never
          guessed.
        </p>

        {error ? (
          <p role="alert" style={{ color: "var(--danger, #f97066)", lineHeight: 1.6 }}>
            {error}
          </p>
        ) : overview === null ? (
          <p style={{ color: "var(--muted)" }}>Chargement…</p>
        ) : (
          <InventoryBoard
            key={version}
            workspaceId={id}
            onReload={load}
            initialDepartments={overview.departments}
            initialItems={overview.items}
            initialMovements={overview.movements}
            initialCounts={overview.counts}
            initialSuppliers={overview.suppliers}
            initialOrders={overview.orders}
            initialRecipes={overview.recipes}
            initialProductions={overview.productions}
          />
        )}
      </section>
    </main>
  );
}
