// The tools the AI task agent may call. Each runs as the signed-in user and applies the same
// access rules as /api/tasks: only projects the user belongs to, only tasks they may edit.
import {
  createNotification,
  createTask,
  getProjects,
  getTask,
  getTasks,
  updateTask,
} from "@/lib/db/repo";
import { getUser, listUsers } from "@/lib/db/users";
import { DATE_RE, PRIORITIES, TASK_STATUSES, TASK_TYPES } from "@/lib/constants";
import { can, isProjectMember } from "@/lib/permissions";

const MAX_BULK = 25;
const MAX_LIST = 40;

// ---------- schemas sent to the model (OpenAI / Groq tool format) ----------

const taskFields = {
  title: { type: "string", description: "Short, actionable task title." },
  description: { type: "string", description: "Optional details / acceptance notes." },
  type: { type: "string", enum: TASK_TYPES.filter((t) => t !== "Subtask"), description: "Default: Task." },
  status: { type: "string", enum: TASK_STATUSES, description: "Kanban column. Default: todo." },
  priority: { type: "string", enum: PRIORITIES, description: "Default: medium." },
  assignee: { type: "string", description: "Name or email of a project member. Omit to leave unassigned. Use \"me\" for the current user." },
  start_date: { type: "string", description: "YYYY-MM-DD" },
  due_date: { type: "string", description: "YYYY-MM-DD" },
  estimate_hours: { type: "number" },
  category: { type: "string" },
  parent_task: { type: "string", description: "Issue key (e.g. NX-104) of a parent task, to create this as a subtask." },
};

const fn = (name, description, properties, required = []) => ({
  type: "function",
  function: { name, description, parameters: { type: "object", properties, required } },
});

export const TOOL_SCHEMAS = [
  fn("list_projects", "List the projects the user belongs to, with ids, names and members.", {}),
  fn(
    "list_tasks",
    "List tasks the user can see. Use it before updating, moving, assigning or deleting tasks so you know their issue keys.",
    {
      project_id: { type: "integer", description: "Only tasks of this project." },
      status: { type: "string", enum: TASK_STATUSES },
      assignee: { type: "string", description: "Name, email or \"me\"." },
      search: { type: "string", description: "Text to look for in title or description." },
    },
  ),
  fn(
    "create_tasks",
    `Create one or more tasks (max ${MAX_BULK} per call) in a project. Split a user's list or paragraph into separate, clear tasks.`,
    {
      project_id: { type: "integer", description: "Project id from list_projects. Omit only for a personal task." },
      tasks: { type: "array", items: { type: "object", properties: taskFields, required: ["title"] } },
    },
    ["tasks"],
  ),
  fn(
    "update_task",
    "Change fields of an existing task: title, description, status (move on the Kanban), priority, assignee, dates, hours, blocker reason.",
    {
      task: { type: "string", description: "Issue key like NX-104 (or numeric id)." },
      title: taskFields.title,
      description: taskFields.description,
      type: taskFields.type,
      status: taskFields.status,
      priority: taskFields.priority,
      assignee: { type: "string", description: "Name, email or \"me\"; \"none\" to unassign." },
      start_date: taskFields.start_date,
      due_date: { type: "string", description: "YYYY-MM-DD, or \"none\" to clear." },
      estimate_hours: taskFields.estimate_hours,
      logged_hours: { type: "number" },
      blocker_reason: { type: "string", description: "Why it is blocked (use with status blocked)." },
    },
    ["task"],
  ),
  fn(
    "delete_tasks",
    "Request deletion of tasks. The user must confirm in the UI before anything is deleted; tell them so.",
    { tasks: { type: "array", items: { type: "string" }, description: "Issue keys or ids." } },
    ["tasks"],
  ),
];

// ---------- helpers ----------

const isManagerRole = (user) => user.role === "admin" || user.role === "manager";

function myProjects(user) {
  return getProjects().filter((p) => !p.isVaultOnly && isProjectMember(user, p));
}

function canSeeTask(user, task, projectIds) {
  if (!task) return false;
  if (task.projectId == null) return task.createdBy === user.id || task.assigneeId === user.id;
  return projectIds.has(task.projectId);
}

function findTask(user, ref, projectIds) {
  const raw = String(ref ?? "").trim();
  if (!raw) return null;
  const all = getTasks();
  const byKey = all.find((t) => t.issueKey?.toLowerCase() === raw.toLowerCase());
  const task = byKey ?? (/^\d+$/.test(raw) ? all.find((t) => t.id === Number(raw)) : null);
  return canSeeTask(user, task, projectIds) ? task : null;
}

