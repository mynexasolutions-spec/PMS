// Server-side access checks shared by the API routes: who may see or change a project's data.
// "Member" always means an accepted member or the project's creator; a pending invitation gives no access.
import { getTask, getTodo, isProjectAdmin, isProjectMember } from "./db/repo.js";

/** Workspace admin: the global role, not a Project Admin. */
export const isWorkspaceAdmin = (user) => user?.role === "admin";

export const canSeeProject = (user, projectId) => Boolean(user && projectId != null && isProjectMember(projectId, user.id));

export const canManageProject = (user, projectId) => Boolean(user && projectId != null && isProjectAdmin(projectId, user.id));

/** Personal tasks: their creator and assignee. Project tasks: the project's members. */
export function canSeeTask(user, task) {
  if (!user || !task) return false;
  if (task.projectId == null) return task.createdBy === user.id || task.assigneeId === user.id;
  return canSeeProject(user, task.projectId);
}

/** Assignee, creator, a Project Admin of the task's project, or a workspace admin. */
export function canEditTask(user, task) {
  if (!user || !task) return false;
  if (isWorkspaceAdmin(user)) return true;
  if (task.assigneeId === user.id || task.createdBy === user.id) return true;
  return task.projectId != null && canManageProject(user, task.projectId);
}

/** Creator, a Project Admin of the task's project, or a workspace admin. */
export function canDeleteTask(user, task) {
  if (!user || !task) return false;
  if (isWorkspaceAdmin(user)) return true;
  if (task.createdBy != null && task.createdBy === user.id) return true;
  return task.projectId != null && canManageProject(user, task.projectId);
}

/** A to-do's assignee and creator, plus the members of its project. */
export function canSeeTodo(user, todo) {
  if (!user || !todo) return false;
  if (todo.assigneeId === user.id || todo.createdBy === user.id) return true;
  return todo.projectId != null && canSeeProject(user, todo.projectId);
}

/** Comment threads: a task or to-do thread follows that item's access; day threads are shared by the workspace. */
export function canUseThread(user, scope, ref) {
  if (scope === "day") return true;
  if (!/^\d+$/.test(ref)) return false;
  if (scope === "task") return canSeeTask(user, getTask(Number(ref)));
  if (scope === "todo") return canSeeTodo(user, getTodo(Number(ref)));
  return false;
}
