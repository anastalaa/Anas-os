/**
 * Operavia Cloudflare API — slice C2 (core).
 * A fetch-style handler over a D1-shaped database interface, so the same
 * code runs in a Worker (real D1) and in tests (node:sqlite adapter).
 * There is no RLS on Cloudflare: authenticate, check membership, check the
 * role matrix — on every route, server-side. The client is never trusted.
 */

import {
  createSessionToken,
  hashPassword,
  isSessionValid,
  sha256Hex,
  verifyPassword,
} from "./auth";
import { roleHasPermission, ROLES, type Role } from "./permissions";
import { handleInventoryApi } from "./inventory-api";
import { handleModulesApi, type R2BucketLike } from "./modules-api";
import type { PermissionAction } from "../permissions/actions";
import type { ResourceType } from "../permissions/resources";

export interface D1Statement {
  bind(...values: unknown[]): D1Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}
export interface D1Database {
  prepare(sql: string): D1Statement;
}

type User = { id: string; email: string; display_name: string | null };

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}
const fail = (status: number, error: string) => json(status, { error });

async function audit(
  db: D1Database,
  userId: string | null,
  workspaceId: string | null,
  action: string,
  resourceType: string,
  resourceId: string | null,
  data: unknown = null,
) {
  await db
    .prepare(
      "INSERT INTO audit_logs(id,user_id,workspace_id,action,resource_type,resource_id,new_data) VALUES(?,?,?,?,?,?,?)",
    )
    .bind(
      crypto.randomUUID(), userId, workspaceId, action, resourceType,
      resourceId, data === null ? null : JSON.stringify(data),
    )
    .run();
}

async function authenticate(db: D1Database, request: Request): Promise<User | null> {
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return null;
  const session = await db
    .prepare(
      "SELECT s.expires_at, u.id, u.email, u.display_name FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?",
    )
    .bind(await sha256Hex(token))
    .first<{ expires_at: string } & User>();
  if (!session || !isSessionValid(session.expires_at)) return null;
  return { id: session.id, email: session.email, display_name: session.display_name };
}

async function memberRole(
  db: D1Database,
  workspaceId: string,
  userId: string,
): Promise<Role | null> {
  const row = await db
    .prepare("SELECT role FROM workspace_members WHERE workspace_id=? AND user_id=?")
    .bind(workspaceId, userId)
    .first<{ role: Role }>();
  return row?.role ?? null;
}

/** Returns an error Response when access is denied, null when allowed. */
async function guard(
  db: D1Database,
  user: User,
  workspaceId: string,
  resource: ResourceType,
  action: PermissionAction,
): Promise<Response | null> {
  const role = await memberRole(db, workspaceId, user.id);
  if (!role) return fail(404, "Workspace not found.");
  if (!roleHasPermission(role, resource, action)) {
    return fail(403, `Your role (${role}) cannot ${action} ${resource} here.`);
  }
  return null;
}

const WORK_RESOURCES: Record<string, { table: string; resource: ResourceType }> = {
  tasks: { table: "tasks", resource: "task" },
  projects: { table: "projects", resource: "project" },
  notes: { table: "notes", resource: "note" },
};

