import { PAYMENT_MODES, cancelProject, createPayment, createProject, deleteProject, folderRole, getColumn, getProject, moveProject, reopenProject, updateProject } from "@/lib/db/expenses";
import { cleanText, folderJson, isDate, loadFolder, notifyFolderAdmins, parseAmount, rupees, totalBelowPaymentsError } from "@/lib/expenseApi";
import { fail, readJson } from "@/lib/http";
import { removeFile } from "@/lib/uploads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Reads the editable fields of a project card. Returns { patch } or { error }. */
function readFields(body, ctx, creating) {
  const patch = {};
  if (creating || body.name !== undefined) {
    patch.name = cleanText(body.name, 80);
    if (!patch.name) return { error: "A project name is required." };
  }
  if (body.clientName !== undefined) patch.clientName = cleanText(body.clientName, 80);
  if (body.details !== undefined) patch.details = cleanText(body.details, 4000);
  for (const key of ["dealValue", "budget"]) {
    const amount = parseAmount(body[key]);
    if (Number.isNaN(amount)) return { error: "Enter a valid amount." };
    if (amount !== undefined) patch[key] = amount;
    else if (body[key] === "" || body[key] === null) patch[key] = 0;
  }
  if (body.startDate !== undefined) {
    if (body.startDate && !isDate(body.startDate)) return { error: "Enter a valid start date." };
    patch.startDate = body.startDate || null;
  }
  if (body.deadline !== undefined) {
    if (body.deadline && !isDate(body.deadline)) return { error: "Enter a valid deadline." };
    patch.deadline = body.deadline || null;
  }
  // The deadline may not fall before the start date (comparing with the saved value when only one changes).
  const start = patch.startDate !== undefined ? patch.startDate : ctx.current?.startDate;
  const deadline = patch.deadline !== undefined ? patch.deadline : ctx.current?.deadline;
  if (start && deadline && deadline < start) return { error: "The deadline can't be before the start date." };
  if (body.columnId !== undefined) {
    if (!getColumn(ctx.folderId, Number(body.columnId))) return { error: "Column not found." };
    patch.columnId = Number(body.columnId);
  }
  // Only admins choose who onboarded a project (or leave it unassigned); a member's projects are always their own.
  if (body.onboardedBy !== undefined && ctx.isAdmin) {
    if (body.onboardedBy === null || body.onboardedBy === "") {
      patch.onboardedBy = null;
      return { patch };
    }
    const userId = Number(body.onboardedBy);
    if (!folderRole(ctx.folderId, userId)) return { error: "Choose a member of this folder." };
    patch.onboardedBy = userId;
  }
  return { patch };
}

/** Any member can add a project they brought in. */
export async function POST(request, { params }) {
  const ctx = await loadFolder(request, params);
  if (ctx.error) return ctx.error;
  const body = await readJson(request);
  if (!body) return fail("Invalid request.");
  const { patch, error } = readFields(body, ctx, true);
  if (error) return fail(error);

  // Optional token money received at onboarding: recorded as the project's first payment.
  const tokenAmount = parseAmount(body.tokenAmount);
  if (Number.isNaN(tokenAmount)) return fail("Enter a valid token amount.");
  if (tokenAmount && !isDate(body.tokenDate)) return fail("Enter the date the token was received.");
  if (tokenAmount && patch.dealValue > 0 && tokenAmount > patch.dealValue) {
    return fail(`Token can't be more than the total amount (${rupees(patch.dealValue)}).`);
  }
  let tokenReceivedBy;
  if (tokenAmount && body.tokenReceivedBy !== undefined) {
    tokenReceivedBy = body.tokenReceivedBy ? Number(body.tokenReceivedBy) : null;
    if (tokenReceivedBy && !folderRole(ctx.folderId, tokenReceivedBy)) return fail("Choose a member of this folder as the token receiver.");
  }

  const onboardedBy = patch.onboardedBy !== undefined ? patch.onboardedBy : ctx.user.id;
  const projectId = createProject(ctx.folderId, { ...patch, onboardedBy, createdBy: ctx.user.id });
  if (tokenAmount) {
    createPayment({
      projectId,
      amount: tokenAmount,
      paymentDate: body.tokenDate,
      type: "token",
      mode: PAYMENT_MODES.includes(body.tokenMode) ? body.tokenMode : "bank",
      reference: cleanText(body.tokenReference, 80) ?? null,
      receivedBy: tokenReceivedBy,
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
  return folderJson(ctx.folderId, ctx.user.id, 201);
}

/**
 * { projectId, ...fields } edits; { projectId, move: { columnId, index } } moves the card. Members only touch their own.
 * Admins: { projectId, cancel: 'forfeited' | 'refunded' } cancels the deal, { projectId, reopen: true } undoes that.
 */
export async function PATCH(request, { params }) {
  const ctx = await loadFolder(request, params);
  if (ctx.error) return ctx.error;
  const body = await readJson(request);
  const project = body ? getProject(ctx.folderId, Number(body.projectId)) : null;
  if (!project || (!ctx.isAdmin && project.onboardedBy !== ctx.user.id)) return fail("Project not found.", 404);

  if (body.move) {
    const columnId = Number(body.move.columnId);
    if (!getColumn(ctx.folderId, columnId)) return fail("Column not found.", 404);
    moveProject(ctx.folderId, project.id, columnId, Math.max(0, Number(body.move.index) || 0));
    return folderJson(ctx.folderId, ctx.user.id);
  }

  // Cancelling a deal (or reopening it) is for folder admins.
  if (body.cancel !== undefined || body.reopen) {
    if (!ctx.isAdmin) return fail("Only a folder admin can cancel or reopen a deal.", 403);
    if (body.reopen) reopenProject(ctx.folderId, project.id);
    else cancelProject(ctx.folderId, project.id, body.cancel === "refunded" ? "refunded" : "forfeited");
    return folderJson(ctx.folderId, ctx.user.id);
  }

  const { patch, error } = readFields(body, { ...ctx, current: project }, false);
  if (error) return fail(error);
  if (patch.dealValue !== undefined) {
    const below = totalBelowPaymentsError(project.id, patch.dealValue);
    if (below) return fail(below);
  }
  updateProject(ctx.folderId, project.id, patch);
  return folderJson(ctx.folderId, ctx.user.id);
}

/** Folder admins only: deletes the project with its expenses and receipts. */
export async function DELETE(request, { params }) {
  const ctx = await loadFolder(request, params, { admin: true });
  if (ctx.error) return ctx.error;
  const projectId = Number(new URL(request.url).searchParams.get("projectId"));
  if (!getProject(ctx.folderId, projectId)) return fail("Project not found.", 404);
  deleteProject(ctx.folderId, projectId).forEach(removeFile);
  return folderJson(ctx.folderId, ctx.user.id);
}
