// Who may do what. Shared by the API routes and UI.
// Projects have their own Project Admins (creator or appointed admins) and Members (WhatsApp style).
// Vault-Only containers (in My Credentials) are strictly personal to the user who created them.

export const ROLES = ["member"];
export const roleLabel = { admin: "Admin", member: "Member" };
export const MANAGER_ROLES = ["admin", "manager", "member"];

export const isProjectAdmin = (user, project) => {
  if (!user || !project) return false;
  if (project.isVaultOnly) return project.createdBy === user.id;
  if (project.isProjectAdmin) return true;
  if (project.createdBy === user.id) return true;
  return (project.members || []).some((m) => m.userId === user.id && m.role === "admin" && m.status !== "pending");
};

export const isProjectMember = (user, project) => {
  if (!user || !project) return false;
  if (project.isVaultOnly) return project.createdBy === user.id;
  if (project.createdBy === user.id) return true;
  return (project.members || []).some((m) => m.userId === user.id && m.status !== "pending");
};

// Workspace-wide powers belong to the global "admin" role only (the server checks the same thing).
export const isAdmin = (user) => user?.role === "admin";
export const isManager = (user) => user?.role === "admin";

export const can = {
  createProject: (user) => Boolean(user?.id),
  manageProjects: (user, project) => !project || isProjectAdmin(user, project),
  manageProject: (user, project) => isProjectAdmin(user, project),
  viewVault: (user, project) => isProjectMember(user, project),
  manageUsers: (user) => Boolean(user?.id),
  deleteTask: (user, task, project) =>
    isAdmin(user) || (project && isProjectAdmin(user, project)) || (task?.createdBy != null && task.createdBy === user?.id),
  /** deleteTask when you have the list of projects rather than the task's own project. */
  deleteTaskIn: (user, task, projects) =>
    can.deleteTask(user, task, task?.projectId != null ? (projects || []).find((p) => p.id === task.projectId) : null),
  deleteTodo: (user, todo, project) => (project && isProjectAdmin(user, project)) || (todo?.createdBy != null && todo.createdBy === user?.id) || (todo?.assigneeId === user?.id),
};