export async function handleApi(
  db: D1Database,
  request: Request,
  bucket: R2BucketLike | null = null,
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api/, "");
  const method = request.method;
  const body = method === "GET" ? {} : ((await request.json().catch(() => ({}))) as Record<string, unknown>);
  const str = (key: string) => (typeof body[key] === "string" ? (body[key] as string) : "");

  // --- Auth -----------------------------------------------------------------
  if (path === "/auth/bootstrap" && method === "POST") {
    const existing = await db.prepare("SELECT COUNT(*) AS n FROM users").first<{ n: number }>();
    if ((existing?.n ?? 0) > 0) return fail(403, "Bootstrap is closed: an owner already exists. Use an invitation.");
    const email = str("email").trim().toLowerCase();
    const password = str("password");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail(400, "Valid email required.");
    if (password.length < 10) return fail(400, "Password must be at least 10 characters.");
    const userId = crypto.randomUUID();
    await db
      .prepare("INSERT INTO users(id,email,password_hash,display_name) VALUES(?,?,?,?)")
      .bind(userId, email, await hashPassword(password), str("displayName") || null)
      .run();
    const session = await createSessionToken();
    await db
      .prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)")
      .bind(session.tokenHash, userId, session.expiresAt)
      .run();
    await audit(db, userId, null, "user.bootstrapped", "user", userId);
    return json(201, { token: session.token, user: { id: userId, email } });
  }

  if (path === "/auth/login" && method === "POST") {
    const email = str("email").trim().toLowerCase();
    const row = await db
      .prepare("SELECT id,email,display_name,password_hash FROM users WHERE email=?")
      .bind(email)
      .first<User & { password_hash: string }>();
    // Same answer for unknown email and wrong password.
    if (!row || !(await verifyPassword(str("password"), row.password_hash))) {
      return fail(401, "Invalid email or password.");
    }
    const session = await createSessionToken();
    await db
      .prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)")
      .bind(session.tokenHash, row.id, session.expiresAt)
      .run();
    return json(200, {
      token: session.token,
      user: { id: row.id, email: row.email, display_name: row.display_name },
    });
  }

  const user = await authenticate(db, request);
  if (!user) return fail(401, "Authentication required.");

  if (path === "/auth/logout" && method === "POST") {
    const token = (request.headers.get("authorization") ?? "").slice(7);
    await db.prepare("DELETE FROM sessions WHERE token_hash=?").bind(await sha256Hex(token)).run();
    return json(200, { ok: true });
  }
  if (path === "/me" && method === "GET") return json(200, { user });

  // --- Invitation acceptance (before workspace routes) ----------------------
  if (path === "/invitations/accept" && method === "POST") {
    const invite = await db
      .prepare("SELECT * FROM workspace_invitations WHERE token_hash=?")
      .bind(await sha256Hex(str("token")))
      .first<Record<string, unknown>>();
    if (!invite || invite.revoked_at || invite.accepted_by) return fail(400, "Invitation is invalid or already used.");
    if (new Date(String(invite.expires_at)).getTime() < Date.now()) return fail(400, "Invitation expired.");
    if (String(invite.email).toLowerCase() !== user.email.toLowerCase()) {
      return fail(403, "This invitation is for a different email.");
    }
    await db
      .prepare("INSERT OR IGNORE INTO workspace_members(workspace_id,user_id,role) VALUES(?,?,?)")
      .bind(invite.workspace_id, user.id, invite.role)
      .run();
    await db
      .prepare("UPDATE workspace_invitations SET accepted_by=? WHERE id=?")
      .bind(user.id, invite.id)
      .run();
    await audit(db, user.id, String(invite.workspace_id), "invitation.accepted", "workspace", String(invite.workspace_id));
    return json(200, { workspaceId: invite.workspace_id, role: invite.role });
  }

  // --- Workspaces ------------------------------------------------------------
  if (path === "/workspaces" && method === "GET") {
    const { results } = await db
      .prepare(
        "SELECT w.id,w.name,w.type,m.role FROM workspaces w JOIN workspace_members m ON m.workspace_id=w.id WHERE m.user_id=? AND w.deleted_at IS NULL ORDER BY w.name",
      )
      .bind(user.id)
      .all();
    return json(200, { workspaces: results });
  }
  if (path === "/workspaces" && method === "POST") {
    const name = str("name").trim();
    if (name.length < 2 || name.length > 120) return fail(400, "Workspace name must be 2–120 characters.");
    const type = ["COMPANY", "DEPARTMENT", "PROJECT", "SHARED"].includes(str("type")) ? str("type") : "COMPANY";
    const id = crypto.randomUUID();
    await db
      .prepare("INSERT INTO workspaces(id,name,type,owner_id,created_by,updated_by) VALUES(?,?,?,?,?,?)")
      .bind(id, name, type, user.id, user.id, user.id)
      .run();
    await db
      .prepare("INSERT INTO workspace_members(workspace_id,user_id,role) VALUES(?,?,'OWNER')")
      .bind(id, user.id)
      .run();
    await audit(db, user.id, id, "workspace.created", "workspace", id, { name, type });
    return json(201, { workspace: { id, name, type, role: "OWNER" } });
  }

  const workspaceMatch = path.match(/^\/workspaces\/([^/]+)(\/.*)?$/);
  if (!workspaceMatch) return fail(404, "Not found.");
  const workspaceId = workspaceMatch[1];
  const rest = workspaceMatch[2] ?? "";

  if (rest === "" && method === "GET") {
    const denied = await guard(db, user, workspaceId, "workspace", "VIEW");
    if (denied) return denied;
    const workspace = await db
      .prepare("SELECT id,name,type,owner_id FROM workspaces WHERE id=? AND deleted_at IS NULL")
      .bind(workspaceId)
      .first();
    if (!workspace) return fail(404, "Workspace not found.");
    return json(200, { workspace });
  }

  if (rest === "/members" && method === "GET") {
    const denied = await guard(db, user, workspaceId, "workspace", "VIEW");
    if (denied) return denied;
    const { results } = await db
      .prepare(
        "SELECT u.id,u.email,u.display_name,m.role FROM workspace_members m JOIN users u ON u.id=m.user_id WHERE m.workspace_id=? ORDER BY u.email",
      )
      .bind(workspaceId)
      .all();
    return json(200, { members: results });
  }

  if (rest === "/invitations" && method === "POST") {
    const denied = await guard(db, user, workspaceId, "workspace", "SHARE");
    if (denied) return denied;
    const email = str("email").trim().toLowerCase();
    const role = str("role") as Role;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail(400, "Valid email required.");
    if (!ROLES.includes(role) || role === "OWNER") return fail(400, "Role must be ADMIN, MANAGER, MEMBER, COLLABORATOR or VIEWER.");
    const callerRole = await memberRole(db, workspaceId, user.id);
    if (role === "ADMIN" && callerRole !== "OWNER") return fail(403, "Only the owner can invite an ADMIN.");
    const token = [...crypto.getRandomValues(new Uint8Array(32))]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    const id = crypto.randomUUID();
    await db
      .prepare(
        "INSERT INTO workspace_invitations(id,workspace_id,email,role,token_hash,expires_at,created_by) VALUES(?,?,?,?,?,?,?)",
      )
      .bind(
        id, workspaceId, email, role, await sha256Hex(token),
        new Date(Date.now() + 7 * 86_400_000).toISOString(), user.id,
      )
      .run();
    await audit(db, user.id, workspaceId, "invitation.created", "workspace", workspaceId, { email, role });
    // Token shown once; owner sends it manually (no automatic email).
    return json(201, { invitation: { id, email, role, token } });
  }

  if (
    rest.startsWith("/documents") ||
    rest.startsWith("/recipes") ||
    rest.startsWith("/assistant")
  ) {
    return handleModulesApi(db, bucket, user, workspaceId, rest, method, body);
  }
  if (rest.startsWith("/inventory")) {
    return handleInventoryApi(db, user, workspaceId, rest, method, body);
  }

  // --- Tasks / projects / notes ---------------------------------------------
  const workMatch = rest.match(/^\/(tasks|projects|notes)(?:\/([^/]+))?$/);
  if (workMatch) {
    const { table, resource } = WORK_RESOURCES[workMatch[1]];
    const itemId = workMatch[2];
    if (!itemId && method === "GET") {
      const denied = await guard(db, user, workspaceId, resource, "VIEW");
      if (denied) return denied;
      const { results } = await db
        .prepare(`SELECT * FROM ${table} WHERE workspace_id=? AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 500`)
        .bind(workspaceId)
        .all();
      return json(200, { items: results });
    }
    if (!itemId && method === "POST") {
      const denied = await guard(db, user, workspaceId, resource, "CREATE");
      if (denied) return denied;
      const title = str("title").trim();
      if (title.length < 2 || title.length > 200) return fail(400, "Title must be 2–200 characters.");
      const id = crypto.randomUUID();
      if (table === "notes") {
        await db
          .prepare("INSERT INTO notes(id,workspace_id,title,body,owner_id,created_by,updated_by) VALUES(?,?,?,?,?,?,?)")
          .bind(id, workspaceId, title, str("body"), user.id, user.id, user.id)
          .run();
      } else if (table === "tasks") {
        await db
          .prepare(
            "INSERT INTO tasks(id,workspace_id,project_id,title,description,status,priority,due_date,assignee_id,owner_id,created_by,updated_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
          )
          .bind(
            id, workspaceId, str("projectId") || null, title, str("description") || null,
            ["TODO", "IN_PROGRESS", "DONE"].includes(str("status")) ? str("status") : "TODO",
            ["LOW", "MEDIUM", "HIGH"].includes(str("priority")) ? str("priority") : "MEDIUM",
            str("dueDate") || null, str("assigneeId") || null, user.id, user.id, user.id,
          )
          .run();
      } else {
        await db
          .prepare("INSERT INTO projects(id,workspace_id,title,description,owner_id,created_by,updated_by) VALUES(?,?,?,?,?,?,?)")
          .bind(id, workspaceId, title, str("description") || null, user.id, user.id, user.id)
          .run();
      }
      await audit(db, user.id, workspaceId, `${resource}.created`, resource, id, { title });
      return json(201, { id, title });
    }
    if (itemId && method === "PATCH") {
      const denied = await guard(db, user, workspaceId, resource, "EDIT");
      if (denied) return denied;
      const existing = await db
        .prepare(`SELECT id FROM ${table} WHERE id=? AND workspace_id=? AND deleted_at IS NULL`)
        .bind(itemId, workspaceId)
        .first();
      if (!existing) return fail(404, "Not found in this workspace.");
      const allowed: Record<string, string[]> = {
        tasks: ["title", "description", "status", "priority", "due_date", "assignee_id"],
        projects: ["title", "description", "status"],
        notes: ["title", "body"],
      };
      const sets: string[] = [];
      const values: unknown[] = [];
      for (const field of allowed[table]) {
        const camel = field.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
        if (typeof body[camel] === "string") {
          sets.push(`${field}=?`);
          values.push(body[camel]);
        }
      }
      if (sets.length === 0) return fail(400, "Nothing to update.");
      await db
        .prepare(`UPDATE ${table} SET ${sets.join(",")},updated_by=?,updated_at=datetime('now'),version=version+1 WHERE id=? AND workspace_id=?`)
        .bind(...values, user.id, itemId, workspaceId)
        .run();
      await audit(db, user.id, workspaceId, `${resource}.updated`, resource, itemId);
      return json(200, { ok: true });
    }
    if (itemId && method === "DELETE") {
      const denied = await guard(db, user, workspaceId, resource, "DELETE");
      if (denied) return denied;
      await db
        .prepare(`UPDATE ${table} SET deleted_at=datetime('now'),updated_by=? WHERE id=? AND workspace_id=? AND deleted_at IS NULL`)
        .bind(user.id, itemId, workspaceId)
        .run();
      await audit(db, user.id, workspaceId, `${resource}.deleted`, resource, itemId);
      return json(200, { ok: true });
    }
  }

  return fail(404, "Not found.");
}
