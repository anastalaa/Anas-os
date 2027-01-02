/**
 * Operavia Cloudflare API — slice C4 (documents on R2, Culinary, AI queue).
 * Documents: bytes in a private R2 bucket, metadata + SHA-256 in D1,
 * download only through an authenticated, permission-checked route
 * (no public URLs). AI: local deterministic parser, proposals are
 * immutable, execution is allowlisted and rechecks the approver's role.
 */

import {
  sanitizeFilename,
  validateDocumentFile,
} from "../documents/document";
import { validateRecipeInput } from "../culinary/recipe";
import {
  EXECUTABLE_ACTION_TYPES,
  matchesQuery,
  parseIntent,
  riskForAction,
  summarizeProposal,
  validateProposalPayload,
  type AiActionType,
} from "../ai/proposal";
import { roleHasPermission, type Role } from "./permissions";
import type { PermissionAction } from "../permissions/actions";
import type { ResourceType } from "../permissions/resources";
import type { D1Database } from "./api";

export interface R2BucketLike {
  put(key: string, value: Uint8Array, options?: unknown): Promise<unknown>;
  get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>;
}

type User = { id: string; email: string };

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}
const fail = (status: number, error: string) => json(status, { error });

async function guard(
  db: D1Database, user: User, workspaceId: string,
  resource: ResourceType, action: PermissionAction,
): Promise<Response | null> {
  const row = await db
    .prepare("SELECT role FROM workspace_members WHERE workspace_id=? AND user_id=?")
    .bind(workspaceId, user.id)
    .first<{ role: Role }>();
  if (!row) return fail(404, "Workspace not found.");
  if (!roleHasPermission(row.role, resource, action)) {
    return fail(403, `Your role (${row.role}) cannot ${action} ${resource} here.`);
  }
  return null;
}

async function audit(
  db: D1Database, userId: string, workspaceId: string,
  action: string, resourceType: string, resourceId: string, data: unknown = null,
) {
  await db
    .prepare("INSERT INTO audit_logs(id,user_id,workspace_id,action,resource_type,resource_id,new_data) VALUES(?,?,?,?,?,?,?)")
    .bind(crypto.randomUUID(), userId, workspaceId, action, resourceType, resourceId,
      data === null ? null : JSON.stringify(data))
    .run();
}

