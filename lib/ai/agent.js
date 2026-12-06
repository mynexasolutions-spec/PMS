// The AI task agent: sends the user's request to Groq with the task tools, runs the tool calls it
// asks for, and loops until the model gives a final answer.
import { istDate } from "@/lib/dates";
import { TASK_STATUS_LABELS } from "@/lib/constants";
import { TOOL_SCHEMAS, myProjects, runTool } from "./taskTools";

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const MAX_STEPS = 8;

function systemPrompt(user, currentProjectId) {
  const today = istDate();
  const weekday = new Date(`${today}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });
  const projects = myProjects(user).map((p) => `- id ${p.id}: ${p.name}`).join("\n") || "(none)";
  const current = currentProjectId ? myProjects(user).find((p) => p.id === currentProjectId) : null;
  const columns = Object.entries(TASK_STATUS_LABELS).map(([id, label]) => `${id} = "${label}"`).join(", ");

  return `You are the task assistant inside Nexa PMS, a project management app with a Kanban board.
You act for ${user.name} and change their tasks only through the tools.

Today is ${weekday}, ${today} (IST). Resolve relative dates ("kal", "Friday", "next week") to YYYY-MM-DD.
Kanban columns (status ids): ${columns}.
The user's projects:
${projects}
${current ? `The user is currently on the board of project id ${current.id} (${current.name}); use it unless they name another project.` : "If the project is unclear and the user has more than one project, ask which one."}

Rules:
- Turn lists, notes or paragraphs into separate, clear, actionable tasks; create them in one create_tasks call.
- Infer priority and type (Bug for bugs/fixes, Feature for new features, otherwise Task) when obvious; otherwise leave the defaults.
- Before updating, moving, assigning or deleting existing tasks, call list_tasks to find the exact issue keys. Never invent keys.
- Deleting only queues tasks for the user's confirmation; say that they need to confirm.
- If a tool returns an error, fix the call or tell the user plainly.
- Reply briefly in the user's language (Hinglish if they write Hinglish). Summarise what you did with issue keys. No markdown tables.`;
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** One chat-completion call to Groq with the given tools (the task tools by default). */
export async function callGroq(messages, tools = TOOL_SCHEMAS) {
  const model = process.env.GROQ_MODEL || "openai/gpt-oss-120b";
  const response = await fetch(GROQ_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
    body: JSON.stringify({
      model,
      messages,
      tools,
      tool_choice: "auto",
      temperature: 0.2,
      max_tokens: 2048,
      // gpt-oss models "think" before answering; low effort keeps us inside the free tier's tokens-per-minute limit.
      ...(model.startsWith("openai/gpt-oss") ? { reasoning_effort: "low" } : {}),
    }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const err = new Error(data?.error?.message || `Groq request failed (${response.status}).`);
    err.status = response.status;
    err.code = data?.error?.code;
    err.retryAfter = Number(response.headers.get("retry-after")) || Number(err.message.match(/try again in ([\d.]+)s/)?.[1]) || null;
    throw err;
  }
  return data.choices?.[0]?.message;
}

const result = ({ changed, pendingDeletes }) => ({ changed, pendingDeletes });

/** A reply built from what the tools did, for when the model could not write one. */
function partialReply(effects, err) {
  const done = effects.log.length ? `Done:\n- ${effects.log.join("\n- ")}` : "Nothing was changed.";
  if (!err) return done;
  const why = err.status === 429 ? "the AI hit its rate limit" : "the AI stopped part-way";
  return `${done}\n\n(${why}; ask again for anything that is left.)`;
}

/**
 * Runs the agent for one user turn.
 * history: earlier [{ role: "user" | "assistant", content }] turns of this chat.
 * Returns { reply, changed, pendingDeletes, actions }.
 */
export async function runTaskAgent({ user, history, message, projectId }) {
  const effects = { changed: false, pendingDeletes: [], log: [] };
  const actions = [];
  const messages = [
    { role: "system", content: systemPrompt(user, projectId) },
    ...history,
    { role: "user", content: message },
  ];

  let retries = 0;
  for (let step = 0; step < MAX_STEPS; step += 1) {
    let reply;
    try {
      reply = await callGroq(messages);
    } catch (err) {
      // A malformed tool call, or a short rate-limit wait: retry (twice at most).
      if (retries < 2 && err.code === "tool_use_failed") {
        retries += 1;
        continue;
      }
      if (retries < 2 && err.status === 429 && err.retryAfter && err.retryAfter <= 20) {
        retries += 1;
        await sleep(err.retryAfter * 1000 + 250);
        continue;
      }
      // Some tasks may already have changed: report that instead of losing it.
      if (actions.length) return { reply: partialReply(effects, err), ...result(effects), actions };
      throw err;
    }
    if (!reply) throw new Error("Empty response from the model.");

    const calls = reply.tool_calls ?? [];
    if (!calls.length) {
      return { reply: reply.content?.trim() || partialReply(effects), ...result(effects), actions };
    }

    messages.push({ role: "assistant", content: reply.content ?? null, tool_calls: calls });
    for (const call of calls) {
      let args = {};
      try {
        args = JSON.parse(call.function?.arguments || "{}");
      } catch {
        args = null;
      }
      const result = args === null ? { error: "Arguments were not valid JSON." } : runTool(user, call.function?.name, args, effects);
      actions.push({ tool: call.function?.name, ok: !result?.error });
      messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
    }
  }

  return { reply: partialReply(effects, new Error("too many steps")), ...result(effects), actions };
}
