// The tools the AI expense assistant may call inside one expense folder. Each runs as the signed-in
// user with the same rules as the /api/expense-folders routes: members only see and change the projects
// they onboarded, and what they add waits for an admin; only admins review, and nothing is deleted here.
import {
  PAYMENT_MODES,
  PAYMENT_TYPES,
  createExpense,
  createPayment,
  createProject,
  getExpense,
  getFolderView,
  getPayment,
  getProject,
  moveProject,
  reviewExpense,
  reviewPayment,
  updateProject,
} from "@/lib/db/expenses";
import { createNotification } from "@/lib/db/repo";
import { DATE_RE } from "@/lib/constants";
import { notifyFolderAdmins, overpaymentError, parseAmount, rupees, totalBelowPaymentsError } from "@/lib/expenseApi";

const MAX_LIST = 60;
const MAX_BULK = 25;

// ---------- schemas sent to the model (OpenAI / Groq tool format) ----------

const fn = (name, description, properties, required = []) => ({
  type: "function",
  function: { name, description, parameters: { type: "object", properties, required } },
});
const date = (description = "YYYY-MM-DD") => ({ type: "string", description });

const projectFields = {
  name: { type: "string" },
  details: { type: "string", description: "Scope, contacts, terms." },
  amount: { type: "number", description: "Total the client pays (project amount / deal value), in rupees." },
  budget: { type: "number", description: "Spending budget in rupees." },
  start_date: date(),
  deadline: date(),
  stage: { type: "string", description: "Kanban stage name." },
};

export const EXPENSE_TOOL_SCHEMAS = [
  fn(
    "list_projects",
    "List projects with their stage, money figures (amount, received, to collect, spent, profit) and dates. Use filters to narrow down.",
    {
      search: { type: "string", description: "Matches name or details." },
      stage: { type: "string" },
      payment_status: { type: "string", enum: ["unpaid", "token", "partial", "paid", "cancelled", "due"], description: "due = still has money to collect." },
      overdue: { type: "boolean", description: "Only projects whose deadline has passed." },
    },
  ),
  fn(
    "list_expenses",
    "List expenses (newest first).",
    {
      project_id: { type: "integer" },
      status: { type: "string", enum: ["pending", "approved", "rejected"] },
      category: { type: "string" },
      from: date("From date, YYYY-MM-DD (inclusive)."),
      to: date("To date, YYYY-MM-DD (inclusive)."),
      search: { type: "string", description: "Matches title or notes." },
    },
  ),
  fn(
    "list_payments",
    "List payments received from clients (newest first).",
    {
      project_id: { type: "integer" },
      status: { type: "string", enum: ["pending", "verified", "rejected"] },
      from: date("From date (inclusive)."),
      to: date("To date (inclusive)."),
    },
  ),
  fn(
    "money_summary",
    "Exact totals computed by the server: approved spend, pending spend, verified payments received, profit; optionally grouped. Always use this for totals instead of adding numbers yourself.",
    {
      from: date("From date (inclusive), filters expenses and payments by their date."),
      to: date("To date (inclusive)."),
      project_id: { type: "integer" },
      group_by: { type: "string", enum: ["project", "category", "month", "member", "stage"] },
    },
  ),
  fn(
    "add_project",
    "Add (onboard) a new project card to the board, optionally with a token payment already received.",
    {
      ...projectFields,
      onboarded_by: { type: "string", description: "Admins only: name or email of the member who brought it in. Default: the user." },
      token_amount: { type: "number" },
      token_date: date("Date the token was received. Default today."),
      token_mode: { type: "string", enum: PAYMENT_MODES },
    },
    ["name"],
  ),
  fn(
    "update_project",
    "Change a project's fields or move it to another Kanban stage. Only pass the fields to change.",
    { project_id: { type: "integer" }, ...projectFields, onboarded_by: { type: "string", description: "Admins only." } },
    ["project_id"],
  ),
  fn(
    "add_expenses",
    "Add one or more expenses (up to 25) to projects.",
    {
      items: {
        type: "array",
        items: {
          type: "object",
          properties: {
            project_id: { type: "integer" },
            title: { type: "string", description: "What the money was spent on." },
            amount: { type: "number" },
            date: date("Expense date. Default today."),
            category: { type: "string", description: "One of the folder's category names, if one fits." },
            notes: { type: "string" },
          },
          required: ["project_id", "title", "amount"],
        },
      },
    },
    ["items"],
  ),
  fn(
    "record_payment",
    "Record money received from the client for a project.",
    {
      project_id: { type: "integer" },
      amount: { type: "number" },
      date: date("Date received. Default today."),
      type: { type: "string", enum: PAYMENT_TYPES, description: "Default: installment; final if it clears the balance." },
      mode: { type: "string", enum: PAYMENT_MODES, description: "Default: bank." },
      reference: { type: "string", description: "UTR / cheque number." },
      notes: { type: "string" },
    },
    ["project_id", "amount"],
  ),
  fn(
    "review_entries",
    "Admins only: approve or reject pending expenses, or verify or reject pending payments.",
    {
      kind: { type: "string", enum: ["expense", "payment"] },
      ids: { type: "array", items: { type: "integer" } },
      decision: { type: "string", enum: ["approve", "reject"] },
      note: { type: "string", description: "Reason, shown to the submitter." },
    },
    ["kind", "ids", "decision"],
  ),
];

