import { canDeleteTask, canEditTask, canManageProject, canSeeProject, canSeeTask, isWorkspaceAdmin } from "@/lib/access";
import { authorize } from "@/lib/auth";
import { createNotification, deleteTask, getTask, updateTask } from "@/lib/db/repo";
import { getUser } from "@/lib/db/users";
import { PRIORITIES, TASK_STATUSES, TASK_TYPES } from "@/lib/constants";
import { fail, idFrom, noContent, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const isInt = (value) => value === null || Number.isInteger(value);
const isText = (value) => value === null || typeof value === "string";
const isNum = (value) => value === null || (typeof value === "number" && !isNaN(value) && value >= 0);

export async function PATCH(request, { params }) {
  const auth = await authorize(request);
  if (auth.error) return auth.error;

  const id = await idFrom(params);
  if (id === null) return fail("Invalid task id.");
  const existingTask = getTask(id);
  if (!existingTask) return fail("Task not found.", 404);

  if (!canEditTask(auth.user, existingTask)) {
    return fail("You can only update tasks assigned to you or created by you.", 403);
  }

  const body = await readJson(request);
  if (!body) return fail("Invalid request.");
  // Workspace admins, Project Admins and the task's creator may assign it to anyone; others only to themselves.
  const canReassign =
    isWorkspaceAdmin(auth.user) ||
    existingTask.createdBy === auth.user.id ||
    (existingTask.projectId != null && canManageProject(auth.user, existingTask.projectId));
  if (!canReassign && body.assigneeId !== undefined && body.assigneeId !== auth.user.id) {
    return fail("Only the task's creator or a Project Admin can reassign it to someone else.", 403);
  }
  if (body.title !== undefined && !(typeof body.title === "string" && body.title.trim())) return fail("A title is required.");
  if (body.type !== undefined && !TASK_TYPES.includes(body.type)) return fail("Invalid task type.");
  if (body.status !== undefined && !TASK_STATUSES.includes(body.status)) return fail("Invalid status.");
  if (body.priority !== undefined && !PRIORITIES.includes(body.priority)) return fail("Invalid priority.");
  if (body.projectId !== undefined && !isInt(body.projectId)) return fail("Invalid project.");
  if (body.parentId !== undefined && !isInt(body.parentId)) return fail("Invalid parent task.");
  if (body.position !== undefined && !Number.isInteger(body.position)) return fail("Invalid position.");
  if (body.startDate !== undefined && !isText(body.startDate)) return fail("Invalid start date.");
  if (body.dueAt !== undefined && !isText(body.dueAt)) return fail("Invalid due date.");
  if (body.estimateHours !== undefined && !isNum(body.estimateHours)) return fail("Invalid estimated hours.");
  if (body.loggedHours !== undefined && !isNum(body.loggedHours)) return fail("Invalid logged hours.");
  if (body.blockerReason !== undefined && !isText(body.blockerReason)) return fail("Invalid blocker reason.");
  if (body.category !== undefined && !isText(body.category)) return fail("Invalid category.");
  if (body.description !== undefined && !isText(body.description)) return fail("Invalid description.");
  if (body.assigneeId != null && !(Number.isInteger(body.assigneeId) && getUser(body.assigneeId)?.active)) return fail("Choose an active team member to assign this to.");
  if (body.projectId != null && body.projectId !== existingTask.projectId && !canSeeProject(auth.user, body.projectId)) {
    return fail("You can only move a task into a project you are a member of.", 403);
  }
  if (body.parentId != null) {
    if (body.parentId === id) return fail("A task cannot be its own parent.");
    const parent = getTask(body.parentId);
    if (!parent || !canSeeTask(auth.user, parent)) return fail("Parent task not found.", 404);
  }

  const sanitizedBody = { ...body };
  if (sanitizedBody.category !== undefined && typeof sanitizedBody.category === "string") {
    sanitizedBody.category = sanitizedBody.category.trim() || null;
  }
  if (typeof sanitizedBody.description === "string") {
    sanitizedBody.description = sanitizedBody.description.trim() || null;
  }

  const task = updateTask(id, sanitizedBody);
  if (!task) return fail("No valid fields supplied.");
  if (body.assigneeId && Number(body.assigneeId) !== existingTask.assigneeId) {
    try {
      createNotification({
        userId: Number(body.assigneeId),
        title: "Task Assigned",
        message: `${auth.user.name} assigned you to task "${task.issueKey}: ${task.title}"`,
        link: task.projectId ? `/projects/${task.projectId}` : "/",
      });
    } catch (err) {
      console.error("Failed to create notification:", err);
    }
  }
  return Response.json({ task });
}

export async function DELETE(request, { params }) {
  const auth = await authorize(request);
  if (auth.error) return auth.error;

  const id = await idFrom(params);
  if (id === null) return fail("Invalid task id.");
  const task = getTask(id);
  if (!task) return fail("Task not found.", 404);
  if (!canDeleteTask(auth.user, task)) return fail("Only the person who created a task, or a Project Admin, can delete it.", 403);

  deleteTask(id);
  return noContent();
}
