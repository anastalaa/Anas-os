"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import { clearOfflineData } from "@/lib/offline/db";

export function SignOutButton() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function handleSignOut() {
    setLoading(true);
    const supabase = createSupabaseBrowserClient();
    try {
      // Queued offline work and cached snapshots leave with the user, so a
      // shared device keeps no private residue after sign-out.
      await clearOfflineData();
    } catch {
      // IndexedDB unavailable: nothing cached to clear.
    }
    if (supabase) {
      await supabase.auth.signOut();
    }
    router.replace("/login");
    router.refresh();
  }

  return (
    <button
      type="button"
      onClick={handleSignOut}
      disabled={loading}
      className="btn-glass"
    >
      {loading ? "Signing out…" : "Sign out"}
    </button>
  );
}
