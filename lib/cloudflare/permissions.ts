/**
 * Role -> permission matrix, ported from supabase migrations 0002 + 0004.
 * On Cloudflare there is no RLS: this matrix, checked in the API layer on
 * every route, is the security boundary.
 */

import type { PermissionAction } from "../permissions/actions";
import { RESOURCE_TYPES, type ResourceType } from "../permissions/resources";

export const ROLES = [
  "OWNER",
  "ADMIN",
  "MANAGER",
  "MEMBER",
  "COLLABORATOR",
  "VIEWER",
] as const;
export type Role = (typeof ROLES)[number];

const ALL_ACTIONS: PermissionAction[] = [
  "VIEW", "COMMENT", "CREATE", "EDIT", "DELETE", "EXPORT", "SHARE", "ADMIN",
];

function grant(
  resources: readonly ResourceType[],
  actions: PermissionAction[],
): Set<string> {
  const set = new Set<string>();
  for (const resource of resources)
    for (const action of actions) set.add(`${resource}:${action}`);
  return set;
}
function union(...sets: Set<string>[]): Set<string> {
  const out = new Set<string>();
  for (const set of sets) for (const value of set) out.add(value);
  return out;
}

const WORKING: ResourceType[] = ["task", "project", "note", "document"];
const OPERATIONAL: ResourceType[] = ["capture", "knowledge", "culinary", "inventory"];

export const ROLE_PERMISSIONS: Record<Role, Set<string>> = {
  OWNER: grant(RESOURCE_TYPES, ALL_ACTIONS),
  ADMIN: grant(RESOURCE_TYPES, ALL_ACTIONS),
  MANAGER: union(
    grant(["workspace"], ["VIEW"]),
    grant(["task", "project"], ["VIEW", "CREATE", "EDIT", "COMMENT"]),
    grant(["document", "note"], ["VIEW", "CREATE", "EDIT", "COMMENT"]),
    grant(OPERATIONAL, ["VIEW", "COMMENT", "CREATE", "EDIT"]),
    grant(["supplier", "purchase"], ["VIEW"]),
  ),
  MEMBER: union(
    grant(["workspace"], ["VIEW"]),
    grant(WORKING, ["VIEW", "CREATE", "EDIT", "COMMENT"]),
    grant(OPERATIONAL, ["VIEW", "COMMENT", "CREATE", "EDIT"]),
    grant(["supplier", "purchase"], ["VIEW"]),
  ),
  COLLABORATOR: grant(
    ["task", "project", "note", "document", "capture", "knowledge", "culinary"],
    ["VIEW", "COMMENT"],
  ),
  VIEWER: grant(RESOURCE_TYPES, ["VIEW"]),
};

export function roleHasPermission(
  role: Role,
  resource: ResourceType,
  action: PermissionAction,
): boolean {
  return ROLE_PERMISSIONS[role].has(`${resource}:${action}`);
}
