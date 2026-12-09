import { PAYMENT_MODES, PAYMENT_TYPES, createPayment, folderRole, deletePayment, getPayment, getProject, reviewPayment, setPaymentProof, updatePayment } from "@/lib/db/expenses";
import { getActivity, linkMilestonePayment } from "@/lib/db/expenseActivities";
import { createNotification } from "@/lib/db/repo";
import { cleanText, folderJson, isDate, loadFolder, notifyFolderAdmins, overpaymentError, parseAmount, rupees, saveUpload } from "@/lib/expenseApi";
import { fail, readJson } from "@/lib/http";
import { removeFile } from "@/lib/uploads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** A project the user may record payments on: any for admins, only their own for members. */
function projectFor(ctx, projectId) {
  const project = getProject(ctx.folderId, Number(projectId));
  return project && (ctx.isAdmin || project.onboardedBy === ctx.user.id) ? project : null;
}

/** Admins always; members only their own entries still waiting for verification. */
const canChange = (ctx, payment) => ctx.isAdmin || (payment.createdBy === ctx.user.id && payment.status === "pending");

/**
 * Multipart form: projectId, amount, paymentDate, type, mode, reference?, notes?, proof? (file), removeProof?.
 * With paymentId it edits that payment, otherwise it records one. An admin's entry is verified at once;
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

  const paymentId = Number(field("paymentId"));
  const existing = paymentId ? getPayment(ctx.folderId, paymentId) : null;
  if (paymentId && (!existing || !projectFor(ctx, existing.projectId))) return fail("Payment not found.", 404);
  if (existing && !canChange(ctx, existing)) return fail("Only a folder admin can change a verified or rejected payment.", 403);

  const project = projectFor(ctx, field("projectId") ?? existing?.projectId);
  if (!project) return fail("Choose one of your projects.", 404);
  if (project.cancelledAt && !existing) return fail("This deal is cancelled. Reopen it to record payments.");

  const amount = parseAmount(field("amount"));
  if (!amount) return fail("Enter an amount greater than zero.");
  // A rejected payment doesn't count towards the total, so editing one can't overshoot it.
  if (existing?.status !== "rejected") {
    const over = overpaymentError(project, amount, existing?.id);
    if (over) return fail(over);
  }
  const paymentDate = field("paymentDate");
  if (!isDate(paymentDate)) return fail("Enter a valid date.");
  const type = PAYMENT_TYPES.includes(field("type")) ? field("type") : "installment";
  const mode = PAYMENT_MODES.includes(field("mode")) ? field("mode") : "bank";
  const reference = cleanText(field("reference"), 80) ?? null;
  const notes = cleanText(field("notes"), 1000) ?? null;
  // Who received the money: a folder member, or left blank. Not sent means the recorder (or, on edit, unchanged).
  let receivedBy;
  if (field("receivedBy") !== undefined) {
    receivedBy = field("receivedBy") ? Number(field("receivedBy")) : null;
    if (receivedBy && !folderRole(ctx.folderId, receivedBy)) return fail("Choose a member of this folder as the receiver.");
  }

  const { file: proof, error } = await saveUpload(form.get("proof"));
  if (error) return fail(error);

  if (existing) {
    updatePayment(existing.id, { projectId: project.id, amount, paymentDate, type, mode, reference, notes, receivedBy });
    if (proof || field("removeProof") === "1") {
      const old = setPaymentProof(existing.id, proof ?? null);
      if (old) removeFile(old);
    }
    return folderJson(ctx.folderId, ctx.user.id);
  }

  const newPaymentId = createPayment({ projectId: project.id, amount, paymentDate, type, mode, reference, notes, receivedBy, proof, status: ctx.isAdmin ? "verified" : "pending", createdBy: ctx.user.id });
  // Recorded for an activity's milestone: link it, so the activity shows the milestone as received.
  const activity = field("activityId") ? getActivity(ctx.folderId, Number(field("activityId"))) : null;
  if (activity && activity.projectId === project.id) linkMilestonePayment(activity.id, newPaymentId);
  if (!ctx.isAdmin) {
    notifyFolderAdmins(ctx.folderId, ctx.user.id, {
      title: "Payment awaiting verification",
      message: `${ctx.user.name} recorded ${rupees(amount)} received for ${project.name}`,
      link: `/expenses/${ctx.folderId}?tab=payments`,
    });
  }
  return folderJson(ctx.folderId, ctx.user.id, 201);
}

/** Folder admins: { paymentId, status: 'verified' | 'rejected' | 'pending', note? }. */
export async function PATCH(request, { params }) {
  const ctx = await loadFolder(request, params, { admin: true });
  if (ctx.error) return ctx.error;
  const body = await readJson(request);
  const payment = body ? getPayment(ctx.folderId, Number(body.paymentId)) : null;
  if (!payment) return fail("Payment not found.", 404);
  if (!["verified", "rejected", "pending"].includes(body.status)) return fail("Invalid status.");
  // Bringing a rejected payment back makes it count again.
  if (payment.status === "rejected" && body.status !== "rejected") {
    const over = overpaymentError(getProject(ctx.folderId, payment.projectId), payment.amount, payment.id);
    if (over) return fail(over);
  }

  reviewPayment(payment.id, body.status, ctx.user.id, cleanText(body.note, 300) ?? null);
  if (body.status !== "pending" && payment.createdBy && payment.createdBy !== ctx.user.id) {
    try {
      createNotification({
        userId: payment.createdBy,
        title: body.status === "verified" ? "Payment verified" : "Payment rejected",
        message: `${ctx.user.name} ${body.status} the ${rupees(payment.amount)} payment you recorded${body.note ? `: ${String(body.note).slice(0, 120)}` : ""}`,
        link: `/expenses/${ctx.folderId}?tab=payments`,
      });
    } catch (err) {
      console.error("Failed to notify payment recorder:", err);
    }
  }
  return folderJson(ctx.folderId, ctx.user.id);
}

export async function DELETE(request, { params }) {
  const ctx = await loadFolder(request, params);
  if (ctx.error) return ctx.error;
  const payment = getPayment(ctx.folderId, Number(new URL(request.url).searchParams.get("paymentId")));
  if (!payment || !projectFor(ctx, payment.projectId)) return fail("Payment not found.", 404);
  if (!canChange(ctx, payment)) return fail("Only a folder admin can delete a verified or rejected payment.", 403);
  const stored = deletePayment(payment.id);
  if (stored) removeFile(stored);
  return folderJson(ctx.folderId, ctx.user.id);
}