// ---------- helpers ----------

const lower = (value) => String(value ?? "").trim().toLowerCase();
const isDate = (value) => typeof value === "string" && DATE_RE.test(value);
const text = (value, max) => {
  const t = typeof value === "string" ? value.trim() : "";
  return t ? t.slice(0, max) : null;
};
const inRange = (day, from, to) => (!from || day >= from) && (!to || day <= to);

function findByName(list, name, key = "name") {
  const wanted = lower(name);
  if (!wanted) return null;
  return list.find((item) => lower(item[key]) === wanted) ?? list.find((item) => lower(item[key]).includes(wanted)) ?? null;
}

function findMember(view, who, user) {
  if (lower(who) === "me") return view.members.find((m) => m.userId === user.id);
  const accepted = view.members.filter((m) => m.status === "accepted");
  return accepted.find((m) => lower(m.email) === lower(who)) ?? findByName(accepted, who);
}

/** A compact project row for the model. */
export function projectRow(p, view, today) {
  const stage = view.columns.find((c) => c.id === p.columnId)?.name ?? view.columns[0]?.name;
  return {
    id: p.id,
    name: p.name,
    stage,
    // Money goes to the model already formatted, so it cannot misplace a digit when it writes the reply.
    amount: rupees(p.dealValue),
    received: rupees(p.received),
    to_collect: rupees(p.toCollect),
    spent: rupees(p.spent),
    budget: p.budget ? rupees(p.budget) : undefined,
    profit_in_hand: rupees(p.cashProfit),
    profit_when_paid: rupees(p.bookedProfit),
    payment_status: p.paymentStatus,
    pending_expenses: p.pendingCount || undefined,
    pending_payments: p.paymentPendingCount || undefined,
    start_date: p.startDate ?? undefined,
    deadline: p.deadline ?? undefined,
    overdue: p.deadline && !p.cancelledAt && p.deadline < today ? true : undefined,
    onboarded_by: p.onboardedByName ?? undefined,
    details: p.details ? p.details.slice(0, 200) : undefined,
  };
}

