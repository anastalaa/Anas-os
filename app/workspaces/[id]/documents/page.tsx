import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { SignOutButton } from "@/components/sign-out-button";
import {
  DocumentBoard,
  type DocumentRow,
} from "@/components/documents/document-board";
import { hasSupabaseConfig } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type RawDocument = Omit<DocumentRow, "latestVersion">;
type RawVersion = { document_id: string; version_number: number };

export default async function WorkspaceDocumentsPage({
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
  if (!user) redirect(`/login?next=/workspaces/${id}/documents`);

  const { data: workspaceData } = await supabase
    .from("workspaces")
    .select("id,name")
    .eq("id", id)
    .maybeSingle();
  const workspace = workspaceData as { id: string; name: string } | null;
  if (!workspace) notFound();

  const { data: documentData, error } = await supabase
    .from("documents")
    .select("id,name,mime_type,category,storage_path,file_size,checksum,updated_at")
    .eq("workspace_id", id)
    .is("deleted_at", null)
    .order("updated_at", { ascending: false })
    .limit(200);

  const rawDocuments = (documentData ?? []) as RawDocument[];
  const documentIds = rawDocuments.map((document) => document.id);
  const { data: versionData } = documentIds.length
    ? await supabase
        .from("document_versions")
        .select("document_id,version_number")
        .in("document_id", documentIds)
    : { data: [] };

  const latestVersionByDocument = new Map<string, number>();
  for (const version of (versionData ?? []) as RawVersion[]) {
    const current = latestVersionByDocument.get(version.document_id) ?? 0;
    if (version.version_number > current) {
      latestVersionByDocument.set(version.document_id, version.version_number);
    }
  }

  const documents: DocumentRow[] = rawDocuments.map((document) => ({
    ...document,
    latestVersion: latestVersionByDocument.get(document.id) ?? 1,
  }));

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
          Documents
        </h1>
        <p style={{ color: "var(--muted)", lineHeight: 1.6, maxWidth: 720 }}>
          Versioned files in private storage for <strong>{workspace.name}</strong>.
          Storage permissions mirror document permissions, and downloads use
          60-second signed links — there are no public file URLs.
        </p>

        {error ? (
          <p role="alert" style={{ color: "var(--danger, #f97066)", lineHeight: 1.6 }}>
            Could not load documents. If this is a new environment, apply the
            Supabase migrations first, then reload.
          </p>
        ) : (
          <DocumentBoard
            workspaceId={id}
            currentUserId={user.id}
            initialDocuments={documents}
          />
        )}
      </section>
    </main>
  );
}
