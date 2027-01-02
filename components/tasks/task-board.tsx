"use client";

import { type FormEvent, useMemo, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import { enqueueOperation } from "@/lib/offline/db";
import {
  TASK_PRIORITIES,
  TASK_STATUSES,
  dueDateToTimestamp,
  validateTaskInput,
  type TaskPriority,
  type TaskStatus,
} from "@/lib/tasks/task";

export type TaskRow = {
  id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  due_at: string | null;
  assigned_to: string | null;
  created_at: string;
  version: number;
  pending?: boolean;
};

export type MemberOption = { userId: string; label: string };

const STATUS_LABELS: Record<TaskStatus, string> = {
  TODO: "To do",
  IN_PROGRESS: "In progress",
  BLOCKED: "Blocked",
  DONE: "Done",
  CANCELLED: "Cancelled",
};

export function TaskBoard({
  workspaceId,
  currentUserId,
  initialTasks,
  members,
}: {
  workspaceId: string;
  currentUserId: string;
  initialTasks: TaskRow[];
  members: MemberOption[];
}) {
  const [tasks, setTasks] = useState<TaskRow[]>(initialTasks);
  const [filter, setFilter] = useState<string>("OPEN");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<string>("MEDIUM");
  const [dueDate, setDueDate] = useState("");
  const [assignedTo, setAssignedTo] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const visibleTasks = useMemo(() => {
    if (filter === "ALL") return tasks;
    if (filter === "OPEN") {
      return tasks.filter((task) => task.status !== "DONE" && task.status !== "CANCELLED");
    }
    return tasks.filter((task) => task.status === filter);
  }, [tasks, filter]);

  const memberLabel = (userId: string | null) =>
    members.find((member) => member.userId === userId)?.label ?? null;

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrors([]);
    const validation = validateTaskInput({
      title,
      description,
      status: "TODO",
      priority,
      dueDate,
      assignedTo,
    });
    if (!validation.ok) {
      setErrors(validation.errors);
      return;
    }
    const id = crypto.randomUUID();
    const row = {
      id,
      workspace_id: workspaceId,
      title: validation.value.title,
      description: validation.value.description || null,
      status: validation.value.status,
      priority: validation.value.priority,
      due_at: dueDateToTimestamp(validation.value.dueDate),
      assigned_to: validation.value.assignedTo || null,
      created_by: currentUserId,
      updated_by: currentUserId,
    };

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      try {
        await enqueueOperation({
          id: crypto.randomUUID(),
          userId: currentUserId,
          workspaceId,
          table: "tasks",
          type: "CREATE",
          entityId: id,
          payload: row,
          baseVersion: null,
          status: "PENDING",
          attempts: 0,
          createdAt: new Date().toISOString(),
          lastError: null,
        });
        setTasks((current) => [
          {
            id,
            title: row.title,
            description: row.description,
            status: row.status,
            priority: row.priority,
            due_at: row.due_at,
            assigned_to: row.assigned_to,
            created_at: new Date().toISOString(),
            version: 1,
            pending: true,
          },
          ...current,
        ]);
        setTitle("");
        setDescription("");
        setDueDate("");
        setAssignedTo("");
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
      const { error } = await supabase.from("tasks").insert(row);
      if (error) {
        setErrors([
          "Could not create the task. Your role may not allow creating tasks in this workspace.",
        ]);
        return;
      }
      setTasks((current) => [
        {
          id,
          title: validation.value.title,
          description: validation.value.description || null,
          status: validation.value.status,
          priority: validation.value.priority,
          due_at: dueDateToTimestamp(validation.value.dueDate),
          assigned_to: validation.value.assignedTo || null,
          created_at: new Date().toISOString(),
          version: 1,
        },
        ...current,
      ]);
      setTitle("");
      setDescription("");
      setDueDate("");
      setAssignedTo("");
      setPriority("MEDIUM");
    } finally {
      setCreating(false);
    }
  }

  async function updateTask(task: TaskRow, patch: Partial<TaskRow> & { completed_at?: string | null; deleted_at?: string }) {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setErrors([]);
      try {
        await enqueueOperation({
          id: crypto.randomUUID(),
          userId: currentUserId,
          workspaceId,
          table: "tasks",
          type: patch.deleted_at ? "DELETE" : "UPDATE",
          entityId: task.id,
          payload: { ...patch, updated_by: currentUserId },
          baseVersion: task.pending ? null : task.version,
          status: "PENDING",
          attempts: 0,
          createdAt: new Date().toISOString(),
          lastError: null,
        });
        if (patch.deleted_at) {
          setTasks((current) => current.filter((item) => item.id !== task.id));
        } else {
          setTasks((current) =>
            current.map((item) =>
              item.id === task.id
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
    setBusyId(task.id);
    setErrors([]);
    try {
      const { error } = await supabase
        .from("tasks")
        .update({ ...patch, updated_by: currentUserId })
        .eq("id", task.id)
        .eq("workspace_id", workspaceId);
      if (error) {
        setErrors(["Could not update the task. Your role may not allow editing tasks here."]);
        return;
      }
      if (patch.deleted_at) {
        setTasks((current) => current.filter((item) => item.id !== task.id));
      } else {
        setTasks((current) =>
          current.map((item) =>
            item.id === task.id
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
        <strong>New task</strong>
        <input
          required
          value={title}
          maxLength={200}
          placeholder="Task title"
          onChange={(event) => setTitle(event.target.value)}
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
            <span style={{ color: "var(--muted)", fontSize: 13 }}>Priority</span>
            <select value={priority} onChange={(event) => setPriority(event.target.value)} style={inputStyle}>
              {TASK_PRIORITIES.map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </label>
          <label style={{ display: "grid", gap: 6 }}>
            <span style={{ color: "var(--muted)", fontSize: 13 }}>Due date</span>
            <input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} style={inputStyle} />
          </label>
          <label style={{ display: "grid", gap: 6 }}>
            <span style={{ color: "var(--muted)", fontSize: 13 }}>Assign to</span>
            <select value={assignedTo} onChange={(event) => setAssignedTo(event.target.value)} style={inputStyle}>
              <option value="">Unassigned</option>
              {members.map((member) => (
                <option key={member.userId} value={member.userId}>{member.label}</option>
              ))}
            </select>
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
          {creating ? "Creating…" : "Create task"}
        </button>
      </form>

      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ color: "var(--muted)" }}>Show:</span>
        {["OPEN", "ALL", ...TASK_STATUSES].map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setFilter(value)}
            style={{
              border: "1px solid var(--border)",
              borderRadius: 999,
              padding: "6px 12px",
              background: filter === value ? "var(--accent)" : "transparent",
              color: filter === value ? "var(--accent-foreground, #14100a)" : "inherit",
              cursor: "pointer",
              fontWeight: 600,
            }}
          >
            {value === "OPEN" ? "Open" : value === "ALL" ? "All" : STATUS_LABELS[value as TaskStatus]}
          </button>
        ))}
      </div>

      {visibleTasks.length === 0 ? (
        <p style={{ color: "var(--muted)", lineHeight: 1.6 }}>
          No tasks here yet. Create the first one above — it stays inside this
          workspace and follows your role permissions.
        </p>
      ) : (
        <div style={{ display: "grid", gap: 12 }}>
          {visibleTasks.map((task) => (
            <article
              key={task.id}
              className="glass" style={{ padding: 22, opacity: task.status === "DONE" || task.status === "CANCELLED" ? 0.65 : 1 }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
                <strong style={{ fontSize: 18, textDecoration: task.status === "DONE" ? "line-through" : "none" }}>
                  {task.title}
                </strong>
                <span style={{ color: task.priority === "CRITICAL" || task.priority === "HIGH" ? "var(--accent)" : "var(--muted)", fontWeight: 700, fontSize: 13 }}>
                  {task.priority}
                  {task.pending ? " · Queued offline" : ""}
                </span>
              </div>
              {task.description ? (
                <p style={{ color: "var(--muted)", lineHeight: 1.6 }}>{task.description}</p>
              ) : null}
              <p style={{ color: "var(--muted)", fontSize: 14 }}>
                {task.due_at ? `Due ${task.due_at.slice(0, 10)}` : "No due date"}
                {memberLabel(task.assigned_to) ? ` · Assigned to ${memberLabel(task.assigned_to)}` : " · Unassigned"}
              </p>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                <select
                  aria-label={`Status for ${task.title}`}
                  value={task.status}
                  disabled={busyId === task.id}
                  onChange={(event) => {
                    const status = event.target.value as TaskStatus;
                    void updateTask(task, {
                      status,
                      completed_at: status === "DONE" ? new Date().toISOString() : null,
                    });
                  }}
                  style={{ ...inputStyle, width: "auto" }}
                >
                  {TASK_STATUSES.map((value) => (
                    <option key={value} value={value}>{STATUS_LABELS[value]}</option>
                  ))}
                </select>
                {task.status !== "DONE" ? (
                  <button
                    type="button"
                    disabled={busyId === task.id}
                    onClick={() => void updateTask(task, { status: "DONE", completed_at: new Date().toISOString() })}
                    style={secondaryButtonStyle}
                  >
                    Mark done
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={busyId === task.id}
                  onClick={() => {
                    if (window.confirm(`Delete "${task.title}"? It is soft-deleted and recorded in the audit log.`)) {
                      void updateTask(task, { deleted_at: new Date().toISOString() });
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
