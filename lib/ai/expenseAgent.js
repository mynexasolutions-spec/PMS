// The AI expense assistant: answers questions about one expense folder and adds or updates its
// projects, expenses and payments through the expense tools, looping until the model gives a final answer.
import { istDate } from "@/lib/dates";
import { getFolderView } from "@/lib/db/expenses";
import { callGroq, sleep } from "./agent";
import { EXPENSE_TOOL_SCHEMAS, projectRow, runExpenseTool } from "./expenseTools";

const MAX_STEPS = 8;
const PROMPT_PROJECTS = 40;

function systemPrompt(ctx) {
  const view = getFolderView(ctx.folderId, ctx.user.id);
  const weekday = new Date(`${ctx.today}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });
  const projects = view.projects.map((p) => projectRow(p, view, ctx.today));
  const members = view.members.filter((m) => m.status === "accepted").map((m) => `${m.name} (${m.role})`);
  const pendingExpenses = view.expenses.filter((e) => e.status === "pending").length;
  const pendingPayments = view.payments.filter((x) => x.status === "pending").length;

  return `You are the expense assistant inside Nexa PMS, for the expense folder "${view.folder.name}".
You act for ${ctx.user.name}, who is a folder ${ctx.isAdmin ? "ADMIN (sees every project, can approve/verify entries)" : "MEMBER (sees only projects they onboarded; what they add waits for an admin to approve)"}.

Today is ${weekday}, ${ctx.today} (IST). Resolve relative dates ("kal", "last week", "is mahine", "March") to YYYY-MM-DD; Indian FY runs April–March.
Currency is Indian rupees; write amounts like ₹1,25,000. "k" = thousand, "lakh"/"L" = 1,00,000, "cr" = 1,00,00,000.

How the money works: project amount = what the client pays in total. Received = verified payments. To collect = amount − received.
Spent = approved expenses only (pending ones don't count yet). Profit in hand = received − spent. Profit when fully paid = amount − spent.

Kanban stages (in order): ${view.columns.map((c) => c.name).join(" → ")}.
Expense categories: ${view.categories.map((c) => c.name).join(", ") || "(none)"}.
Members: ${members.join(", ")}.
Waiting for review: ${pendingExpenses} expense(s), ${pendingPayments} payment(s).

Projects (${projects.length}${projects.length > PROMPT_PROJECTS ? `, first ${PROMPT_PROJECTS} shown; use list_projects for the rest` : ""}):
${JSON.stringify(projects.slice(0, PROMPT_PROJECTS))}

Rules:
- Answer questions from the data above or the tools. For any total over a period, category, member or month, call money_summary; never add numbers yourself.
- Never invent ids. If a project is ambiguous, ask which one.
- Turn a list of expenses ("petrol 500, lunch 1200 for Art project") into one add_expenses call. Pick the closest category; leave it out if none fits.
- If the user says money was received from a client, use record_payment (not an expense).
- ${ctx.isAdmin ? "Approve or reject only when asked; list the pending entries first so you use the right ids." : "You cannot approve or verify anything; say an admin will review it."}
- You cannot delete projects, expenses or payments; tell the user to do it from the board.
- Give insights when asked (over-budget projects, overdue deadlines, who has the most to collect, profit margins).
- Reply in the same language and script as the user's latest message: English gets English, Hinglish in Roman letters gets Hinglish in Roman letters. Never use Devanagari unless the user writes in Devanagari.
- Copy money amounts exactly as the tools give them (for example "₹1,200"); never retype, round or reformat a number.
- Keep replies brief. Use short bullet lists, no markdown tables, no headings.`;
}

/** A reply built from what the tools did, for when the model could not write one. */
function partialReply(effects, err) {
  const done = effects.log.length ? `Done:\n- ${effects.log.join("\n- ")}` : "Nothing was changed.";
  if (!err) return done;
  const why = err.status === 429 ? "the AI hit its rate limit" : "the AI stopped part-way";
  return `${done}\n\n(${why}; ask again for anything that is left.)`;
}

/**
 * Runs the assistant for one user turn.
 * ctx: { user, folderId, folder, isAdmin } from loadFolder. history: earlier [{ role, content }] turns.
 * Returns { reply, changed }.
 */
export async function runExpenseAgent({ ctx, history, message }) {
  const run = { ...ctx, today: istDate() };
  const effects = { changed: false, log: [] };
  const messages = [{ role: "system", content: systemPrompt(run) }, ...history, { role: "user", content: message }];

  let retries = 0;
  for (let step = 0; step < MAX_STEPS; step += 1) {
    let reply;
    try {
      reply = await callGroq(messages, EXPENSE_TOOL_SCHEMAS);
    } catch (err) {
      if (retries < 2 && err.code === "tool_use_failed") {
        retries += 1;
        continue;
      }
      if (retries < 2 && err.status === 429 && err.retryAfter && err.retryAfter <= 20) {
        retries += 1;
        await sleep(err.retryAfter * 1000 + 250);
        continue;
      }
      if (effects.log.length) return { reply: partialReply(effects, err), changed: effects.changed };
      throw err;
    }
    if (!reply) throw new Error("Empty response from the model.");

    const calls = reply.tool_calls ?? [];
    if (!calls.length) return { reply: reply.content?.trim() || partialReply(effects), changed: effects.changed };

    messages.push({ role: "assistant", content: reply.content ?? null, tool_calls: calls });
    for (const call of calls) {
      let args;
      try {
        args = JSON.parse(call.function?.arguments || "{}");
      } catch {
        args = null;
      }
      const result = args === null ? { error: "Arguments were not valid JSON." } : runExpenseTool(run, call.function?.name, args, effects);
      messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
    }
  }
  return { reply: partialReply(effects, new Error("too many steps")), changed: effects.changed };
}
