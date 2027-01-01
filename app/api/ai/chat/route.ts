import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { matchesQuery, riskForAction, summarizeProposal } from "@/lib/ai/proposal";
import {
  buildSystemPrompt,
  estimateCostMicros,
  parseProviderReply,
  readProviderConfig,
} from "@/lib/ai/provider";

export const dynamic = "force-dynamic";

/**
 * AI provider gateway endpoint.
 *
 * Disabled by default: until the owner sets AI_PROVIDER_ENABLED=true plus
 * AI_API_KEY and AI_MODEL in server environment variables, this returns
 * 501 and no data leaves Operavia. When enabled, only the user's message
 * and a small permission-scoped context (matching titles/snippets the
 * user's role can already read through RLS) are sent to the provider.
 * Any proposed action still lands in the approval queue — this endpoint
 * never executes anything.
 */
export async function POST(request: Request) {
  let body: { workspaceId?: unknown; message?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const workspaceId = typeof body.workspaceId === "string" ? body.workspaceId : "";
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!workspaceId || message.length < 2 || message.length > 4000) {
    return NextResponse.json(
      { error: "A workspaceId and a message between 2 and 4000 characters are required." },
      { status: 400 },
    );
  }

  const config = readProviderConfig(process.env);
  if (!config.enabled) {
    return NextResponse.json(
      {
        configured: false,
        error:
          "AI provider is not connected yet. The owner must set AI_PROVIDER_ENABLED=true, AI_API_KEY, and AI_MODEL in server environment variables (see docs/ai/AI_PROVIDER_SETUP.md). Local mode keeps working and no data has left Operavia.",
        missing: config.missing,
      },
      { status: 501 },
    );
  }

  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    return NextResponse.json(
      { error: "Supabase is not configured for this environment." },
      { status: 501 },
    );
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Sign-in required." }, { status: 401 });
  }

  // RLS decides visibility: no workspace row, no assistant.
  const { data: workspace } = await supabase
    .from("workspaces")
    .select("id,name")
    .eq("id", workspaceId)
    .maybeSingle();
  if (!workspace) {
    return NextResponse.json({ error: "Workspace not found." }, { status: 404 });
  }

  const logRequest = async (
    status: "COMPLETED" | "FAILED" | "BLOCKED",
    inputTokens: number | null,
    outputTokens: number | null,
    costMicros: number,
  ) => {
    await supabase.from("ai_requests").insert({
      workspace_id: workspaceId,
      user_id: user.id,
      provider: config.provider,
      model: config.model,
      purpose: "provider_chat",
      status,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      cost_micros: costMicros,
    });
  };

  // Monthly budget guard, checked before any provider call.
  if (config.monthlyBudgetMicros > 0) {
    const monthStart = new Date();
    monthStart.setUTCDate(1);
    monthStart.setUTCHours(0, 0, 0, 0);
    const { data: spendRows } = await supabase
      .from("ai_requests")
      .select("cost_micros")
      .eq("workspace_id", workspaceId)
      .gte("created_at", monthStart.toISOString())
      .limit(10000);
    const spent = (spendRows ?? []).reduce(
      (sum: number, row: { cost_micros: number }) => sum + (row.cost_micros ?? 0),
      0,
    );
    if (spent >= config.monthlyBudgetMicros) {
      await logRequest("BLOCKED", null, null, 0);
      return NextResponse.json(
        {
          error:
            "Monthly AI budget for this workspace is reached. The owner can raise AI_MONTHLY_BUDGET_MICROS in server environment variables.",
        },
        { status: 429 },
      );
    }
  }

  // Permission-scoped context: only rows matching the message, only fields
  // the assistant needs, read through the user's own RLS.
  const [tasks, projects, notes] = await Promise.all([
    supabase
      .from("tasks")
      .select("id,title,status,priority")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .limit(200),
    supabase
      .from("projects")
      .select("name,status")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .limit(200),
    supabase
      .from("notes")
      .select("title,plain_text")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .limit(200),
  ]);

  const contextLines: string[] = [];
  for (const task of tasks.data ?? []) {
    if (matchesQuery(message, `${task.title} ${task.status}`)) {
      contextLines.push(
        `Task [${task.id}] "${task.title}" status=${task.status} priority=${task.priority}`,
      );
    }
  }
  for (const project of projects.data ?? []) {
    if (matchesQuery(message, `${project.name} ${project.status}`)) {
      contextLines.push(`Project "${project.name}" status=${project.status}`);
    }
  }
  for (const note of notes.data ?? []) {
    if (matchesQuery(message, `${note.title} ${note.plain_text ?? ""}`)) {
      contextLines.push(
        `Note "${note.title}": ${(note.plain_text ?? "").slice(0, 300)}`,
      );
    }
  }
  const context = contextLines.slice(0, 20).join("\n") || "(no matching workspace context)";

  let providerJson: {
    choices?: { message?: { content?: string } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);
    const response = await fetch(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.model,
        temperature: 0.2,
        max_tokens: 800,
        messages: [
          { role: "system", content: buildSystemPrompt(workspace.name as string) },
          {
            role: "user",
            content: `Workspace context:\n${context}\n\nUser message:\n${message}`,
          },
        ],
      }),
    });
    clearTimeout(timeout);
    if (!response.ok) {
      await logRequest("FAILED", null, null, 0);
      return NextResponse.json(
        { error: `AI provider returned HTTP ${response.status}. No action was executed.` },
        { status: 502 },
      );
    }
    providerJson = (await response.json()) as typeof providerJson;
  } catch {
    await logRequest("FAILED", null, null, 0);
    return NextResponse.json(
      { error: "AI provider could not be reached. No action was executed." },
      { status: 502 },
    );
  }

  const rawContent = providerJson.choices?.[0]?.message?.content ?? "";
  const reply = parseProviderReply(rawContent);
  const inputTokens = providerJson.usage?.prompt_tokens ?? null;
  const outputTokens = providerJson.usage?.completion_tokens ?? null;
  const costMicros = estimateCostMicros(
    config,
    inputTokens ?? 0,
    outputTokens ?? 0,
  );
  await logRequest("COMPLETED", inputTokens, outputTokens, costMicros);

  let proposalRow = null;
  if (reply.proposal) {
    const { data } = await supabase
      .from("ai_action_proposals")
      .insert({
        workspace_id: workspaceId,
        requested_by: user.id,
        action_type: reply.proposal.actionType,
        title: summarizeProposal(reply.proposal.actionType, reply.proposal.payload),
        payload: reply.proposal.payload,
        risk_level: riskForAction(reply.proposal.actionType),
        status: "PENDING",
      })
      .select(
        "id,action_type,title,payload,risk_level,status,requested_by,created_at,expires_at",
      )
      .single();
    proposalRow = data ?? null;
  }

  return NextResponse.json({
    configured: true,
    answer: reply.answer,
    proposal: proposalRow,
    usage: { inputTokens, outputTokens, costMicros },
  });
}