/** Resolves a name / email / "me" to a user id. Returns { id } or { error }. */
function resolveAssignee(user, value, project) {
  const text = String(value ?? "").trim().toLowerCase();
  if (!text || text === "none" || text === "unassigned") return { id: null };
  if (text === "me" || text === "myself" || text === "mujhe") return { id: user.id };

  const pool = project
    ? project.members.filter((m) => m.status !== "pending" && m.active !== 0).map((m) => ({ id: m.userId, name: m.name, email: m.email }))
    : listUsers().filter((u) => u.active).map((u) => ({ id: u.id, name: u.name, email: u.email }));

  const exact = pool.filter((p) => p.email?.toLowerCase() === text || p.name?.toLowerCase() === text);
  const partial = exact.length ? exact : pool.filter((p) => p.name?.toLowerCase().split(/\s+/).some((part) => part.startsWith(text)) || p.name?.toLowerCase().includes(text));
  if (partial.length === 1) return { id: partial[0].id };
  if (partial.length > 1) return { error: `"${value}" matches several people: ${partial.map((p) => p.name).join(", ")}. Ask which one.` };
  return { error: `No ${project ? "member of this project" : "active user"} called "${value}". Members: ${pool.map((p) => p.name).join(", ") || "none"}.` };
}

const validDate = (value) => typeof value === "string" && DATE_RE.test(value);

function notifyAssignee(actor, task, assigneeId, title) {
  if (!assigneeId || assigneeId === actor.id) return;
  try {
    createNotification({
      userId: assigneeId,
      title,
      message: `${actor.name} assigned you to task "${task.issueKey}: ${task.title}"`,
      link: task.projectId ? `/projects/${task.projectId}` : "/",
    });
  } catch (err) {
    console.error("Failed to create notification:", err);
  }
}

const brief = (t) => ({
  key: t.issueKey,
  title: t.title,
  status: t.status,
  priority: t.priority,
  type: t.type,
  project: t.projectName ?? "Personal",
  assignee: t.assigneeId ? getUser(t.assigneeId)?.name ?? null : null,
  due: t.dueAt ? String(t.dueAt).slice(0, 10) : null,
  parent: t.parentKey ?? null,
});

// ---------- tool implementations ----------

function listProjectsTool(user) {
  return {
    projects: myProjects(user).map((p) => ({
      id: p.id,
      name: p.name,
      stage: p.stage,
      members: p.members.filter((m) => m.status !== "pending").map((m) => m.name),
    })),
  };
}

function listTasksTool(user, args) {
  const projects = myProjects(user);
  const projectIds = new Set(projects.map((p) => p.id));
  let tasks = getTasks().filter((t) => canSeeTask(user, t, projectIds));
  if (args.project_id != null) tasks = tasks.filter((t) => t.projectId === Number(args.project_id));
  if (args.status) tasks = tasks.filter((t) => t.status === args.status);
  if (args.assignee) {
    const project = args.project_id != null ? projects.find((p) => p.id === Number(args.project_id)) : null;
    const who = resolveAssignee(user, args.assignee, project);
    if (who.error) return { error: who.error };
    tasks = tasks.filter((t) => t.assigneeId === who.id);
  }
  if (args.search) {
    const q = String(args.search).toLowerCase();
    tasks = tasks.filter((t) => `${t.title} ${t.description ?? ""}`.toLowerCase().includes(q));
  }
  const rows = tasks.slice(0, MAX_LIST).map((t) => {
    const row = brief(t);
    if (args.project_id != null) delete row.project;
    if (args.status) delete row.status;
    for (const key of Object.keys(row)) if (row[key] == null) delete row[key];
    return row;
  });
  return { total: tasks.length, tasks: rows, ...(tasks.length > MAX_LIST ? { note: "Truncated; narrow with status, assignee or search." } : {}) };
}

function createTasksTool(user, args, effects) {
  const projects = myProjects(user);
  const projectIds = new Set(projects.map((p) => p.id));
  let project = null;
  if (args.project_id != null) {
    project = projects.find((p) => p.id === Number(args.project_id));
    if (!project) return { error: "That project does not exist or you are not a member. Call list_projects." };
  }
  const items = Array.isArray(args.tasks) ? args.tasks.slice(0, MAX_BULK) : [];
  if (!items.length) return { error: "No tasks given." };

  const created = [];
  const errors = [];
  for (const item of items) {
    const title = typeof item?.title === "string" ? item.title.trim().slice(0, 200) : "";
    if (!title) {
      errors.push("A task without a title was skipped.");
      continue;
    }
    let assigneeId = project ? null : user.id;
    if (item.assignee) {
      const who = resolveAssignee(user, item.assignee, project);
      if (who.error) {
        errors.push(`${title}: ${who.error}`);
        continue;
      }
      assigneeId = who.id;
    }
    let parentId = null;
    if (item.parent_task) {
      const parent = findTask(user, item.parent_task, projectIds);
      if (!parent) {
        errors.push(`${title}: parent task ${item.parent_task} not found.`);
        continue;
      }
      parentId = parent.id;
    }
    const task = createTask({
      title,
      description: typeof item.description === "string" ? item.description.trim() : "",
      category: typeof item.category === "string" ? item.category.trim() || null : null,
      type: parentId ? "Subtask" : TASK_TYPES.includes(item.type) ? item.type : "Task",
      status: TASK_STATUSES.includes(item.status) ? item.status : "todo",
      priority: PRIORITIES.includes(item.priority) ? item.priority : "medium",
      projectId: project?.id ?? null,
      parentId,
      assigneeId,
      createdBy: user.id,
      startDate: validDate(item.start_date) ? item.start_date : null,
      dueAt: validDate(item.due_date) ? item.due_date : null,
      estimateHours: Number(item.estimate_hours) >= 0 ? Number(item.estimate_hours) : 0,
      loggedHours: 0,
      blockerReason: null,
    });
    notifyAssignee(user, task, assigneeId, "New Task Assigned");
    effects.changed = true;
    effects.log.push(`${task.issueKey} "${task.title}" created`);
    created.push(brief(task));
  }
  return { created, errors };
}

