export const WORKSPACE_TYPES = [
  "PERSONAL",
  "FAMILY",
  "PROFESSIONAL",
  "PROJECT",
  "SHARED",
] as const;

export type WorkspaceType = (typeof WORKSPACE_TYPES)[number];

export type WorkspaceInput = {
  name: string;
  slug: string;
  type: WorkspaceType;
  description: string;
};

export type WorkspaceValidation =
  | { ok: true; value: WorkspaceInput }
  | { ok: false; errors: string[] };

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function slugifyWorkspaceName(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 63)
    .replace(/-+$/g, "");
}

export function validateWorkspaceInput(input: {
  name: string;
  slug: string;
  type: string;
  description?: string;
}): WorkspaceValidation {
  const errors: string[] = [];
  const name = input.name.trim();
  const slug = input.slug.trim().toLowerCase();
  const description = (input.description ?? "").trim();

  if (name.length < 2 || name.length > 80) {
    errors.push("Workspace name must be between 2 and 80 characters.");
  }

  if (slug.length < 3 || slug.length > 63 || !SLUG_PATTERN.test(slug)) {
    errors.push(
      "Slug must be 3-63 characters: lowercase letters, numbers, and single hyphens between them.",
    );
  }

  if (!WORKSPACE_TYPES.includes(input.type as WorkspaceType)) {
    errors.push("Choose a valid workspace type.");
  }

  if (description.length > 500) {
    errors.push("Description must be 500 characters or fewer.");
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      name,
      slug,
      type: input.type as WorkspaceType,
      description,
    },
  };
}
