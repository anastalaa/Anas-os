"use client";

import { type FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import {
  matchesQuery,
  parseIntent,
  riskForAction,
  summarizeProposal,
  type AiActionType,
} from "@/lib/ai/proposal";

export type ProposalRow = {
  id: string;
  action_type: AiActionType;
  title: string;
  payload: Record<string, unknown>;
  risk_level: "LOW" | "MEDIUM" | "HIGH";
  status: "PENDING" | "APPROVED" | "REJECTED" | "EXECUTED" | "FAILED" | "EXPIRED";
  requested_by: string;
  created_at: string;
  expires_at: string;
};

type ChatMessage = { role: "user" | "assistant"; text: string };

const EXAMPLES = [
  "task: Commander les produits frais",
  "note: Idée menu\nTajine safran w citron confit",
  "done: inventaire",
  "cafe brulee",
];

export function AssistantBoard({
  workspaceId,
  currentUserId,
  initialProposals,
  canDecide,
}: {
  workspaceId: string;
  currentUserId: string;
  initialProposals: ProposalRow[];
  canDecide: boolean;
}) {
  const router = useRouter();
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: "assistant",
      text: "Local mode: no external AI provider is connected and no data leaves Operavia. I can search what your role allows in this workspace, and propose actions — but I never execute anything without a recorded approval below. Try: task: …, note: …, done: …, or just type search words.",
    },
  ]);
  const [input, setInput] = useState("");
  const [proposals, setProposals] = useState<ProposalRow[]>(initialProposals);
  const [busy, setBusy] = useState(false);
  const [busyProposalId, setBusyProposalId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function say(text: string) {
    setMessages((current) => [...current, { role: "assistant", text }]);
  }

  async function logRequest(purpose: string) {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    // Best-effort metadata log: provider/model/cost only, never content.
    await supabase.from("ai_requests").insert({
      workspace_id: workspaceId,
      user_id: currentUserId,
      provider: "local-deterministic",
      model: "rules-v1",
      purpose,
      status: "COMPLETED",
      cost_micros: 0,
    });
  }

  async function createProposal(
    actionType: AiActionType,
    payload: Record<string, unknown>,
  ): Promise<boolean> {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setError("Supabase is not configured for this environment.");
      return false;
    }
    const title = summarizeProposal(actionType, payload);
    const { data, error: insertError } = await supabase
      .from("ai_action_proposals")
      .insert({
        workspace_id: workspaceId,
        requested_by: currentUserId,
        action_type: actionType,
        title,
        payload,
        risk_level: riskForAction(actionType),
        status: "PENDING",
      })
      .select("id,action_type,title,payload,risk_level,status,requested_by,created_at,expires_at")
      .single();
    if (insertError || !data) {
      setError(
        "Could not create the proposal. The AI gateway migration (0008) may not be applied yet, or your role cannot view this workspace.",
      );
      return false;
    }
    setProposals((current) => [data as ProposalRow, ...current]);
    say(
      `Proposal created (${riskForAction(actionType)} risk): ${title}. Nothing has happened yet — approve it in the queue below to execute.`,
    );
    return true;
  }

  async function handleSearch(query: string) {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    // Retrieval goes through the same RLS as every board: the assistant
    // only ever sees rows this user's role already allows.
    const [tasks, projects, notes, documents] = await Promise.all([
      supabase
        .from("tasks")
        .select("title,status,priority")
        .eq("workspace_id", workspaceId)
        .is("deleted_at", null)
        .limit(200),
      supabase
        .from("projects")
        .select("name,status,priority")
        .eq("workspace_id", workspaceId)
        .is("deleted_at", null)
        .limit(200),
      supabase
        .from("notes")
        .select("title,plain_text,note_type")
        .eq("workspace_id", workspaceId)
        .is("deleted_at", null)
        .limit(200),
      supabase
        .from("documents")
        .select("name,category")
        .eq("workspace_id", workspaceId)
        .is("deleted_at", null)
        .limit(200),
    ]);

    const sections: string[] = [];
    const taskHits = (tasks.data ?? []).filter((row) =>
      matchesQuery(query, `${row.title} ${row.status} ${row.priority}`),
    );
    if (taskHits.length)
      sections.push(
        `Tasks:\n${taskHits.slice(0, 5).map((r) => `• ${r.title} (${r.status}, ${r.priority})`).join("\n")}`,
      );
    const projectHits = (projects.data ?? []).filter((row) =>
      matchesQuery(query, `${row.name} ${row.status} ${row.priority}`),
    );
    if (projectHits.length)
      sections.push(
        `Projects:\n${projectHits.slice(0, 5).map((r) => `• ${r.name} (${r.status})`).join("\n")}`,
      );
    const noteHits = (notes.data ?? []).filter((row) =>
      matchesQuery(query, `${row.title} ${row.plain_text ?? ""}`),
    );
    if (noteHits.length)
      sections.push(
        `Notes:\n${noteHits.slice(0, 5).map((r) => `• ${r.title} (${r.note_type})`).join("\n")}`,
      );
    const docHits = (documents.data ?? []).filter((row) =>
      matchesQuery(query, `${row.name} ${row.category ?? ""}`),
    );
    if (docHits.length)
      sections.push(
        `Documents:\n${docHits.slice(0, 5).map((r) => `• ${r.name}`).join("\n")}`,
      );

    say(
      sections.length
        ? sections.join("\n\n")
        : `Nothing in this workspace matches "${query}" for your role. Try fewer words, or create something with task: … / note: …`,
    );
  }

  async function handleComplete(query: string) {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    const { data } = await supabase
      .from("tasks")
      .select("id,title,status")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .neq("status", "DONE")
      .limit(200);
    const hits = (data ?? []).filter((row) => matchesQuery(query, row.title));
    if (hits.length === 0) {
      say(`No open task matches "${query}". Nothing was proposed.`);
      return;
    }
    if (hits.length > 1) {
      say(
        `Several open tasks match "${query}":\n${hits.slice(0, 6).map((r) => `• ${r.title}`).join("\n")}\nBe more specific so I propose the right one.`,
      );
      return;
    }
    await createProposal("UPDATE_TASK_STATUS", {
      task_id: hits[0].id,
      task_title: hits[0].title,
      status: "DONE",
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = input.trim();
    if (!message || busy) return;
    setInput("");
    setError(null);
    setMessages((current) => [...current, { role: "user", text: message }]);
    setBusy(true);
    try {
      const intent = parseIntent(message);
      if (intent.kind === "create_task") {
        await createProposal("CREATE_TASK", { title: intent.title });
      } else if (intent.kind === "create_note") {
        await createProposal("CREATE_NOTE", {
          title: intent.title,
          body: intent.body,
          note_type: "NOTE",
        });
      } else if (intent.kind === "complete_task") {
        await handleComplete(intent.query);
      } else {
        await handleSearch(intent.query);
      }
      void logRequest(intent.kind);
    } catch {
      setError("Something went wrong locally. No action was executed.");
    } finally {
      setBusy(false);
    }
  }

  async function askProvider() {
    const message = input.trim();
    if (!message || busy) return;
    setInput("");
    setError(null);
    setMessages((current) => [...current, { role: "user", text: message }]);
    setBusy(true);
    try {
      const response = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspaceId, message }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        answer?: string;
        error?: string;
        proposal?: ProposalRow | null;
      };
      if (!response.ok) {
        say(
          data.error ??
            "AI provider is not available. Local mode still works and nothing was executed.",
        );
        return;
      }
      say(data.answer ?? "The provider returned an empty answer.");
      if (data.proposal) {
        setProposals((current) => [data.proposal as ProposalRow, ...current]);
        say(
          "The provider proposed an action. It is waiting in the approval queue below — nothing has been executed.",
        );
      }
    } catch {
      setError("Could not reach the AI gateway endpoint. No action was executed.");
    } finally {
      setBusy(false);
    }
  }

  async function decide(proposal: ProposalRow, decision: "APPROVED" | "REJECTED") {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    setBusyProposalId(proposal.id);
    setError(null);
    try {
      const { error: updateError } = await supabase
        .from("ai_action_proposals")
        .update({
          status: decision,
          decided_by: currentUserId,
          decided_at: new Date().toISOString(),
        })
        .eq("id", proposal.id)
        .eq("workspace_id", workspaceId);
      if (updateError) {
        setError(
          "Could not record that decision. Only the workspace owner or an ADMIN can decide, and expired proposals cannot be approved.",
        );
        return;
      }
      setProposals((current) =>
        current.map((item) =>
          item.id === proposal.id ? { ...item, status: decision } : item,
        ),
      );
      if (decision === "APPROVED") {
        await execute(proposal.id);
      } else {
        say(`Rejected: ${proposal.title}. Nothing was executed.`);
      }
    } finally {
      setBusyProposalId(null);
    }
  }

  async function execute(proposalId: string) {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    setBusyProposalId(proposalId);
    try {
      const { error: rpcError } = await supabase.rpc("execute_ai_proposal", {
        proposal_id: proposalId,
      });
      if (rpcError) {
        setError(
          `Approved, but execution did not complete: ${rpcError.message}. The proposal stays APPROVED so it can be retried or investigated.`,
        );
        return;
      }
      setProposals((current) =>
        current.map((item) =>
          item.id === proposalId ? { ...item, status: "EXECUTED" } : item,
        ),
      );
      say("Executed after approval. The change is in the workspace and in the audit trail.");
      router.refresh();
    } finally {
      setBusyProposalId(null);
    }
  }

  return (
    <div style={{ display: "grid", gap: 24, marginTop: 24 }}>
      <section
        className="glass glass-panel"
        style={{
          padding: 22,
          display: "grid",
          gap: 14,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <strong>Assistant</strong>
          <span className="chip" style={{ color: "var(--accent)", fontSize: 13 }}>
            Local mode · no external provider · no data leaves Operavia
          </span>
        </div>

        <div style={{ display: "grid", gap: 10 }}>
          {messages.map((message, index) => (
            <div
              key={index}
              style={{
                justifySelf: message.role === "user" ? "end" : "start",
                maxWidth: "88%",
                background:
                  message.role === "user" ? "var(--accent)" : "var(--background)",
                color:
                  message.role === "user"
                    ? "var(--accent-foreground, #14100a)"
                    : "inherit",
                border: "1px solid var(--border)",
                borderRadius: 14,
                padding: "12px 14px",
                lineHeight: 1.6,
                whiteSpace: "pre-wrap",
              }}
            >
              {message.text}
            </div>
          ))}
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {EXAMPLES.map((example) => (
            <button
              key={example}
              type="button"
              onClick={() => setInput(example)}
              style={chipStyle}
            >
              {example.split("\n")[0]}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <input
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="Search this workspace, or task: … / note: … / done: …"
            style={{ ...inputStyle, flex: "1 1 320px", width: "auto" }}
          />
          <button disabled={busy} type="submit" style={buttonStyle}>
            {busy ? "Working…" : "Send (local)"}
          </button>
          <button
            disabled={busy}
            type="button"
            onClick={() => void askProvider()}
            style={secondaryButtonStyle}
            title="Uses the external AI provider only if the owner enabled it in server environment variables. Proposed actions still need approval below."
          >
            Ask AI provider
          </button>
        </form>
        {error ? (
          <p role="alert" style={{ color: "var(--danger, #f97066)", margin: 0, lineHeight: 1.6 }}>
            {error}
          </p>
        ) : null}
      </section>

      <section style={{ display: "grid", gap: 14 }}>
        <strong style={{ fontSize: 20 }}>Approval queue</strong>
        <p style={{ color: "var(--muted)", margin: 0, lineHeight: 1.6 }}>
          The assistant proposes, a human decides, then the server executes a
          narrow allowlist after re-checking permissions. Sensitive actions
          (delete, export, share, external send) are HIGH risk by construction
          and their execution is not implemented yet.
        </p>
        {proposals.length === 0 ? (
          <p style={{ color: "var(--muted)" }}>
            No proposals yet. Ask for a task or a note above and it will appear
            here for approval.
          </p>
        ) : (
          proposals.map((proposal) => (
            <article
              key={proposal.id}
              className="glass glass-amber"
              style={{
                padding: 18,
                display: "grid",
                gap: 8,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                <strong>{proposal.title}</strong>
                <span
                  style={{
                    fontWeight: 800,
                    fontSize: 12,
                    color:
                      proposal.risk_level === "HIGH"
                        ? "var(--danger, #f97066)"
                        : proposal.risk_level === "MEDIUM"
                          ? "var(--accent)"
                          : "#32d583",
                  }}
                >
                  {proposal.risk_level} RISK · {proposal.status}
                </span>
              </div>
              <span style={{ color: "var(--muted)", fontSize: 13 }}>
                {proposal.action_type} · proposed {proposal.created_at.slice(0, 16).replace("T", " ")} UTC ·
                expires {proposal.expires_at.slice(0, 10)}
              </span>
              {proposal.status === "PENDING" ? (
                canDecide ? (
                  <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      disabled={busyProposalId === proposal.id}
                      onClick={() => void decide(proposal, "APPROVED")}
                      style={buttonStyle}
                    >
                      {busyProposalId === proposal.id ? "Working…" : "Approve & execute"}
                    </button>
                    <button
                      type="button"
                      disabled={busyProposalId === proposal.id}
                      onClick={() => void decide(proposal, "REJECTED")}
                      style={{ ...secondaryButtonStyle, color: "var(--danger, #f97066)" }}
                    >
                      Reject
                    </button>
                  </div>
                ) : (
                  <span style={{ color: "var(--muted)", fontSize: 14 }}>
                    Waiting for the workspace owner or an ADMIN to decide.
                  </span>
                )
              ) : null}
              {proposal.status === "APPROVED" && canDecide ? (
                <div>
                  <button
                    type="button"
                    disabled={busyProposalId === proposal.id}
                    onClick={() => void execute(proposal.id)}
                    style={buttonStyle}
                  >
                    {busyProposalId === proposal.id ? "Working…" : "Retry execution"}
                  </button>
                </div>
              ) : null}
            </article>
          ))
        )}
      </section>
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

const chipStyle = {
  border: "1px solid var(--glass-border)",
  borderRadius: 999,
  padding: "7px 13px",
  background: "rgba(255, 255, 255, 0.08)",
  boxShadow: "inset 0 1px 0 var(--glass-highlight)",
  backdropFilter: "blur(16px) saturate(150%)",
  color: "var(--text)",
  cursor: "pointer",
  fontSize: 13,
};