function updateTaskTool(user, args, effects) {
  const projects = myProjects(user);
  const projectIds = new Set(projects.map((p) => p.id));
  const task = findTask(user, args.task, projectIds);
  if (!task) return { error: `Task ${args.task} not found or not visible to you. Call list_tasks.` };

  const manager = isManagerRole(user);
  const projectAdmin = task.projectId != null && can.manageProject(user, projects.find((p) => p.id === task.projectId));
  if (!manager && !projectAdmin && task.assigneeId !== user.id && task.createdBy !== user.id) {
    return { error: `You can only update tasks assigned to you or created by you (${task.issueKey}).` };
  }

  const patch = {};
  if (typeof args.title === "string" && args.title.trim()) patch.title = args.title.trim().slice(0, 200);
  if (typeof args.description === "string") patch.description = args.description.trim();
  if (args.type !== undefined) {
    if (!TASK_TYPES.includes(args.type)) return { error: "Invalid type." };
    patch.type = args.type;
  }
  if (args.status !== undefined) {
    if (!TASK_STATUSES.includes(args.status)) return { error: `Invalid status. Use one of ${TASK_STATUSES.join(", ")}.` };
    patch.status = args.status;
  }
  if (args.priority !== undefined) {
    if (!PRIORITIES.includes(args.priority)) return { error: "Invalid priority." };
    patch.priority = args.priority;
  }
  if (args.assignee !== undefined) {
    const project = task.projectId != null ? projects.find((p) => p.id === task.projectId) : null;
    const who = resolveAssignee(user, args.assignee, project);
    if (who.error) return { error: who.error };
    if (!manager && !projectAdmin && who.id !== user.id && who.id !== task.assigneeId) {
      return { error: "Only managers or project admins can assign tasks to other people." };
    }
    patch.assigneeId = who.id;
  }
  if (args.start_date !== undefined) patch.startDate = validDate(args.start_date) ? args.start_date : null;
  if (args.due_date !== undefined) patch.dueAt = validDate(args.due_date) ? args.due_date : null;
  if (Number(args.estimate_hours) >= 0 && args.estimate_hours !== undefined) patch.estimateHours = Number(args.estimate_hours);
  if (Number(args.logged_hours) >= 0 && args.logged_hours !== undefined) patch.loggedHours = Number(args.logged_hours);
  if (typeof args.blocker_reason === "string") patch.blockerReason = args.blocker_reason.trim() || null;

  if (!Object.keys(patch).length) return { error: "Nothing to change." };
  const updated = updateTask(task.id, patch);
  if (patch.assigneeId && patch.assigneeId !== task.assigneeId) notifyAssignee(user, updated, patch.assigneeId, "Task Assigned");
  effects.changed = true;
  effects.log.push(`${updated.issueKey} updated (${Object.keys(patch).join(", ")})`);
  return { updated: brief(updated) };
}

function deleteTasksTool(user, args, effects) {
  const projects = myProjects(user);
  const projectIds = new Set(projects.map((p) => p.id));
  const refs = Array.isArray(args.tasks) ? args.tasks.slice(0, MAX_BULK) : [];
  const pending = [];
  const errors = [];
  for (const ref of refs) {
    const task = findTask(user, ref, projectIds);
    if (!task) {
      errors.push(`${ref}: not found.`);
      continue;
    }
    const project = task.projectId != null ? projects.find((p) => p.id === task.projectId) : null;
    if (!can.deleteTask(user, task, project)) {
      errors.push(`${task.issueKey}: only its creator or a project admin can delete it.`);
      continue;
    }
    if (!effects.pendingDeletes.some((t) => t.id === task.id)) {
      effects.pendingDeletes.push({ id: task.id, issueKey: task.issueKey, title: task.title });
    }
    pending.push(task.issueKey);
    effects.log.push(`${task.issueKey} awaiting your delete confirmation`);
  }
  return { awaiting_user_confirmation: pending, errors, note: "Nothing deleted yet; the user must confirm in the UI." };
}

const HANDLERS = {
  list_projects: listProjectsTool,
  list_tasks: listTasksTool,
  create_tasks: createTasksTool,
  update_task: updateTaskTool,
  delete_tasks: deleteTasksTool,
};

/** Runs one tool call; always returns a JSON-serialisable result (errors included). */
export function runTool(user, name, args, effects) {
  const handler = HANDLERS[name];
  if (!handler) return { error: `Unknown tool ${name}.` };
  try {
    return handler(user, args && typeof args === "object" ? args : {}, effects);
  } catch (err) {
    console.error(`AI tool ${name} failed:`, err);
    return { error: `Tool failed: ${err?.message || err}` };
  }
}

export { myProjects };
