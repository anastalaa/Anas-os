"use client";

import { type FormEvent, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import { enqueueOperation } from "@/lib/offline/db";
import { TASK_PRIORITIES, type TaskPriority } from "@/lib/tasks/task";
import {
  PROJECT_STATUSES,
  validateProjectInput,
  type ProjectStatus,
} from "@/lib/projects/project";

export type ProjectRow = {
  id: string;
  name: string;
  description: string | null;
  status: ProjectStatus;
  priority: TaskPriority;
  start_date: string | null;
  target_date: string | null;
  owner_id: string;
  created_at: string;
  version: number;
  pending?: boolean;
};

const STATUS_LABELS: Record<ProjectStatus, string> = {
  PLANNED: "Planned",
  ACTIVE: "Active",
  ON_HOLD: "On hold",
  COMPLETED: "Completed",
  ARCHIVED: "Archived",
  CANCELLED: "Cancelled",
};

export function ProjectBoard({
  workspaceId,
  currentUserId,
  initialProjects,
}: {
  workspaceId: string;
  currentUserId: string;
  initialProjects: ProjectRow[];
}) {
  const [projects, setProjects] = useState<ProjectRow[]>(initialProjects);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<string>("PLANNED");
  const [priority, setPriority] = useState<string>("MEDIUM");
  const [startDate, setStartDate] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrors([]);
    const validation = validateProjectInput({
      name,
      description,
      status,
      priority,
      startDate,
      targetDate,
    });
    if (!validation.ok) {
      setErrors(validation.errors);
      return;
    }
    const id = crypto.randomUUID();
    const row = {
      id,
      workspace_id: workspaceId,
      name: validation.value.name,
      description: validation.value.description || null,
      status: validation.value.status,
      priority: validation.value.priority,
      start_date: validation.value.startDate || null,
      target_date: validation.value.targetDate || null,
      owner_id: currentUserId,
      created_by: currentUserId,
      updated_by: currentUserId,
    };

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      try {
        await enqueueOperation({
          id: crypto.randomUUID(),
          userId: currentUserId,
          workspaceId,
          table: "projects",
          type: "CREATE",
          entityId: id,
          payload: row,
          baseVersion: null,
          status: "PENDING",
          attempts: 0,
          createdAt: new Date().toISOString(),
          lastError: null,
        });
        setProjects((current) => [
          { id, name: row.name, description: row.description, status: row.status, priority: row.priority, start_date: row.start_date, target_date: row.target_date, owner_id: currentUserId, created_at: new Date().toISOString(), version: 1, pending: true },
          ...current,
        ]);
        setName("");
        setDescription("");
        setStartDate("");
        setTargetDate("");
        setStatus("PLANNED");
        setPriority("MEDIUM");
      } catch {
        setErrors(["You are offline and this browser cannot queue changes locally."]);
      }
      return;
    }

    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setErrors(["Supabase is not configured for this environment."]);
      return;
    }

    setCreating(true);
    try {
      const { error } = await supabase.from("projects").insert(row);
      if (error) {
        setErrors([
          "Could not create the project. Your role may not allow creating projects in this workspace.",
        ]);
        return;
      }
      setProjects((current) => [
        {
          id,
          name: validation.value.name,
          description: validation.value.description || null,
          status: validation.value.status,
          priority: validation.value.priority,
          start_date: validation.value.startDate || null,
          target_date: validation.value.targetDate || null,
          owner_id: currentUserId,
          created_at: new Date().toISOString(),
          version: 1,
        },
        ...current,
      ]);
      setName("");
      setDescription("");
      setStartDate("");
      setTargetDate("");
      setStatus("PLANNED");
      setPriority("MEDIUM");
    } finally {
      setCreating(false);
    }
  }

  async function updateProject(
    project: ProjectRow,
    patch: Partial<ProjectRow> & { deleted_at?: string },
  ) {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setErrors([]);
      try {
        await enqueueOperation({
          id: crypto.randomUUID(),
          userId: currentUserId,
          workspaceId,
          table: "projects",
          type: patch.deleted_at ? "DELETE" : "UPDATE",
          entityId: project.id,
          payload: { ...patch, updated_by: currentUserId },
          baseVersion: project.pending ? null : project.version,
          status: "PENDING",
          attempts: 0,
          createdAt: new Date().toISOString(),
          lastError: null,
        });
        if (patch.deleted_at) {
          setProjects((current) => current.filter((item) => item.id !== project.id));
        } else {
          setProjects((current) =>
            current.map((item) =>
              item.id === project.id
                ? { ...item, ...patch, version: item.version + 1, pending: true }
                : item,
            ),
          );
        }
      } catch {
        setErrors(["You are offline and this browser cannot queue changes locally."]);
      }
      return;
    }
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    setBusyId(project.id);
    setErrors([]);
    try {
      const { error } = await supabase
        .from("projects")
        .update({ ...patch, updated_by: currentUserId })
        .eq("id", project.id)
        .eq("workspace_id", workspaceId);
      if (error) {
        setErrors(["Could not update the project. Your role may not allow editing projects here."]);
        return;
      }
      if (patch.deleted_at) {
        setProjects((current) => current.filter((item) => item.id !== project.id));
      } else {
        setProjects((current) =>
          current.map((item) =>
            item.id === project.id
              ? { ...item, ...patch, version: item.version + 1, pending: false }
              : item,
          ),
        );
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div style={{ display: "grid", gap: 24, marginTop: 24 }}>
      <form
        onSubmit={handleCreate}
        className="glass glass-panel" style={{ padding: 24, display: "grid", gap: 14 }}
      >
        <strong>New project</strong>
        <input
          required
          value={name}
          maxLength={160}
          placeholder="Project name"
          onChange={(event) => setName(event.target.value)}
          style={inputStyle}
        />
        <textarea
          value={description}
          maxLength={2000}
          rows={2}
          placeholder="Description (optional)"
          onChange={(event) => setDescription(event.target.value)}
          style={{ ...inputStyle, resize: "vertical" }}
        />
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 12 }}>
          <label style={{ display: "grid", gap: 6 }}>
            <span style={{ color: "var(--muted)", fontSize: 13 }}>Status</span>
            <select value={status} onChange={(event) => setStatus(event.target.value)} style={inputStyle}>
              {PROJECT_STATUSES.map((value) => (
                <option key={value} value={value}>{STATUS_LABELS[value]}</option>
              ))}
            </select>
          </label>
          <label style={{ display: "grid", gap: 6 }}>
            <span style={{ color: "var(--muted)", fontSize: 13 }}>Priority</span>
            <select value={priority} onChange={(event) => setPriority(event.target.value)} style={inputStyle}>
              {TASK_PRIORITIES.map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </label>
          <label style={{ display: "grid", gap: 6 }}>
            <span style={{ color: "var(--muted)", fontSize: 13 }}>Start date</span>
            <input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} style={inputStyle} />
          </label>
          <label style={{ display: "grid", gap: 6 }}>
            <span style={{ color: "var(--muted)", fontSize: 13 }}>Target date</span>
            <input type="date" value={targetDate} onChange={(event) => setTargetDate(event.target.value)} style={inputStyle} />
          </label>
        </div>
        {errors.length > 0 ? (
          <div role="alert" style={{ color: "var(--danger, #f97066)" }}>
            {errors.map((error) => (
              <p key={error} style={{ margin: "4px 0" }}>{error}</p>
            ))}
          </div>
        ) : null}
        <button disabled={creating} type="submit" style={buttonStyle}>
          {creating ? "Creating…" : "Create project"}
        </button>
      </form>

      {projects.length === 0 ? (
        <p style={{ color: "var(--muted)", lineHeight: 1.6 }}>
          No projects yet in this workspace. Create the first one above.
        </p>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 16 }}>
          {projects.map((project) => (
            <article
              key={project.id}
              className="glass" style={{ padding: 22, display: "grid", gap: 10, alignContent: "start" }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                <strong style={{ fontSize: 18 }}>{project.name}</strong>
                <span style={{ color: "var(--accent)", fontWeight: 700, fontSize: 13 }}>{project.priority}{project.pending ? " · Queued offline" : ""}</span>
              </div>
              {project.description ? (
                <p style={{ color: "var(--muted)", lineHeight: 1.6, margin: 0 }}>{project.description}</p>
              ) : null}
              <p style={{ color: "var(--muted)", fontSize: 14, margin: 0 }}>
                {project.start_date ? `Starts ${project.start_date}` : "No start date"}
                {project.target_date ? ` · Target ${project.target_date}` : ""}
              </p>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <select
                  aria-label={`Status for ${project.name}`}
                  value={project.status}
                  disabled={busyId === project.id}
                  onChange={(event) =>
                    void updateProject(project, { status: event.target.value as ProjectStatus })
                  }
                  style={{ ...inputStyle, width: "auto" }}
                >
                  {PROJECT_STATUSES.map((value) => (
                    <option key={value} value={value}>{STATUS_LABELS[value]}</option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={busyId === project.id}
                  onClick={() => {
                    if (window.confirm(`Delete "${project.name}"? It is soft-deleted and recorded in the audit log.`)) {
                      void updateProject(project, { deleted_at: new Date().toISOString() });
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