/** Reads project fields from tool arguments into a patch for the db. Returns { patch } or { error }. */
function readProjectFields(args, view, current, ctx) {
  const patch = {};
  if (args.name !== undefined) {
    patch.name = text(args.name, 80);
    if (!patch.name) return { error: "A project name is required." };
  }
  if (args.details !== undefined) patch.details = text(args.details, 4000);
  for (const [arg, key] of [
    ["amount", "dealValue"],
    ["budget", "budget"],
  ]) {
    if (args[arg] === undefined || args[arg] === null) continue;
    const amount = parseAmount(args[arg]);
    if (Number.isNaN(amount)) return { error: `Invalid ${arg}.` };
    patch[key] = amount ?? 0;
  }
  for (const [arg, key] of [
    ["start_date", "startDate"],
    ["deadline", "deadline"],
  ]) {
    if (args[arg] === undefined) continue;
    if (args[arg] && !isDate(args[arg])) return { error: `${arg} must be YYYY-MM-DD.` };
    patch[key] = args[arg] || null;
  }
  const start = patch.startDate !== undefined ? patch.startDate : current?.startDate;
  const deadline = patch.deadline !== undefined ? patch.deadline : current?.deadline;
  if (start && deadline && deadline < start) return { error: "The deadline can't be before the start date." };
  if (args.stage !== undefined && args.stage !== null) {
    const column = findByName(view.columns, args.stage);
    if (!column) return { error: `No stage named "${args.stage}". Stages: ${view.columns.map((c) => c.name).join(", ")}.` };
    patch.columnId = column.id;
  }
  if (args.onboarded_by) {
    if (!ctx.isAdmin) return { error: "Only a folder admin can choose who onboarded a project." };
    const member = findMember(view, args.onboarded_by, ctx.user);
    if (!member) return { error: `"${args.onboarded_by}" is not a member of this folder.` };
    patch.onboardedBy = member.userId;
  }
  return { patch };
}

// ---------- the tools ----------

