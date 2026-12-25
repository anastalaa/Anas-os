"use client";

import { type FormEvent, useMemo, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import { enqueueOperation } from "@/lib/offline/db";
import {
  NOTE_TYPES,
  matchesNoteQuery,
  validateNoteInput,
  type NoteType,
} from "@/lib/notes/note";

export type NoteRow = {
  id: string;
  title: string;
  plain_text: string | null;
  note_type: NoteType;
  owner_id: string;
  updated_at: string;
  version: number;
  pending?: boolean;
};

export function NoteBoard({
  workspaceId,
  currentUserId,
  initialNotes,
}: {
  workspaceId: string;
  currentUserId: string;
  initialNotes: NoteRow[];
}) {
  const [notes, setNotes] = useState<NoteRow[]>(initialNotes);
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("ALL");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [noteType, setNoteType] = useState<string>("NOTE");
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const visibleNotes = useMemo(
    () =>
      notes.filter(
        (note) =>
          (typeFilter === "ALL" || note.note_type === typeFilter) &&
          matchesNoteQuery({ title: note.title, plainText: note.plain_text }, query),
      ),
    [notes, query, typeFilter],
  );

  function resetForm() {
    setEditingId(null);
    setTitle("");
    setBody("");
    setNoteType("NOTE");
    setErrors([]);
  }

  function startEdit(note: NoteRow) {
    setEditingId(note.id);
    setTitle(note.title);
    setBody(note.plain_text ?? "");
    setNoteType(note.note_type);
    setErrors([]);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrors([]);
    const validation = validateNoteInput({ title, body, noteType });
    if (!validation.ok) {
      setErrors(validation.errors);
      return;
    }
    const payload = {
      title: validation.value.title,
      plain_text: validation.value.body || null,
      content: { type: "plain", text: validation.value.body },
      note_type: validation.value.noteType,
      updated_by: currentUserId,
    };

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      try {
        if (editingId) {
          const existing = notes.find((note) => note.id === editingId);
          await enqueueOperation({
            id: crypto.randomUUID(),
            userId: currentUserId,
            workspaceId,
            table: "notes",
            type: "UPDATE",
            entityId: editingId,
            payload,
            baseVersion: existing?.pending ? null : (existing?.version ?? null),
            status: "PENDING",
            attempts: 0,
            createdAt: new Date().toISOString(),
            lastError: null,
          });
          setNotes((current) =>
            current.map((note) =>
              note.id === editingId
                ? { ...note, title: payload.title, plain_text: payload.plain_text, note_type: payload.note_type, updated_at: new Date().toISOString(), version: note.version + 1, pending: true }
                : note,
            ),
          );
        } else {
          const id = crypto.randomUUID();
          await enqueueOperation({
            id: crypto.randomUUID(),
            userId: currentUserId,
            workspaceId,
            table: "notes",
            type: "CREATE",
            entityId: id,
            payload: { id, workspace_id: workspaceId, owner_id: currentUserId, created_by: currentUserId, ...payload },
            baseVersion: null,
            status: "PENDING",
            attempts: 0,
            createdAt: new Date().toISOString(),
            lastError: null,
          });
          setNotes((current) => [
            { id, title: payload.title, plain_text: payload.plain_text, note_type: payload.note_type, owner_id: currentUserId, updated_at: new Date().toISOString(), version: 1, pending: true },
            ...current,
          ]);
        }
        resetForm();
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

    setBusy(true);
    try {

      if (editingId) {
        const { error } = await supabase
          .from("notes")
          .update(payload)
          .eq("id", editingId)
          .eq("workspace_id", workspaceId);
        if (error) {
          setErrors(["Could not save the note. Your role may not allow editing notes here."]);
          return;
        }
        setNotes((current) =>
          current.map((note) =>
            note.id === editingId
              ? {
                  ...note,
                  title: payload.title,
                  plain_text: payload.plain_text,
                  note_type: payload.note_type,
                  updated_at: new Date().toISOString(),
                  version: note.version + 1,
                  pending: false,
                }
              : note,
          ),
        );
      } else {
        const id = crypto.randomUUID();
        const { error } = await supabase.from("notes").insert({
          id,
          workspace_id: workspaceId,
          owner_id: currentUserId,
          created_by: currentUserId,
          ...payload,
        });
        if (error) {
          setErrors(["Could not create the note. Your role may not allow creating notes here."]);
          return;
        }
        setNotes((current) => [
          {
            id,
            title: payload.title,
            plain_text: payload.plain_text,
            note_type: payload.note_type,
            owner_id: currentUserId,
            updated_at: new Date().toISOString(),
            version: 1,
          },
          ...current,
        ]);
      }
      resetForm();
    } finally {
      setBusy(false);
    }
  }

  async function deleteNote(note: NoteRow) {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setErrors([]);
      try {
        await enqueueOperation({
          id: crypto.randomUUID(),
          userId: currentUserId,
          workspaceId,
          table: "notes",
          type: "DELETE",
          entityId: note.id,
          payload: { deleted_at: new Date().toISOString(), updated_by: currentUserId },
          baseVersion: note.pending ? null : note.version,
          status: "PENDING",
          attempts: 0,
          createdAt: new Date().toISOString(),
          lastError: null,
        });
        setNotes((current) => current.filter((item) => item.id !== note.id));
        if (editingId === note.id) resetForm();
      } catch {
        setErrors(["You are offline and this browser cannot queue changes locally."]);
      }
      return;
    }
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    setBusy(true);
    setErrors([]);
    try {
      const { error } = await supabase
        .from("notes")
        .update({ deleted_at: new Date().toISOString(), updated_by: currentUserId })
        .eq("id", note.id)
        .eq("workspace_id", workspaceId);
      if (error) {
        setErrors(["Could not delete the note. Your role may not allow editing notes here."]);
        return;
      }
      setNotes((current) => current.filter((item) => item.id !== note.id));
      if (editingId === note.id) resetForm();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: "grid", gap: 24, marginTop: 24 }}>
      <form
        onSubmit={handleSubmit}
        className="glass glass-panel" style={{ padding: 24, display: "grid", gap: 14 }}
      >
        <strong>{editingId ? "Edit note" : "New note"}</strong>
        <input
          required
          value={title}
          maxLength={200}
          placeholder="Note title"
          onChange={(event) => setTitle(event.target.value)}
          style={inputStyle}
        />
        <textarea
          value={body}
          maxLength={20000}
          rows={6}
          placeholder="Write it down — ideas, meeting notes, reference, journal…"
          onChange={(event) => setBody(event.target.value)}
          style={{ ...inputStyle, resize: "vertical", lineHeight: 1.6 }}
        />
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "end" }}>
          <label style={{ display: "grid", gap: 6 }}>
            <span style={{ color: "var(--muted)", fontSize: 13 }}>Type</span>
            <select value={noteType} onChange={(event) => setNoteType(event.target.value)} style={{ ...inputStyle, width: "auto" }}>
              {NOTE_TYPES.map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </label>
          <button disabled={busy} type="submit" style={buttonStyle}>
            {busy ? "Saving…" : editingId ? "Save note" : "Create note"}
          </button>
          {editingId ? (
            <button type="button" onClick={resetForm} style={secondaryButtonStyle}>
              Cancel edit
            </button>
          ) : null}
        </div>
        {errors.length > 0 ? (
          <div role="alert" style={{ color: "var(--danger, #f97066)" }}>
            {errors.map((error) => (
              <p key={error} style={{ margin: "4px 0" }}>{error}</p>
            ))}
          </div>
        ) : null}
      </form>

      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <input
          value={query}
          placeholder="Search notes…"
          onChange={(event) => setQuery(event.target.value)}
          style={{ ...inputStyle, flex: "1 1 260px", width: "auto" }}
        />
        <select
          aria-label="Filter by type"
          value={typeFilter}
          onChange={(event) => setTypeFilter(event.target.value)}
          style={{ ...inputStyle, width: "auto" }}
        >
          <option value="ALL">All types</option>
          {NOTE_TYPES.map((value) => (
            <option key={value} value={value}>{value}</option>
          ))}
        </select>
      </div>

      {visibleNotes.length === 0 ? (
        <p style={{ color: "var(--muted)", lineHeight: 1.6 }}>
          {notes.length === 0
            ? "No notes yet in this workspace. Capture the first one above."
            : "No notes match that search."}
        </p>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 16 }}>
          {visibleNotes.map((note) => (
            <article
              key={note.id}
              className="glass" style={{ padding: 22, display: "grid", gap: 10, alignContent: "start" }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                <strong style={{ fontSize: 18 }}>{note.title}</strong>
                <span style={{ color: "var(--accent)", fontWeight: 700, fontSize: 12 }}>{note.note_type}{note.pending ? " · Queued offline" : ""}</span>
              </div>
              {note.plain_text ? (
                <p style={{ color: "var(--muted)", lineHeight: 1.6, margin: 0, whiteSpace: "pre-wrap" }}>
                  {note.plain_text.length > 420
                    ? `${note.plain_text.slice(0, 420)}…`
                    : note.plain_text}
                </p>
              ) : null}
              <p style={{ color: "var(--muted)", fontSize: 13, margin: 0 }}>
                Updated {note.updated_at.slice(0, 10)}
              </p>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <button type="button" onClick={() => startEdit(note)} style={secondaryButtonStyle}>
                  Edit
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm(`Delete "${note.title}"? It is soft-deleted and recorded in the audit log.`)) {
                      void deleteNote(note);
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
