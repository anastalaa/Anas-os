import { describe, expect, it } from "vitest";
import {
  MAX_DOCUMENT_BYTES,
  documentStoragePath,
  formatFileSize,
  sanitizeFilename,
  validateDocumentFile,
} from "./document";

describe("validateDocumentFile", () => {
  const pdf = { name: "contract.pdf", size: 1024, type: "application/pdf" };

  it("accepts a PDF within the size limit", () => {
    expect(validateDocumentFile(pdf)).toEqual({
      ok: true,
      value: { name: "contract.pdf", category: "" },
    });
  });

  it("rejects HTML, SVG, executables, empty, and oversized files", () => {
    expect(validateDocumentFile({ ...pdf, name: "x.html", type: "text/html" }).ok).toBe(false);
    expect(validateDocumentFile({ ...pdf, name: "x.svg", type: "image/svg+xml" }).ok).toBe(false);
    expect(validateDocumentFile({ ...pdf, size: 0 }).ok).toBe(false);
    expect(validateDocumentFile({ ...pdf, size: MAX_DOCUMENT_BYTES + 1 }).ok).toBe(false);
  });
});

describe("storage paths", () => {
  it("sanitizes filenames", () => {
    expect(sanitizeFilename("Rapport été 2026 (final).pdf")).toBe("Rapport-ete-2026-final-.pdf");
    expect(sanitizeFilename("///")).toBe("document");
  });

  it("builds workspace-first paths so RLS can read the workspace segment", () => {
    expect(
      documentStoragePath({
        workspaceId: "11111111-1111-1111-1111-111111111111",
        documentId: "22222222-2222-2222-2222-222222222222",
        versionNumber: 3,
        filename: "menu.pdf",
      }),
    ).toBe(
      "11111111-1111-1111-1111-111111111111/22222222-2222-2222-2222-222222222222/3/menu.pdf",
    );
  });

  it("formats sizes", () => {
    expect(formatFileSize(512)).toBe("512 B");
    expect(formatFileSize(2048)).toBe("2.0 KB");
    expect(formatFileSize(3 * 1024 * 1024)).toBe("3.0 MB");
    expect(formatFileSize(null)).toBe("—");
  });
});
