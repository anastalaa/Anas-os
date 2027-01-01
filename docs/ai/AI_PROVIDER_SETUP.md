# Operavia — AI provider setup

The assistant ships in **local mode**: deterministic commands + RLS-scoped
search, no external calls, no data leaves Operavia. Connecting a provider
is an explicit owner decision. This document is the switch.

## What changes when you enable a provider

- The **"Ask AI provider"** button sends, per request: your message plus
  a small context of matching workspace rows (task/project titles and
  statuses, note titles and short snippets) that **your role can already
  read through RLS**. Nothing else: no documents, no other workspaces,
  no member emails.
- The provider may propose one action (`CREATE_TASK`, `CREATE_NOTE`,
  `UPDATE_TASK_STATUS`). Proposals land in the same **approval queue**;
  nothing executes without owner/ADMIN approval, and the server
  re-checks permissions at execution.
- Sensitive proposals (delete/export/share/external send) are dropped by
  the gateway parser and their execution is not implemented.
- Every call is logged in `ai_requests` with provider, model, token
  counts, and estimated cost — **never prompt or response content**.
- A monthly budget guard blocks calls once the workspace's estimated
  spend reaches your cap.

## Owner decisions required first

1. **Provider**: any OpenAI-compatible chat-completions API works
   (OpenAI, or a compatible gateway). You need an account and API key
   from that provider, under their terms and data policy.
2. **Budget**: a monthly cap you are comfortable with.
3. **Data boundary**: confirm you accept message + matching context
   snippets leaving Operavia to that provider, per request, only when
   someone presses "Ask AI provider".

## Configuration (server environment only)

Set these where the app runs (for example Vercel project env vars, or a
local `.env.local` that is never committed). The API key must never be
a `NEXT_PUBLIC_*` variable and never enter the repo or chat.

```text
AI_PROVIDER_ENABLED=true
AI_PROVIDER=openai-compatible
AI_BASE_URL=https://api.openai.com/v1
AI_MODEL=<model name from your provider>
AI_API_KEY=<your key, server-side only>
AI_MONTHLY_BUDGET_MICROS=5000000
AI_INPUT_COST_MICROS_PER_1K=<from provider pricing>
AI_OUTPUT_COST_MICROS_PER_1K=<from provider pricing>
```

Units: `*_MICROS` are millionths of your billing currency unit, so
`5000000` = 5.00 per month. Per-1K costs come from the provider's
pricing page for the chosen model; they only drive the budget estimate
and the cost log — the provider's own bill is authoritative.

The provider stays off unless `AI_PROVIDER_ENABLED=true` **and** key
**and** model are all present. Removing any one turns it off again;
local mode keeps working either way.

## Verify after enabling

1. Open a workspace assistant and press **Ask AI provider** with a
   search-style question. You should get an answer grounded in matching
   workspace rows, or a plain "not in context" answer.
2. Ask it to create a task. A PENDING proposal should appear in the
   approval queue; the task exists only after you approve.
3. Check `ai_requests` in Supabase: one row per call with tokens and
   estimated cost, no content.
4. Set `AI_MONTHLY_BUDGET_MICROS=1` temporarily and confirm the next
   call is blocked with a budget message, then restore your real cap.

## Turning it off

Set `AI_PROVIDER_ENABLED=false` (or remove the key) and redeploy/restart.
The endpoint returns 501, the UI explains local mode, and no further
data leaves Operavia. Past `ai_requests` rows remain as your cost audit.
