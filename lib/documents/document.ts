export const DOCUMENT_BUCKET = "operavia-documents";
export const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;

export const ALLOWED_DOCUMENT_MIME_TYPES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "text/plain",
  "text/markdown",
  "text/csv",
  "application/json",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/zip",
] as const;

export function validateDocumentFile(input: {
  name: string;
  size: number;
  type: string;
  displayName?: string;
  category?: string;
}): { ok: true; value: { name: string; category: string } } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const name = (input.displayName ?? input.name).trim();
  const category = (input.category ?? "").trim();

  if (name.length < 2 || name.length > 200) {
    errors.push("Document name must be between 2 and 200 characters.");
  }
  if (category.length > 80) {
    errors.push("Category must be 80 characters or fewer.");
  }
  if (input.size <= 0) {
    errors.push("That file is empty.");
  }
  if (input.size > MAX_DOCUMENT_BYTES) {
    errors.push("Documents are limited to 25 MB for now.");
  }
  if (
    !ALLOWED_DOCUMENT_MIME_TYPES.includes(
      input.type as (typeof ALLOWED_DOCUMENT_MIME_TYPES)[number],
    )
  ) {
    errors.push(
      "That file type is not allowed. Use PDF, images, text, office documents, or zip — not HTML, SVG, scripts, or executables.",
    );
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value: { name, category } };
}

export function sanitizeFilename(filename: string): string {
  const cleaned = filename
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
  return cleaned || "document";
}

/** {workspace_id}/{document_id}/{version}/{filename} — RLS reads segment 1. */
export function documentStoragePath(input: {
  workspaceId: string;
  documentId: string;
  versionNumber: number;
  filename: string;
}): string {
  return `${input.workspaceId}/${input.documentId}/${input.versionNumber}/${sanitizeFilename(input.filename)}`;
}

export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export function formatFileSize(bytes: number | null): string {
  if (bytes === null || bytes === undefined) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
