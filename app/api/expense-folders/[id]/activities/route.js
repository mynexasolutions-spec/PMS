import { ACTIVITY_STATUSES, createActivity, deleteActivity, getActivity, reorderActivities, updateActivity } from "@/lib/db/expenseActivities";
import { getProject } from "@/lib/db/expenses";
import { cleanText, folderJson, isDate, loadFolder, parseAmount } from "@/lib/expenseApi";
import { fail, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** A project whose activities this user may change: any for admins, only their own for members. */
function projectFor(ctx, projectId) {
  const project = getProject(ctx.folderId, Number(projectId));
  return project && (ctx.isAdmin || project.onboardedBy === ctx.user.id) ? project : null;
}

/** Reads the editable fields. Returns { patch } or { error }. */
function readFields(body, creating) {
  const patch = {};
  if (creating || body.title !== undefined) {
    patch.title = cleanText(body.title, 120);
    if (!patch.title) return { error: "Give the activity a name." };
  }
  if (body.status !== undefined) {
    if (!ACTIVITY_STATUSES.includes(body.status)) return { error: "Invalid status." };
    patch.status = body.status;
  }
  if (body.dueDate !== undefined) {
    if (body.dueDate && !isDate(body.dueDate)) return { error: "Enter a valid due date." };
    patch.dueDate = body.dueDate || null;
  }
  if (body.notes !== undefined) patch.notes = cleanText(body.notes, 1000);
  if (body.milestoneAmount !== undefined) {
    const amount = parseAmount(body.milestoneAmount);
    if (Number.isNaN(amount)) return { error: "Enter a valid milestone amount." };
    patch.milestoneAmount = amount ?? 0;
  }
  return { patch };
}

/** { projectId, title, dueDate?, notes?, milestoneAmount? } adds an activity at the end of the project's list. */
export async function POST(request, { params }) {
  const ctx = await loadFolder(request, params);
  if (ctx.error) return ctx.error;
  const body = await readJson(request);
  const project = body ? projectFor(ctx, body.projectId) : null;
  if (!project) return fail("Project not found.", 404);
  const { patch, error } = readFields(body, true);
  if (error) return fail(error);
  createActivity({ projectId: project.id, ...patch, createdBy: ctx.user.id });
  return folderJson(ctx.folderId, ctx.user.id, 201);
}

/** { activityId, ...fields } edits one activity; { projectId, order: [ids] } reorders a project's list. */
export async function PATCH(request, { params }) {
  const ctx = await loadFolder(request, params);
  if (ctx.error) return ctx.error;
  const body = await readJson(request);
  if (!body) return fail("Invalid request.");

  if (Array.isArray(body.order)) {
    const project = projectFor(ctx, body.projectId);
    if (!project) return fail("Project not found.", 404);
    reorderActivities(project.id, body.order.slice(0, 500));
    return folderJson(ctx.folderId, ctx.user.id);
  }

  const activity = getActivity(ctx.folderId, Number(body.activityId));
  if (!activity || !projectFor(ctx, activity.projectId)) return fail("Activity not found.", 404);
  const { patch, error } = readFields(body, false);
  if (error) return fail(error);
  updateActivity(activity.id, patch);
  return folderJson(ctx.folderId, ctx.user.id);
}

export async function DELETE(request, { params }) {
  const ctx = await loadFolder(request, params);
  if (ctx.error) return ctx.error;
  const activity = getActivity(ctx.folderId, Number(new URL(request.url).searchParams.get("activityId")));
  if (!activity || !projectFor(ctx, activity.projectId)) return fail("Activity not found.", 404);
  deleteActivity(activity.id);
  return folderJson(ctx.folderId, ctx.user.id);
}
