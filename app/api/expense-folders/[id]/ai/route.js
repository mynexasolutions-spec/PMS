import { runExpenseAgent } from "@/lib/ai/expenseAgent";
import { getFolderView } from "@/lib/db/expenses";
import { loadFolder } from "@/lib/expenseApi";
import { fail, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_MESSAGE = 4000;
const MAX_HISTORY = 12;

// Per-user throttle shared with the task assistant: 15 AI requests a minute (in memory, fine for one server).
const WINDOW_MS = 60_000;
const LIMIT = 15;
const hits = globalThis.__nexaAiHits ?? (globalThis.__nexaAiHits = new Map());
function throttled(userId) {
  const now = Date.now();
  const recent = (hits.get(userId) ?? []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(userId, recent);
  return recent.length > LIMIT;
}

/** { message, history } → { reply, changed, view? } (view: the folder after the change, when something changed). */
export async function POST(request, { params }) {
  const ctx = await loadFolder(request, params);
  if (ctx.error) return ctx.error;
  if (!process.env.GROQ_API_KEY) return fail("The AI assistant is not configured (GROQ_API_KEY missing).", 503);
  if (throttled(ctx.user.id)) return fail("Too many AI requests. Wait a minute and try again.", 429);

  const body = await readJson(request);
  if (!body) return fail("Invalid request.");
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message) return fail("Ask something or describe what to add.");
  if (message.length > MAX_MESSAGE) return fail(`Keep the message under ${MAX_MESSAGE} characters.`);
  const history = (Array.isArray(body.history) ? body.history : [])
    .filter((m) => (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-MAX_HISTORY)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_MESSAGE) }));

  try {
    const result = await runExpenseAgent({ ctx, history, message });
    return Response.json({ ...result, view: result.changed ? getFolderView(ctx.folderId, ctx.user.id) : undefined });
  } catch (err) {
    console.error("AI expense assistant failed:", err);
    if (err.status === 429) return fail("The AI service is busy (rate limit). Try again shortly.", 429);
    if (err.status === 401) return fail("The Groq API key was rejected. Check GROQ_API_KEY.", 502);
    return fail("The AI assistant could not finish that request.", 502);
  }
}
