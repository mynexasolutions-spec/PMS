import { createExpense, deleteExpense, getCategory, getExpense, getProject, reviewExpense, setExpenseReceipt, updateExpense } from "@/lib/db/expenses";
import { createNotification } from "@/lib/db/repo";
import { cleanText, folderJson, isDate, loadFolder, notifyFolderAdmins, parseAmount, rupees, saveUpload } from "@/lib/expenseApi";
import { fail, readJson } from "@/lib/http";
import { removeFile } from "@/lib/uploads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** A project the user may add expenses to: any for admins, only their own for members. */
function projectFor(ctx, projectId) {
  const project = getProject(ctx.folderId, Number(projectId));
  return project && (ctx.isAdmin || project.onboardedBy === ctx.user.id) ? project : null;
}

/** May this user change or delete this expense? Admins always; members only their own entries still waiting for review. */
const canChange = (ctx, expense) => ctx.isAdmin || (expense.createdBy === ctx.user.id && expense.status === "pending");

/**
 * Multipart form: projectId, title, amount, expenseDate, categoryId?, notes?, receipt? (file), removeReceipt?.
 * With expenseId it edits that expense, otherwise it adds one. An admin's expense is approved at once;
 * a member's waits for a folder admin.
 */
export async function POST(request, { params }) {
  const ctx = await loadFolder(request, params);
  if (ctx.error) return ctx.error;

  let form;
  try {
    form = await request.formData();
  } catch {
    return fail("Invalid form.");
  }
  const field = (name) => {
    const value = form.get(name);
    return typeof value === "string" ? value : undefined;
  };

  const expenseId = Number(field("expenseId"));
  const existing = expenseId ? getExpense(ctx.folderId, expenseId) : null;
  if (expenseId && (!existing || !projectFor(ctx, existing.projectId))) return fail("Expense not found.", 404);
  if (existing && !canChange(ctx, existing)) return fail("Only a folder admin can change a reviewed expense.", 403);
  // Only folder admins add expenses.
  if (!existing && !ctx.isAdmin) return fail("Only a folder admin can add expenses.", 403);

  const project = projectFor(ctx, field("projectId") ?? existing?.projectId);
  if (!project) return fail("Choose one of your projects.", 404);

  const title = cleanText(field("title"), 120);
  if (!title) return fail("What was this expense for?");
  const amount = parseAmount(field("amount"));
  if (!amount) return fail("Enter an amount greater than zero.");
  const expenseDate = field("expenseDate");
  if (!isDate(expenseDate)) return fail("Enter a valid date.");
  const categoryId = field("categoryId") ? Number(field("categoryId")) : null;
  if (categoryId && !getCategory(ctx.folderId, categoryId)) return fail("Category not found.");
  const notes = cleanText(field("notes"), 1000) ?? null;

  const { file: receipt, error: uploadError } = await saveUpload(form.get("receipt"));
  if (uploadError) return fail(uploadError);

  if (existing) {
    updateExpense(existing.id, { projectId: project.id, title, amount, expenseDate, categoryId, notes });
    if (receipt || field("removeReceipt") === "1") {
      const old = setExpenseReceipt(existing.id, receipt ?? null);
      if (old) removeFile(old);
    }
    return folderJson(ctx.folderId, ctx.user.id);
  }

  createExpense({
    projectId: project.id,
    categoryId,
    title,
    amount,
    expenseDate,
    notes,
    receipt,
    status: ctx.isAdmin ? "approved" : "pending",
    createdBy: ctx.user.id,
  });
  if (!ctx.isAdmin) {
    notifyFolderAdmins(ctx.folderId, ctx.user.id, {
      title: "Expense awaiting approval",
      message: `${ctx.user.name} submitted ${rupees(amount)} for "${title}" on ${project.name}`,
      link: `/expenses/${ctx.folderId}?tab=expenses`,
    });
  }
  return folderJson(ctx.folderId, ctx.user.id, 201);
}

/** Folder admins: { expenseId, status: 'approved' | 'rejected' | 'pending', note? }. */
export async function PATCH(request, { params }) {
  const ctx = await loadFolder(request, params, { admin: true });
  if (ctx.error) return ctx.error;
  const body = await readJson(request);
  const expense = body ? getExpense(ctx.folderId, Number(body.expenseId)) : null;
  if (!expense) return fail("Expense not found.", 404);
  if (!["approved", "rejected", "pending"].includes(body.status)) return fail("Invalid status.");

  reviewExpense(expense.id, body.status, ctx.user.id, cleanText(body.note, 300) ?? null);
  if (body.status !== "pending" && expense.createdBy && expense.createdBy !== ctx.user.id) {
    try {
      createNotification({
        userId: expense.createdBy,
        title: body.status === "approved" ? "Expense approved" : "Expense rejected",
        message: `${ctx.user.name} ${body.status} your expense "${expense.title}" (${rupees(expense.amount)})${body.note ? `: ${String(body.note).slice(0, 120)}` : ""}`,
        link: `/expenses/${ctx.folderId}?tab=expenses`,
      });
    } catch (err) {
      console.error("Failed to notify submitter:", err);
    }
  }
  return folderJson(ctx.folderId, ctx.user.id);
}

export async function DELETE(request, { params }) {
  const ctx = await loadFolder(request, params);
  if (ctx.error) return ctx.error;
  const expense = getExpense(ctx.folderId, Number(new URL(request.url).searchParams.get("expenseId")));
  if (!expense || !projectFor(ctx, expense.projectId)) return fail("Expense not found.", 404);
  if (!canChange(ctx, expense)) return fail("Only a folder admin can delete a reviewed expense.", 403);
  const stored = deleteExpense(expense.id);
  if (stored) removeFile(stored);
  return folderJson(ctx.folderId, ctx.user.id);
}
