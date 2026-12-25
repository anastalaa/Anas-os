"use client";

import { type FormEvent, useMemo, useRef, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import {
  DOCUMENT_BUCKET,
  documentStoragePath,
  formatFileSize,
  sha256Hex,
  validateDocumentFile,
} from "@/lib/documents/document";

export type DocumentRow = {
  id: string;
  name: string;
  mime_type: string;
  category: string | null;
  storage_path: string;
  file_size: number | null;
  checksum: string | null;
  updated_at: string;
  latestVersion: number;
};

export function DocumentBoard({
  workspaceId,
  currentUserId,
  initialDocuments,
}: {
  workspaceId: string;
  currentUserId: string;
  initialDocuments: DocumentRow[];
}) {
  const [documents, setDocuments] = useState<DocumentRow[]>(initialDocuments);
  const [query, setQuery] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [category, setCategory] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const versionInputRef = useRef<HTMLInputElement>(null);
  const versionTargetRef = useRef<DocumentRow | null>(null);

  const visibleDocuments = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return documents;
    return documents.filter((document) => {
      const haystack = `${document.name} ${document.category ?? ""}`.toLowerCase();
      return words.every((word) => haystack.includes(word));
    });
  }, [documents, query]);

  async function uploadVersion(
    documentId: string,
    versionNumber: number,
    uploadFile: File,
  ): Promise<{ path: string; checksum: string } | null> {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return null;
    const path = documentStoragePath({
      workspaceId,
      documentId,
      versionNumber,
      filename: uploadFile.name,
    });
    const checksum = await sha256Hex(await uploadFile.arrayBuffer());
    const { error } = await supabase.storage
      .from(DOCUMENT_BUCKET)
      .upload(path, uploadFile, { contentType: uploadFile.type, upsert: false });
    if (error) return null;
    return { path, checksum };
  }

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrors([]);
    if (!file) {
      setErrors(["Choose a file first."]);
      return;
    }
    const validation = validateDocumentFile({
      name: file.name,
      size: file.size,
      type: file.type,
      displayName: displayName || file.name,
      category,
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

    setUploading(true);
    try {
      const documentId = crypto.randomUUID();
      const uploaded = await uploadVersion(documentId, 1, file);
      if (!uploaded) {
        setErrors([
          "Upload failed. Your role may not allow creating documents here, or the private storage bucket migration is not applied yet.",
        ]);
        return;
      }

      const { error: metadataError } = await supabase.from("documents").insert({
        id: documentId,
        workspace_id: workspaceId,
        owner_id: currentUserId,
        name: validation.value.name,
        mime_type: file.type,
        category: validation.value.category || null,
        storage_path: uploaded.path,
        file_size: file.size,
        checksum: uploaded.checksum,
        created_by: currentUserId,
        updated_by: currentUserId,
      });
      if (metadataError) {
        // Best effort: do not leave an orphaned private file behind.
        await supabase.storage.from(DOCUMENT_BUCKET).remove([uploaded.path]);
        setErrors(["Upload reached storage but document metadata was refused, so the file was removed. Check your role permissions."]);
        return;
      }

      const { error: versionError } = await supabase
        .from("document_versions")
        .insert({
          document_id: documentId,
          version_number: 1,
          storage_path: uploaded.path,
          checksum: uploaded.checksum,
          created_by: currentUserId,
        });
      if (versionError) {
        setErrors(["Document saved, but its version record could not be written. The file itself is safe."]);
      }

      setDocuments((current) => [
        {
          id: documentId,
          name: validation.value.name,
          mime_type: file.type,
          category: validation.value.category || null,
          storage_path: uploaded.path,
          file_size: file.size,
          checksum: uploaded.checksum,
          updated_at: new Date().toISOString(),
          latestVersion: 1,
        },
        ...current,
      ]);
      setFile(null);
      setDisplayName("");
      setCategory("");
    } finally {
      setUploading(false);
    }
  }

  async function handleNewVersion(uploadFile: File) {
    const target = versionTargetRef.current;
    if (!target) return;
    setErrors([]);
    const validation = validateDocumentFile({
      name: uploadFile.name,
      size: uploadFile.size,
      type: uploadFile.type,
      displayName: target.name,
    });
    if (!validation.ok) {
      setErrors(validation.errors);
      return;
    }
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;

    const nextVersion = target.latestVersion + 1;
    setBusy(target.id);
    try {
      const uploaded = await uploadVersion(target.id, nextVersion, uploadFile);
      if (!uploaded) {
        setErrors(["New version upload failed. Your role may not allow editing documents here."]);
        return;
      }
      const { error: versionError } = await supabase
        .from("document_versions")
        .insert({
          document_id: target.id,
          version_number: nextVersion,
          storage_path: uploaded.path,
          checksum: uploaded.checksum,
          created_by: currentUserId,
        });
      if (versionError) {
        await supabase.storage.from(DOCUMENT_BUCKET).remove([uploaded.path]);
        setErrors(["Could not record the new version, so the uploaded file was removed."]);
        return;
      }
      const { error: updateError } = await supabase
        .from("documents")
        .update({
          storage_path: uploaded.path,
          mime_type: uploadFile.type,
          file_size: uploadFile.size,
          checksum: uploaded.checksum,
          updated_by: currentUserId,
        })
        .eq("id", target.id)
        .eq("workspace_id", workspaceId);
      if (updateError) {
        setErrors(["Version stored, but the document pointer could not be updated."]);
        return;
      }
      setDocuments((current) =>
        current.map((document) =>
          document.id === target.id
            ? {
                ...document,
                storage_path: uploaded.path,
                mime_type: uploadFile.type,
                file_size: uploadFile.size,
                checksum: uploaded.checksum,
                updated_at: new Date().toISOString(),
                latestVersion: nextVersion,
              }
            : document,
        ),
      );
    } finally {
      setBusy(null);
      versionTargetRef.current = null;
    }
  }

  async function download(document: DocumentRow) {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    setBusy(document.id);
    setErrors([]);
    try {
      const { data, error } = await supabase.storage
        .from(DOCUMENT_BUCKET)
        .createSignedUrl(document.storage_path, 60);
      if (error || !data?.signedUrl) {
        setErrors(["Could not create a download link. Your role may not allow viewing this document."]);
        return;
      }
      window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    } finally {
      setBusy(null);
    }
  }

  async function deleteDocument(document: DocumentRow) {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    setBusy(document.id);
    setErrors([]);
    try {
      const { error } = await supabase
        .from("documents")
        .update({ deleted_at: new Date().toISOString(), updated_by: currentUserId })
        .eq("id", document.id)
        .eq("workspace_id", workspaceId);
      if (error) {
        setErrors(["Could not delete the document. Your role may not allow editing documents here."]);
        return;
      }
      setDocuments((current) => current.filter((item) => item.id !== document.id));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div style={{ display: "grid", gap: 24, marginTop: 24 }}>
      <form
        onSubmit={handleUpload}
        className="glass glass-panel" style={{ padding: 24, display: "grid", gap: 14 }}
      >
        <strong>Upload document</strong>
        <p style={{ color: "var(--muted)", lineHeight: 1.6, margin: 0 }}>
          Private storage, 25 MB max. PDF, images, text, office documents, and
          zip are allowed — HTML, SVG, scripts, and executables are not.
          Downloads use links that expire after 60 seconds.
        </p>
        <input
          type="file"
          onChange={(event) => {
            const chosen = event.target.files?.[0] ?? null;
            setFile(chosen);
            if (chosen && !displayName) setDisplayName(chosen.name);
          }}
          style={inputStyle}
        />
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 }}>
          <label style={{ display: "grid", gap: 6 }}>
            <span style={{ color: "var(--muted)", fontSize: 13 }}>Display name</span>
            <input value={displayName} maxLength={200} onChange={(event) => setDisplayName(event.target.value)} style={inputStyle} />
          </label>
          <label style={{ display: "grid", gap: 6 }}>
            <span style={{ color: "var(--muted)", fontSize: 13 }}>Category (optional)</span>
            <input value={category} maxLength={80} placeholder="Contracts, recipes, IDs…" onChange={(event) => setCategory(event.target.value)} style={inputStyle} />
          </label>
        </div>
        {errors.length > 0 ? (
          <div role="alert" style={{ color: "var(--danger, #f97066)" }}>
            {errors.map((error) => (
              <p key={error} style={{ margin: "4px 0" }}>{error}</p>
            ))}
          </div>
        ) : null}
        <button disabled={uploading || !file} type="submit" style={buttonStyle}>
          {uploading ? "Uploading…" : "Upload document"}
        </button>
      </form>

      <input
        ref={versionInputRef}
        type="file"
        hidden
        onChange={(event) => {
          const chosen = event.target.files?.[0];
          event.target.value = "";
          if (chosen) void handleNewVersion(chosen);
        }}
      />

      <input
        value={query}
        placeholder="Search documents by name or category…"
        onChange={(event) => setQuery(event.target.value)}
        style={inputStyle}
      />

      {visibleDocuments.length === 0 ? (
        <p style={{ color: "var(--muted)", lineHeight: 1.6 }}>
          {documents.length === 0
            ? "No documents yet in this workspace. Upload the first one above."
            : "No documents match that search."}
        </p>
      ) : (
        <div style={{ display: "grid", gap: 12 }}>
          {visibleDocuments.map((document) => (
            <article
              key={document.id}
              className="glass" style={{ padding: 22, display: "grid", gap: 10 }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", gap: 14, flexWrap: "wrap" }}>
                <strong style={{ fontSize: 18 }}>{document.name}</strong>
                <span style={{ color: "var(--accent)", fontWeight: 700, fontSize: 13 }}>
                  v{document.latestVersion}
                </span>
              </div>
              <p style={{ color: "var(--muted)", margin: 0, lineHeight: 1.6 }}>
                {document.category ? `${document.category} · ` : ""}
                {formatFileSize(document.file_size)} · {document.mime_type} · updated{" "}
                {document.updated_at.slice(0, 10)}
              </p>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <button type="button" disabled={busy === document.id} onClick={() => void download(document)} style={secondaryButtonStyle}>
                  Download
                </button>
                <button
                  type="button"
                  disabled={busy === document.id}
                  onClick={() => {
                    versionTargetRef.current = document;
                    versionInputRef.current?.click();
                  }}
                  style={secondaryButtonStyle}
                >
                  Upload new version
                </button>
                <button
                  type="button"
                  disabled={busy === document.id}
                  onClick={() => {
                    if (window.confirm(`Delete "${document.name}"? Metadata is soft-deleted and audited; the private file is kept for recovery until a hard purge is approved.`)) {
                      void deleteDocument(document);
                    }
                  }}
                  style={{ ...secondaryButtonStyle, color: "var(--danger, #f97066)" }}
                >
                  Delete
                </button>
              </div>
            </article>
          ))}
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