const tools = {
  list_projects(ctx, args) {
    const view = getFolderView(ctx.folderId, ctx.user.id);
    const q = lower(args.search);
    const stage = args.stage ? findByName(view.columns, args.stage) : null;
    if (args.stage && !stage) return { error: `No stage named "${args.stage}".` };
    const rows = view.projects
      .filter((p) => !q || [p.name, p.details].some((t) => lower(t).includes(q)))
      .filter((p) => !stage || p.columnId === stage.id)
      .filter((p) => !args.payment_status || (args.payment_status === "due" ? p.toCollect > 0 : p.paymentStatus === args.payment_status))
      .filter((p) => !args.overdue || (p.deadline && !p.cancelledAt && p.deadline < ctx.today))
      .map((p) => projectRow(p, view, ctx.today));
    return { count: rows.length, projects: rows.slice(0, MAX_LIST), truncated: rows.length > MAX_LIST || undefined };
  },

  list_expenses(ctx, args) {
    const view = getFolderView(ctx.folderId, ctx.user.id);
    const category = args.category ? findByName(view.categories, args.category) : null;
    if (args.category && !category) return { error: `No category named "${args.category}". Categories: ${view.categories.map((c) => c.name).join(", ")}.` };
    const projectName = new Map(view.projects.map((p) => [p.id, p.name]));
    const categoryName = new Map(view.categories.map((c) => [c.id, c.name]));
    const q = lower(args.search);
    const rows = view.expenses
      .filter((e) => !args.project_id || e.projectId === args.project_id)
      .filter((e) => !args.status || e.status === args.status)
      .filter((e) => !category || e.categoryId === category.id)
      .filter((e) => inRange(e.expenseDate, args.from, args.to))
      .filter((e) => !q || [e.title, e.notes].some((t) => lower(t).includes(q)))
      .map((e) => ({
        id: e.id,
        project: projectName.get(e.projectId),
        project_id: e.projectId,
        title: e.title,
        amount: rupees(e.amount),
        raw: e.amount,
        date: e.expenseDate,
        category: categoryName.get(e.categoryId),
        status: e.status,
        by: e.createdByName ?? undefined,
        notes: e.notes ?? undefined,
      }));
    const total = rows.reduce((sum, e) => sum + e.raw, 0);
    const list = rows.slice(0, MAX_LIST).map(({ raw, ...e }) => e);
    return { count: rows.length, total: rupees(total), expenses: list, truncated: rows.length > MAX_LIST || undefined };
  },

  list_payments(ctx, args) {
    const view = getFolderView(ctx.folderId, ctx.user.id);
    const projectName = new Map(view.projects.map((p) => [p.id, p.name]));
    const rows = view.payments
      .filter((x) => !args.project_id || x.projectId === args.project_id)
      .filter((x) => !args.status || x.status === args.status)
      .filter((x) => inRange(x.paymentDate, args.from, args.to))
      .map((x) => ({
        id: x.id,
        project: projectName.get(x.projectId),
        project_id: x.projectId,
        amount: rupees(x.amount),
        raw: x.amount,
        date: x.paymentDate,
        type: x.type,
        mode: x.mode,
        reference: x.reference ?? undefined,
        status: x.status,
        by: x.createdByName ?? undefined,
      }));
    const total = rows.reduce((sum, x) => sum + x.raw, 0);
    const list = rows.slice(0, MAX_LIST).map(({ raw, ...x }) => x);
    return { count: rows.length, total: rupees(total), payments: list, truncated: rows.length > MAX_LIST || undefined };
  },

  money_summary(ctx, args) {
    const view = getFolderView(ctx.folderId, ctx.user.id);
    const projectById = new Map(view.projects.map((p) => [p.id, p]));
    const keyOf = (projectId, day, categoryId) => {
      const p = projectById.get(projectId);
      switch (args.group_by) {
        case "project":
          return p?.name ?? "?";
        case "category":
          return view.categories.find((c) => c.id === categoryId)?.name ?? "Uncategorised";
        case "month":
          return day.slice(0, 7);
        case "member":
          return p?.onboardedByName ?? "?";
        case "stage":
          return view.columns.find((c) => c.id === p?.columnId)?.name ?? view.columns[0]?.name;
        default:
          return "all";
      }
    };
    const groups = new Map();
    const bucket = (key) => {
      if (!groups.has(key)) groups.set(key, { spent: 0, pending_spend: 0, received: 0, pending_received: 0 });
      return groups.get(key);
    };
    for (const e of view.expenses) {
      if ((args.project_id && e.projectId !== args.project_id) || !inRange(e.expenseDate, args.from, args.to)) continue;
      const b = bucket(keyOf(e.projectId, e.expenseDate, e.categoryId));
      if (e.status === "approved") b.spent += e.amount;
      if (e.status === "pending") b.pending_spend += e.amount;
    }
    if (args.group_by !== "category") {
      // Money of a cancelled deal that was refunded never stayed with us (same rule as the Summary tab).
      const refunded = new Set(view.projects.filter((p) => p.cancelledAt && p.cancelOutcome === "refunded").map((p) => p.id));
      for (const x of view.payments) {
        if (refunded.has(x.projectId)) continue;
        if ((args.project_id && x.projectId !== args.project_id) || !inRange(x.paymentDate, args.from, args.to)) continue;
        const b = bucket(keyOf(x.projectId, x.paymentDate));
        if (x.status === "verified") b.received += x.amount;
        if (x.status === "pending") b.pending_received += x.amount;
      }
    }
    const rows = [...groups.entries()]
      .sort(([, a], [, b]) => b.spent + b.received - (a.spent + a.received))
      .map(([key, b]) => ({
        [args.group_by ?? "scope"]: key,
        spent: rupees(b.spent),
        pending_spend: rupees(b.pending_spend),
        received: rupees(b.received),
        pending_received: rupees(b.pending_received),
        profit: rupees(b.received - b.spent),
      }));
    const live = view.projects.filter((p) => !p.cancelledAt && (!args.project_id || p.id === args.project_id));
    return {
      period: args.from || args.to ? `${args.from ?? "start"} to ${args.to ?? "today"}` : "all time",
      note: "spent = approved expenses only; received = verified payments only, not counting refunded cancelled deals. Category grouping covers spend only.",
      rows,
      ...(!args.from && !args.to
        ? {
            deals: {
              live_projects: live.length,
              total_project_amount: rupees(live.reduce((s, p) => s + p.dealValue, 0)),
              still_to_collect: rupees(live.reduce((s, p) => s + p.toCollect, 0)),
            },
          }
        : {}),
    };
  },

  add_project(ctx, args, effects) {
    const view = getFolderView(ctx.folderId, ctx.user.id);
    const { patch, error } = readProjectFields(args, view, null, ctx);
    if (error) return { error };
    if (!patch.name) return { error: "A project name is required." };

    const tokenAmount = parseAmount(args.token_amount);
    if (Number.isNaN(tokenAmount)) return { error: "Invalid token amount." };
    const tokenDate = args.token_date || ctx.today;
    if (tokenAmount && !isDate(tokenDate)) return { error: "token_date must be YYYY-MM-DD." };
    if (tokenAmount && patch.dealValue > 0 && tokenAmount > patch.dealValue) return { error: `Token can't be more than the total amount (${rupees(patch.dealValue)}).` };

    const onboardedBy = patch.onboardedBy ?? ctx.user.id;
    const projectId = createProject(ctx.folderId, { ...patch, onboardedBy, createdBy: ctx.user.id });
    if (tokenAmount) {
      createPayment({
        projectId,
        amount: tokenAmount,
        paymentDate: tokenDate,
        type: "token",
        mode: PAYMENT_MODES.includes(args.token_mode) ? args.token_mode : "bank",
        reference: null,
        status: ctx.isAdmin ? "verified" : "pending",
        createdBy: ctx.user.id,
      });
    }
    if (!ctx.isAdmin) {
      notifyFolderAdmins(ctx.folderId, ctx.user.id, {
        title: "New project onboarded",
        message: `${ctx.user.name} added "${patch.name}" in "${ctx.folder.name}"${tokenAmount ? ` with ${rupees(tokenAmount)} token (to verify)` : ""}`,
        link: `/expenses/${ctx.folderId}`,
      });
    }
    effects.changed = true;
    effects.log.push(`Added project "${patch.name}"${tokenAmount ? ` with ${rupees(tokenAmount)} token` : ""}`);
    return { ok: true, project_id: projectId, token: tokenAmount ? (ctx.isAdmin ? "verified" : "pending admin verification") : undefined };
  },

  update_project(ctx, args, effects) {
    const project = getProject(ctx.folderId, Number(args.project_id));
    if (!project || (!ctx.isAdmin && project.onboardedBy !== ctx.user.id)) return { error: "Project not found." };
    const view = getFolderView(ctx.folderId, ctx.user.id);
    const { patch, error } = readProjectFields(args, view, project, ctx);
    if (error) return { error };
    const { columnId, ...fields } = patch;
    if (!Object.keys(fields).length && columnId === undefined) return { error: "Nothing to change." };
    if (fields.dealValue !== undefined) {
      const below = totalBelowPaymentsError(project.id, fields.dealValue);
      if (below) return { error: below };
    }
    if (Object.keys(fields).length) updateProject(ctx.folderId, project.id, fields);
    if (columnId !== undefined && columnId !== project.columnId) moveProject(ctx.folderId, project.id, columnId, Number.MAX_SAFE_INTEGER);
    effects.changed = true;
    effects.log.push(`Updated "${fields.name ?? project.name}"`);
    return { ok: true };
  },

  add_expenses(ctx, args, effects) {
    if (!ctx.isAdmin) return { error: "Only a folder admin can add expenses." };
    const items = Array.isArray(args.items) ? args.items.slice(0, MAX_BULK) : [];
    if (!items.length) return { error: "No expenses given." };
    const view = getFolderView(ctx.folderId, ctx.user.id);
    const results = [];
    for (const item of items) {
      const project = getProject(ctx.folderId, Number(item.project_id));
      if (!project || (!ctx.isAdmin && project.onboardedBy !== ctx.user.id)) {
        results.push({ title: item.title, error: "Project not found." });
        continue;
      }
      const title = text(item.title, 120);
      const amount = parseAmount(item.amount);
      const day = item.date || ctx.today;
      if (!title) {
        results.push({ error: "Missing title." });
        continue;
      }
      if (!amount) {
        results.push({ title, error: "Amount must be greater than zero." });
        continue;
      }
      if (!isDate(day)) {
        results.push({ title, error: "date must be YYYY-MM-DD." });
        continue;
      }
      const category = item.category ? findByName(view.categories, item.category) : null;
      const status = ctx.isAdmin ? "approved" : "pending";
      const id = createExpense({
        projectId: project.id,
        categoryId: category?.id ?? null,
        title,
        amount,
        expenseDate: day,
        notes: text(item.notes, 1000),
        receipt: null,
        status,
        createdBy: ctx.user.id,
      });
      if (!ctx.isAdmin) {
        notifyFolderAdmins(ctx.folderId, ctx.user.id, {
          title: "Expense awaiting approval",
          message: `${ctx.user.name} submitted ${rupees(amount)} for "${title}" on ${project.name}`,
          link: `/expenses/${ctx.folderId}?tab=expenses`,
        });
      }
      effects.changed = true;
      effects.log.push(`Added expense "${title}" ${rupees(amount)} on ${project.name}`);
      results.push({ id, title, amount, project: project.name, category: category?.name ?? "Uncategorised", status });
    }
    return { results };
  },

  record_payment(ctx, args, effects) {
    const project = getProject(ctx.folderId, Number(args.project_id));
    if (!project || (!ctx.isAdmin && project.onboardedBy !== ctx.user.id)) return { error: "Project not found." };
    if (project.cancelledAt) return { error: "This deal is cancelled. Reopen it to record payments." };
    const amount = parseAmount(args.amount);
    if (!amount) return { error: "Amount must be greater than zero." };
    const over = overpaymentError(project, amount);
    if (over) return { error: over };
    const day = args.date || ctx.today;
    if (!isDate(day)) return { error: "date must be YYYY-MM-DD." };
    const status = ctx.isAdmin ? "verified" : "pending";
    const id = createPayment({
      projectId: project.id,
      amount,
      paymentDate: day,
      type: PAYMENT_TYPES.includes(args.type) ? args.type : "installment",
      mode: PAYMENT_MODES.includes(args.mode) ? args.mode : "bank",
      reference: text(args.reference, 80),
      notes: text(args.notes, 1000),
      proof: null,
      status,
      createdBy: ctx.user.id,
    });
    if (!ctx.isAdmin) {
      notifyFolderAdmins(ctx.folderId, ctx.user.id, {
        title: "Payment awaiting verification",
        message: `${ctx.user.name} recorded ${rupees(amount)} received for ${project.name}`,
        link: `/expenses/${ctx.folderId}?tab=payments`,
      });
    }
    effects.changed = true;
    effects.log.push(`Recorded ${rupees(amount)} received on ${project.name}`);
    return { ok: true, id, status };
  },

  review_entries(ctx, args, effects) {
    if (!ctx.isAdmin) return { error: "Only a folder admin can approve or reject entries." };
    const ids = Array.isArray(args.ids) ? args.ids.slice(0, MAX_BULK) : [];
    if (!ids.length) return { error: "No ids given." };
    const isExpense = args.kind === "expense";
    const status = args.decision === "reject" ? "rejected" : isExpense ? "approved" : "verified";
    const note = text(args.note, 300);
    const results = [];
    for (const id of ids) {
      const entry = isExpense ? getExpense(ctx.folderId, Number(id)) : getPayment(ctx.folderId, Number(id));
      if (!entry) {
        results.push({ id, error: "Not found." });
        continue;
      }
      if (entry.status !== "pending") {
        results.push({ id, error: `Already ${entry.status}.` });
        continue;
      }
      (isExpense ? reviewExpense : reviewPayment)(entry.id, status, ctx.user.id, note);
      if (entry.createdBy && entry.createdBy !== ctx.user.id) {
        try {
          createNotification({
            userId: entry.createdBy,
            title: isExpense ? `Expense ${status}` : `Payment ${status}`,
            message: isExpense
              ? `${ctx.user.name} ${status} your expense "${entry.title}" (${rupees(entry.amount)})${note ? `: ${note}` : ""}`
              : `${ctx.user.name} ${status} the ${rupees(entry.amount)} payment you recorded${note ? `: ${note}` : ""}`,
            link: `/expenses/${ctx.folderId}?tab=${isExpense ? "expenses" : "payments"}`,
          });
        } catch (err) {
          console.error("Failed to notify submitter:", err);
        }
      }
      effects.changed = true;
      effects.log.push(`${status[0].toUpperCase()}${status.slice(1)} ${args.kind} #${entry.id} (${rupees(entry.amount)})`);
      results.push({ id, status });
    }
    return { results };
  },
};

/** Runs one tool call. Never throws: errors go back to the model as { error }. */
export function runExpenseTool(ctx, name, args, effects) {
  const tool = tools[name];
  if (!tool) return { error: `Unknown tool "${name}".` };
  try {
    return tool(ctx, args ?? {}, effects);
  } catch (err) {
    console.error(`Expense tool ${name} failed:`, err);
    return { error: "That action failed on the server." };
  }
}
