import { isSensitiveAction, type PermissionAction } from "./actions";
import type { ResourceType } from "./resources";

export type PermissionDecision = {
  allowed: boolean;
  reason:
    | "allowed"
    | "unauthenticated"
    | "not_member"
    | "missing_permission"
    | "sensitive_action_requires_approval";
};

export type PermissionContext = {
  authenticated: boolean;
  isMember: boolean;
  resource: ResourceType;
  action: PermissionAction;
  hasPermission: boolean;
  /**
   * Set when a caller knows this specific operation needs approval beyond
   * the sensitive-action rule (for example, an external send).
   */
  approvalRequired?: boolean;
  /**
   * True only when an approval was actually recorded for this operation.
   * Sensitive actions (DELETE, EXPORT, SHARE, ADMIN) are denied without it,
   * whether or not the caller remembered to set `approvalRequired`.
   */
  approvalGranted?: boolean;
};

export function decidePermission(context: PermissionContext): PermissionDecision {
  if (!context.authenticated) {
    return { allowed: false, reason: "unauthenticated" };
  }

  if (!context.isMember) {
    return { allowed: false, reason: "not_member" };
  }

  if (!context.hasPermission) {
    return { allowed: false, reason: "missing_permission" };
  }

  const needsApproval =
    context.approvalRequired === true || isSensitiveAction(context.action);

  if (needsApproval && context.approvalGranted !== true) {
    return { allowed: false, reason: "sensitive_action_requires_approval" };
  }

  return { allowed: true, reason: "allowed" };
}
