export const INVITE_ROLES = [
  "ADMIN",
  "MANAGER",
  "MEMBER",
  "COLLABORATOR",
  "VIEWER",
] as const;
export type InviteRole = (typeof INVITE_ROLES)[number];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateInvitationInput(input: {
  email: string;
  role: string;
  inviterIsOwner: boolean;
}): { ok: true; value: { email: string; role: InviteRole } } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const email = input.email.trim().toLowerCase();

  if (!EMAIL_PATTERN.test(email) || email.length > 254) {
    errors.push("Enter a valid email address.");
  }
  if (!INVITE_ROLES.includes(input.role as InviteRole)) {
    errors.push("Choose a valid role. OWNER can never be invited.");
  }
  if (input.role === "ADMIN" && !input.inviterIsOwner) {
    errors.push("Only the workspace owner can invite an ADMIN.");
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value: { email, role: input.role as InviteRole } };
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

/** 32 random bytes, base64url. The raw token is shown once, never stored. */
export function generateInvitationToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return base64Url(bytes);
}

export async function hashInvitationToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token),
  );
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export function isPlausibleInvitationToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{32,128}$/.test(token);
}