async function sha256HexBytes(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function handleModulesApi(
  db: D1Database,
  bucket: R2BucketLike | null,
  user: User,
  workspaceId: string,
  rest: string,
  method: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const str = (key: string) => (typeof body[key] === "string" ? (body[key] as string) : "");

  // --- Documents -------------------------------------------------------------
  if (rest === "/documents" && method === "GET") {
    const denied = await guard(db, user, workspaceId, "document", "VIEW");
    if (denied) return denied;
    const { results } = await db
      .prepare(
        `SELECT d.id,d.title,d.updated_at,
                (SELECT COUNT(*) FROM document_versions v WHERE v.document_id=d.id) AS versions
         FROM documents d WHERE d.workspace_id=? AND d.deleted_at IS NULL
         ORDER BY d.updated_at DESC LIMIT 500`,
      )
      .bind(workspaceId)
      .all();
    return json(200, { documents: results });
  }

  if (rest === "/documents" && method === "POST") {
    const denied = await guard(db, user, workspaceId, "document", "CREATE");
    if (denied) return denied;
    if (!bucket) return fail(503, "Document storage (R2) is not configured.");
    const base64 = str("contentBase64");
    let bytes: Uint8Array;
    try {
      bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    } catch {
      return fail(400, "contentBase64 is not valid base64.");
    }
    const validation = validateDocumentFile({
      name: str("fileName"), size: bytes.length, type: str("mimeType"),
      displayName: str("title") || undefined,
    });
    if (!validation.ok) return fail(400, validation.errors.join(" "));
    const documentId = crypto.randomUUID();
    const versionId = crypto.randomUUID();
    const fileName = sanitizeFilename(str("fileName"));
    const r2Key = `${workspaceId}/${documentId}/1/${fileName}`;
    await bucket.put(r2Key, bytes);
    await db
      .prepare("INSERT INTO documents(id,workspace_id,title,owner_id,created_by,updated_by) VALUES(?,?,?,?,?,?)")
      .bind(documentId, workspaceId, validation.value.name, user.id, user.id, user.id)
      .run();
    await db
      .prepare("INSERT INTO document_versions(id,document_id,r2_key,file_name,mime_type,size_bytes,sha256,created_by) VALUES(?,?,?,?,?,?,?,?)")
      .bind(versionId, documentId, r2Key, fileName, str("mimeType"), bytes.length,
        await sha256HexBytes(bytes), user.id)
      .run();
    await audit(db, user.id, workspaceId, "document.created", "document", documentId,
      { title: validation.value.name, size: bytes.length });
    return json(201, { document: { id: documentId, title: validation.value.name } });
  }

  const downloadMatch = rest.match(/^\/documents\/([^/]+)\/download$/);
  if (downloadMatch && method === "GET") {
    const denied = await guard(db, user, workspaceId, "document", "VIEW");
    if (denied) return denied;
    if (!bucket) return fail(503, "Document storage (R2) is not configured.");
    const version = await db
      .prepare(
        `SELECT v.r2_key,v.file_name,v.mime_type,v.sha256 FROM document_versions v
         JOIN documents d ON d.id=v.document_id
         WHERE d.id=? AND d.workspace_id=? AND d.deleted_at IS NULL
         ORDER BY v.created_at DESC LIMIT 1`,
      )
      .bind(downloadMatch[1], workspaceId)
      .first<{ r2_key: string; file_name: string; mime_type: string; sha256: string }>();
    if (!version) return fail(404, "Document not found in this workspace.");
    const object = await bucket.get(version.r2_key);
    if (!object) return fail(404, "Stored file is missing.");
    const bytes = new Uint8Array(await object.arrayBuffer());
    if ((await sha256HexBytes(bytes)) !== version.sha256) {
      return fail(500, "Stored file checksum mismatch; download refused.");
    }
    await audit(db, user.id, workspaceId, "document.downloaded", "document", downloadMatch[1]);
    return new Response(bytes as BodyInit, {
      headers: {
        "content-type": version.mime_type,
        "content-disposition": `attachment; filename="${version.file_name}"`,
      },
    });
  }

  // --- Culinary ---------------------------------------------------------------
  if (rest === "/recipes" && method === "GET") {
    const denied = await guard(db, user, workspaceId, "culinary", "VIEW");
    if (denied) return denied;
    const { results } = await db
      .prepare("SELECT id,title,description,category,servings,prep_minutes,cook_minutes,ingredients,instructions,updated_at FROM recipes WHERE workspace_id=? AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 200")
      .bind(workspaceId)
      .all<Record<string, unknown>>();
    return json(200, {
      recipes: results.map((row) => ({ ...row, ingredients: JSON.parse(String(row.ingredients ?? "[]")) })),
    });
  }
  if (rest === "/recipes" && method === "POST") {
    const denied = await guard(db, user, workspaceId, "culinary", "CREATE");
    if (denied) return denied;
    const validation = validateRecipeInput({
      title: str("title"), description: str("description"),
      category: str("category") || "OTHER",
      servings: Number(body.servings ?? 4),
      prepMinutes: Number(body.prepMinutes ?? 0),
      cookMinutes: Number(body.cookMinutes ?? 0),
      ingredientsText: str("ingredientsText"),
      instructions: str("instructions"),
    });
    if (!validation.ok) return fail(400, validation.errors.join(" "));
    const v = validation.value;
    const id = crypto.randomUUID();
    await db
      .prepare("INSERT INTO recipes(id,workspace_id,title,description,category,servings,prep_minutes,cook_minutes,ingredients,instructions,owner_id,created_by,updated_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .bind(id, workspaceId, v.title, v.description || null, v.category, v.servings,
        v.prepMinutes, v.cookMinutes, JSON.stringify(v.ingredients),
        v.instructions || null, user.id, user.id, user.id)
      .run();
    await audit(db, user.id, workspaceId, "recipe.created", "recipe", id, { title: v.title });
    return json(201, { recipe: { id, title: v.title } });
  }

  // --- AI assistant ------------------------------------------------------------
  if (rest === "/assistant/message" && method === "POST") {
    const denied = await guard(db, user, workspaceId, "workspace", "VIEW");
    if (denied) return denied;
    const intent = parseIntent(str("message"));
    if (intent.kind === "search") {
      const [tasks, notes, items] = await Promise.all([
        db.prepare("SELECT id,title,status FROM tasks WHERE workspace_id=? AND deleted_at IS NULL LIMIT 200").bind(workspaceId).all<{ id: string; title: string; status: string }>(),
        db.prepare("SELECT id,title FROM notes WHERE workspace_id=? AND deleted_at IS NULL LIMIT 200").bind(workspaceId).all<{ id: string; title: string }>(),
        db.prepare("SELECT id,name FROM inventory_items WHERE workspace_id=? AND deleted_at IS NULL LIMIT 500").bind(workspaceId).all<{ id: string; name: string }>(),
      ]);
      return json(200, {
        kind: "search",
        results: {
          tasks: tasks.results.filter((t) => matchesQuery(intent.query, t.title)),
          notes: notes.results.filter((n) => matchesQuery(intent.query, n.title)),
          items: items.results.filter((i) => matchesQuery(intent.query, i.name)),
        },
      });
    }
    let actionType: AiActionType;
    let payload: Record<string, unknown>;
    if (intent.kind === "create_task") {
      actionType = "CREATE_TASK";
      payload = { title: intent.title };
    } else if (intent.kind === "create_note") {
      actionType = "CREATE_NOTE";
      payload = { title: intent.title, body: intent.body };
    } else {
      const tasks = await db
        .prepare("SELECT id,title FROM tasks WHERE workspace_id=? AND deleted_at IS NULL AND status<>'DONE' LIMIT 200")
        .bind(workspaceId)
        .all<{ id: string; title: string }>();
      const match = tasks.results.find((t) => matchesQuery(intent.query, t.title));
      if (!match) return fail(404, `No open task matches "${intent.query}".`);
      actionType = "UPDATE_TASK_STATUS";
      payload = { task_id: match.id, task_title: match.title, status: "DONE" };
    }
    const errors = validateProposalPayload(actionType, payload);
    if (errors.length) return fail(400, errors.join(" "));
    const id = crypto.randomUUID();
    await db
      .prepare("INSERT INTO ai_action_proposals(id,workspace_id,requested_by,action_type,payload,risk,status,expires_at) VALUES(?,?,?,?,?,?,'PENDING',?)")
      .bind(id, workspaceId, user.id, actionType, JSON.stringify(payload),
        riskForAction(actionType),
        new Date(Date.now() + 7 * 86_400_000).toISOString())
      .run();
    await db
      .prepare("INSERT INTO ai_requests(id,workspace_id,user_id,provider,model,cost_cents) VALUES(?,?,?,'local','deterministic',0)")
      .bind(crypto.randomUUID(), workspaceId, user.id)
      .run();
    return json(201, {
      kind: "proposal",
      proposal: { id, actionType, summary: summarizeProposal(actionType, payload), risk: riskForAction(actionType) },
    });
  }

  if (rest === "/assistant/proposals" && method === "GET") {
    const denied = await guard(db, user, workspaceId, "workspace", "VIEW");
    if (denied) return denied;
    const { results } = await db
      .prepare("SELECT id,action_type,payload,risk,status,expires_at,created_at FROM ai_action_proposals WHERE workspace_id=? ORDER BY created_at DESC LIMIT 100")
      .bind(workspaceId)
      .all<Record<string, unknown>>();
    return json(200, {
      proposals: results.map((row) => ({
        ...row,
        payload: JSON.parse(String(row.payload ?? "{}")),
        summary: summarizeProposal(
          row.action_type as AiActionType,
          JSON.parse(String(row.payload ?? "{}")),
        ),
      })),
    });
  }

  const proposalMatch = rest.match(/^\/assistant\/proposals\/([^/]+)\/(approve|reject)$/);
  if (proposalMatch && method === "POST") {
    const proposal = await db
      .prepare("SELECT * FROM ai_action_proposals WHERE id=? AND workspace_id=?")
      .bind(proposalMatch[1], workspaceId)
      .first<Record<string, unknown>>();
    if (!proposal) return fail(404, "Proposal not found in this workspace.");
    if (proposal.status !== "PENDING") return fail(409, `Proposal is ${String(proposal.status)} and final.`);
    if (new Date(String(proposal.expires_at)).getTime() < Date.now()) {
      await db.prepare("UPDATE ai_action_proposals SET status='EXPIRED' WHERE id=?").bind(proposal.id).run();
      return fail(409, "Proposal expired.");
    }
    if (proposalMatch[2] === "reject") {
      const denied = await guard(db, user, workspaceId, "workspace", "VIEW");
      if (denied) return denied;
      await db.prepare("UPDATE ai_action_proposals SET status='REJECTED',decided_by=? WHERE id=?")
        .bind(user.id, proposal.id).run();
      await audit(db, user.id, workspaceId, "ai_proposal.rejected", "ai_proposal", String(proposal.id));
      return json(200, { proposal: { id: proposal.id, status: "REJECTED" } });
    }
    const actionType = proposal.action_type as AiActionType;
    if (!EXECUTABLE_ACTION_TYPES.includes(actionType)) {
      return fail(400, "This action type is review-only; execution is not implemented.");
    }
    const payload = JSON.parse(String(proposal.payload ?? "{}")) as Record<string, unknown>;
    // Approver's own permission is rechecked at execution time.
    const resource: ResourceType = actionType === "CREATE_NOTE" ? "note" : "task";
    const action: PermissionAction = actionType === "UPDATE_TASK_STATUS" ? "EDIT" : "CREATE";
    const denied = await guard(db, user, workspaceId, resource, action);
    if (denied) return denied;
    if (actionType === "CREATE_TASK") {
      await db.prepare("INSERT INTO tasks(id,workspace_id,title,owner_id,created_by,updated_by) VALUES(?,?,?,?,?,?)")
        .bind(crypto.randomUUID(), workspaceId, String(payload.title), user.id, user.id, user.id).run();
    } else if (actionType === "CREATE_NOTE") {
      await db.prepare("INSERT INTO notes(id,workspace_id,title,body,owner_id,created_by,updated_by) VALUES(?,?,?,?,?,?,?)")
        .bind(crypto.randomUUID(), workspaceId, String(payload.title), String(payload.body ?? ""), user.id, user.id, user.id).run();
    } else {
      await db.prepare("UPDATE tasks SET status=?,updated_by=?,updated_at=datetime('now'),version=version+1 WHERE id=? AND workspace_id=? AND deleted_at IS NULL")
        .bind(String(payload.status), user.id, String(payload.task_id), workspaceId).run();
    }
    await db.prepare("UPDATE ai_action_proposals SET status='EXECUTED',decided_by=? WHERE id=?")
      .bind(user.id, proposal.id).run();
    await audit(db, user.id, workspaceId, "ai_proposal.executed", "ai_proposal", String(proposal.id),
      { actionType });
    return json(200, { proposal: { id: proposal.id, status: "EXECUTED" } });
  }

  return fail(404, "Not found.");
}
