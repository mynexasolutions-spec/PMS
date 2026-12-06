"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { request, upload } from "@/lib/api";
import { daysBetween, shiftDate, startOfDay, toLocalDate } from "@/lib/datetime";

const AppContext = createContext(null);

export function useApp() {
  return useContext(AppContext);
}

const sortTodos = (list) =>
  [...list].sort(
    (a, b) =>
      a.todoDate.localeCompare(b.todoDate) ||
      (a.startTime ?? "99:99").localeCompare(b.startTime ?? "99:99") ||
      a.id - b.id,
  );

const sortSticky = (list) => [...list].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.id - a.id);

/** Holds all workspace data and the actions that change it, shared by every page. */
export function AppProvider({ initial, children }) {
  const router = useRouter();
  const pathname = usePathname();

  const [tasks, setTasks] = useState(initial.tasks);
  const [projects, setProjects] = useState(initial.projects);
  const [notes, setNotes] = useState(initial.notes);
  const [todos, setTodos] = useState(initial.todos);
  const [sticky, setSticky] = useState(initial.sticky);
  const [focusItems, setFocusItems] = useState(initial.focus);
  const [users, setUsers] = useState(initial.users);
  const [collaborators, setCollaborators] = useState(initial.collaborators ?? []);
  const [collaboratorRequests, setCollaboratorRequests] = useState(initial.collaboratorRequests ?? { incoming: [], outgoing: [] });
  const [projectInvites, setProjectInvites] = useState(initial.projectInvites ?? []);
  const [commentCounts, setCommentCounts] = useState(initial.commentCounts);
  const [notifications, setNotifications] = useState(initial.notifications ?? []);
  const [actionRequests, setActionRequests] = useState(initial.actionRequests ?? []);
  const [expenseNav, setExpenseNav] = useState(Boolean(initial.expenseNav));
  const [expenseInvites, setExpenseInvites] = useState(initial.expenseInvites ?? []);
  const currentUser = initial.user;

  const [query, setQuery] = useState("");
  const [toast, setToast] = useState("");
  const [now, setNow] = useState(null);
  const [todayDate, setTodayDate] = useState(initial.today);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const [issueModal, setIssueModal] = useState(null); // { parent } while open
  const [taskDetailId, setTaskDetailId] = useState(null);
  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [stickyModalOpen, setStickyModalOpen] = useState(false);
  const [dialogState, setDialogState] = useState(null);

  const confirmDialog = (options) => {
    return new Promise((resolve) => {
      const opts = typeof options === "string" ? { message: options } : (options || {});
      const isDelete = /(delete|remove|destroy|trash|deleting)/i.test(opts.message || opts.title || "");
      setDialogState({
        isOpen: true,
        mode: "confirm",
        variant: opts.variant || opts.type || (isDelete ? "danger" : "warning"),
        title: opts.title || (isDelete ? "Confirm Deletion" : "Please Confirm"),
        message: opts.message || "",
        confirmText: opts.confirmText || (isDelete ? "Delete" : "Confirm"),
        cancelText: opts.cancelText || "Cancel",
        resolve,
      });
    });
  };

  const alertDialog = (options) => {
    return new Promise((resolve) => {
      const opts = typeof options === "string" ? { message: options } : (options || {});
      setDialogState({
        isOpen: true,
        mode: "alert",
        variant: opts.variant || opts.type || "info",
        title: opts.title || "Notice",
        message: opts.message || "",
        confirmText: opts.confirmText || opts.buttonText || "Got it",
        cancelText: null,
        resolve,
      });
    });
  };

  const closeDialog = (confirmed = false) => {
    if (dialogState?.resolve) {
      dialogState.resolve(confirmed);
    }
    setDialogState(null);
  };

  // Browser-local time is only known after mount, so the server and first client render match.
  useEffect(() => {
    const tick = () => {
      const current = new Date();
      setNow(current);
      setTodayDate(toLocalDate(current));
    };
    const first = window.setTimeout(tick, 0);
    const interval = window.setInterval(tick, 60_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(""), 2400);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  useEffect(() => {
    setQuery("");
    setSidebarOpen(false);
  }, [pathname]);

  const notify = setToast;

  // ---------- notifications ----------

  async function markNotificationAsRead(id) {
    setNotifications((current) => current.map((n) => (n.id === id ? { ...n, read: true } : n)));
    await request(`/api/notifications/${id}`, "PATCH");
  }

  async function markAllNotificationsAsRead() {
    setNotifications((current) => current.map((n) => ({ ...n, read: true })));
    await request("/api/notifications", "PATCH");
  }

  async function refreshNotifications() {
    const { ok, data } = await request("/api/notifications", "GET");
    if (ok && data?.notifications) {
      setNotifications(data.notifications);
    }
    refreshProjectInvites();
  }

  useEffect(() => {
    if (!currentUser) return;
    refreshNotifications();
    const interval = window.setInterval(refreshNotifications, 10_000);
    window.addEventListener("focus", refreshNotifications);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refreshNotifications);
    };
  }, [currentUser]);

  // The superadmin can switch Expense Management on or off at any time: re-check when the window regains focus.
  useEffect(() => {
    if (!currentUser) return;
    window.addEventListener("focus", refreshExpenseAccess);
    return () => window.removeEventListener("focus", refreshExpenseAccess);
  }, [currentUser]);


  // ---------- tasks ----------

  async function updateTask(id, update) {
    const previous = tasks;
    setTasks((current) => current.map((task) => (task.id === id ? { ...task, ...update } : task)));
    const { ok, data } = await request(`/api/tasks/${id}`, "PATCH", update);
    if (!ok) {
      setTasks(previous);
      notify(data?.error ?? "The task could not be updated.");
      return;
    }
    setTasks((current) => current.map((task) => (task.id === id ? data.task : task)));
  }

  async function createIssue(form) {
    const { ok, data } = await request("/api/tasks", "POST", {
      ...form,
      startDate: form.startDate || null,
      dueAt: form.dueAt || null,
    });
    if (!ok) {
      notify(data?.error ?? "The task could not be created.");
      return false;
    }
    setTasks((current) => [...current, data.task]);
    notify(`${data.task.issueKey} created successfully.`);
    return true;
  }

  // Re-reads every task the user can see (used after the AI assistant changes tasks on the server).
  async function reloadTasks() {
    const { ok, data } = await request("/api/tasks");
    if (ok && Array.isArray(data?.tasks)) setTasks(data.tasks);
  }

  async function deleteTask(task) {
    const { ok } = await request(`/api/tasks/${task.id}`, "DELETE");
    if (!ok) return;
    // The database un-links children (parent_id -> NULL); mirror that locally.
    setTasks((current) =>
      current
        .filter((item) => item.id !== task.id)
        .map((item) => (item.parentId === task.id ? { ...item, parentId: null, parentKey: null, parentTitle: null } : item)),
    );
    notify(`${task.issueKey} removed.`);
  }

  // ---------- projects ----------

  async function createProject(name, color, description = "", assigneeId = null) {
    const { ok, data } = await request("/api/projects", "POST", { name, color, description, assigneeId });
    if (!ok) {
      notify(data?.error ?? "The project could not be created.");
      return null;
    }
    setProjects((current) => [...current, data.project]);
    refreshNotifications();
    notify(`${data.project.name} created.`);
    return data.project;
  }

  /** Changes a project's stage (or name, description, colour) with an optimistic update. */
  async function updateProject(id, patch) {
    const previous = projects;
    setProjects((current) => current.map((project) => (project.id === id ? { ...project, ...patch } : project)));
    const { ok, data } = await request(`/api/projects/${id}`, "PATCH", patch);
    if (!ok) {
      setProjects(previous);
      notify(data?.error ?? "The project could not be updated.");
      return false;
    }
    setProjects((current) => current.map((project) => (project.id === id ? data.project : project)));
    refreshNotifications();
    return true;
  }

  async function deleteProject(id) {
    const previous = projects;
    setProjects((current) => current.filter((project) => project.id !== id));
    setTasks((current) => current.filter((task) => task.projectId !== id));
    const { ok, data } = await request(`/api/projects/${id}`, "DELETE");
    if (!ok) {
      setProjects(previous);
      notify(data?.error ?? "The project could not be deleted.");
      return false;
    }
    notify("Project deleted.");
    return true;
  }

  async function toggleBlacklistProject(project) {
    const nextBlacklisted = !project.isBlacklisted;
    const ok = await updateProject(project.id, { isBlacklisted: nextBlacklisted });
    if (ok) {
      notify(nextBlacklisted ? `"${project.name}" marked as blacklisted.` : `"${project.name}" restored to active.`);
    }
  }

  // ---------- team (accounts) ----------

  async function signOut() {
    await request("/api/auth/logout", "POST");
    window.location.assign("/login");
  }

  async function addUser(input) {
    const { ok, data } = await request("/api/users", "POST", input);
    if (!ok) {
      notify(data?.error ?? "The person could not be added.");
      return false;
    }
    setUsers((current) => [...current, data.user]);
    notify(`${data.user.name} added to the team.`);
    return true;
  }

  async function editUser(id, patch) {
    const { ok, data } = await request(`/api/users/${id}`, "PATCH", patch);
    if (!ok) {
      notify(data?.error ?? "The account could not be updated.");
      return false;
    }
    setUsers((current) => current.map((user) => (user.id === id ? data.user : user)));
    return true;
  }

  // ---------- collaborators ----------

  async function refreshCollaborators() {
    const { ok, data } = await request("/api/collaborators", "GET");
    if (ok && data) {
      setCollaborators(data.collaborators || []);
      setCollaboratorRequests(data.requests || { incoming: [], outgoing: [] });
    }
  }

  async function inviteCollaborator(email) {
    const { ok, data } = await request("/api/collaborators/invite", "POST", { email });
    if (!ok) {
      notify(data?.error ?? "Could not send collaborator invitation.");
      return { ok: false, error: data?.error };
    }
    notify(data?.message ?? "Invitation sent.");
    refreshCollaborators();
    return { ok: true, data };
  }

  async function respondCollaboratorRequest(connectionId, action, notificationId = null) {
    const { ok, data } = await request("/api/collaborators/respond", "POST", {
      connectionId,
      action,
      notificationId,
    });
    if (!ok) {
      notify(data?.error ?? "Could not respond to invitation.");
      return false;
    }
    notify(data?.message ?? (action === "accept" ? "Accepted!" : "Declined."));
    refreshCollaborators();
    refreshNotifications();
    return true;
  }

  async function removeCollaborator(collaboratorId) {
    const { ok, data } = await request(`/api/collaborators/${collaboratorId}`, "DELETE");
    if (!ok) {
      notify(data?.error ?? "Could not remove collaborator.");
      return false;
    }
    notify("Collaborator removed.");
    setCollaborators((current) => current.filter((c) => c.id !== collaboratorId));
    return true;
  }

  // ---------- project invitations ----------

  async function refreshProjectInvites() {
    const { ok, data } = await request("/api/invites", "GET");
    if (ok && data?.invites) {
      setProjectInvites(data.invites);
    }
  }

  async function respondProjectInvite({ projectId, action, notificationId = null }) {
    const { ok, data } = await request("/api/invites/respond", "POST", {
      projectId,
      notificationId,
      action,
    });
    if (!ok) {
      notify(data?.error ?? "Could not respond to project invitation.");
      return { ok: false, error: data?.error };
    }
    if (action === "accept") {
      notify(`Joined "${data.projectName || "project"}"!`);
      const projRes = await request("/api/projects", "GET");
      if (projRes.ok && projRes.data?.projects) {
        setProjects(projRes.data.projects);
      }
    } else {
      notify(`Declined invitation for "${data.projectName || "project"}".`);
    }
    setProjectInvites((prev) => prev.filter((inv) => inv.projectId !== projectId));
    refreshNotifications();
    refreshCollaborators();
    return { ok: true, data };
  }

  // ---------- expense management ----------

  /** Re-reads whether the sidebar shows Expense Management and the pending expense-folder invitations. */
  async function refreshExpenseAccess() {
    const { ok, data } = await request("/api/expense-folders", "GET");
    if (!ok || !data) return null;
    setExpenseNav(Boolean(data.canCreate || data.folders?.length));
    setExpenseInvites(data.invites ?? []);
    return data;
  }

  async function respondExpenseInvite({ folderId, action }) {
    const { ok, data } = await request("/api/expense-folders/invites", "POST", { folderId, action });
    if (!ok) {
      notify(data?.error ?? "Could not respond to the invitation.");
      return { ok: false };
    }
    notify(action === "accept" ? `Joined "${data.folderName}"!` : "Invitation declined.");
    setExpenseInvites((current) => current.filter((invite) => invite.folderId !== folderId));
    if (action === "accept") setExpenseNav(true);
    refreshNotifications();
    return { ok: true, data };
  }

  /** Keeps the comment badges in step after a comment is added or removed. */
  function setCommentCount(scope, ref, count) {
    setCommentCounts((current) => ({ ...current, [`${scope}:${ref}`]: count }));
  }

  // ---------- team notes ----------

  // Attachments are uploaded after the note exists (they need its id). A failed upload keeps the note.
  async function attachFiles(note, files) {
    if (!files.length) return note;
    const form = new FormData();
    files.forEach((file) => form.append("files", file));
    const { ok, data } = await upload(`/api/notes/${note.id}/attachments`, form);
    if (!ok) {
      notify(data?.error ?? "The note was saved, but its attachments could not be uploaded.");
      return note;
    }
    return { ...note, attachments: data.attachments };
  }

  async function createNote(input, files = []) {
    const { ok, data } = await request("/api/notes", "POST", input);
    if (!ok) {
      notify(data?.error ?? "The note could not be saved.");
      return false;
    }
    const note = await attachFiles(data.note, files);
    setNotes((current) => [note, ...current]);
    notify("Note saved.");
    return true;
  }

  async function updateNote(id, patch, files = []) {
    const { ok, data } = await request(`/api/notes/${id}`, "PATCH", patch);
    if (!ok) {
      notify(data?.error ?? "The note could not be updated.");
      return false;
    }
    const note = await attachFiles(data.note, files);
    setNotes((current) => [note, ...current.filter((item) => item.id !== id)]);
    notify("Note updated.");
    return true;
  }

  async function removeAttachment(noteId, attachmentId) {
    const { ok } = await request(`/api/attachments/${attachmentId}`, "DELETE");
    if (!ok) {
      notify("The attachment could not be removed.");
      return;
    }
    setNotes((current) =>
      current.map((note) => (note.id === noteId ? { ...note, attachments: note.attachments.filter((item) => item.id !== attachmentId) } : note)),
    );
  }

  async function deleteNote(id) {
    const { ok } = await request(`/api/notes/${id}`, "DELETE");
    if (!ok) return;
    setNotes((current) => current.filter((note) => note.id !== id));
    notify("Note removed.");
  }

  // ---------- daily to-dos ----------

  async function patchTodo(todo, update) {
    const previous = todos;
    setTodos((current) =>
      sortTodos(
        current.map((item) =>
          item.id === todo.id ? { ...item, ...update, done: (update.status ?? item.status) === "done" } : item,
        ),
      ),
    );
    const { ok } = await request(`/api/todos/${todo.id}`, "PATCH", update);
    if (!ok) {
      setTodos(previous);
      notify("The to-do could not be updated.");
    }
  }

  async function addTodo(input, date) {
    const { ok, data } = await request("/api/todos", "POST", { ...input, todoDate: date });
    if (!ok) {
      notify(data?.error ?? "The to-do could not be added.");
      return false;
    }
    setTodos((current) => sortTodos([...current, data.todo]));
    return true;
  }

  async function deleteTodo(todo) {
    const { ok } = await request(`/api/todos/${todo.id}`, "DELETE");
    if (!ok) return;
    setTodos((current) => current.filter((item) => item.id !== todo.id));
    notify("To-do removed.");
  }

  function postponeTodo(todo) {
    void patchTodo(todo, { todoDate: shiftDate(todo.todoDate, 1) });
    notify("Moved to tomorrow.");
  }

  async function carryOverTodos(from) {
    const { ok, data } = await request("/api/todos/carry-over", "POST", { from, to: shiftDate(from, 1) });
    if (!ok || !data?.todos) {
      notify(data?.error ?? "The tasks could not be moved.");
      return;
    }
    setTodos(data.todos);
    notify(data.moved ? `${data.moved} unfinished task${data.moved === 1 ? "" : "s"} moved to tomorrow.` : "Nothing left to move.");
  }

  // ---------- today's focus ----------

  async function addFocus(title, date) {
    const { ok, data } = await request("/api/focus", "POST", { title, focusDate: date });
    if (!ok) {
      notify(data?.error ?? "The focus item could not be added.");
      return false;
    }
    setFocusItems((current) => [...current, data.item]);
    return true;
  }

  async function toggleFocus(item) {
    const previous = focusItems;
    setFocusItems((current) => current.map((entry) => (entry.id === item.id ? { ...entry, done: !entry.done } : entry)));
    const { ok } = await request(`/api/focus/${item.id}`, "PATCH", { done: !item.done });
    if (!ok) {
      setFocusItems(previous);
      notify("The focus item could not be updated.");
    }
  }

  async function deleteFocus(item) {
    const { ok } = await request(`/api/focus/${item.id}`, "DELETE");
    if (ok) setFocusItems((current) => current.filter((entry) => entry.id !== item.id));
  }

  // ---------- sticky notes ----------

  async function createSticky(content, color, category = null) {
    const { ok, data } = await request("/api/sticky", "POST", { content, color, category });
    if (!ok) {
      notify(data?.error ?? "The sticky note could not be saved.");
      return false;
    }
    setSticky((current) => sortSticky([...current, data.note]));
    notify("Sticky note added.");
    return true;
  }

  async function toggleSticky(note) {
    const previous = sticky;
    setSticky((current) => sortSticky(current.map((item) => (item.id === note.id ? { ...item, pinned: !item.pinned } : item))));
    const { ok } = await request(`/api/sticky/${note.id}`, "PATCH", { pinned: !note.pinned });
    if (!ok) {
      setSticky(previous);
      notify("The sticky note could not be updated.");
    }
  }

  async function toggleStickyComplete(note) {
    const nextCompleted = !note.completedAt;
    const nextCompletedAt = nextCompleted ? new Date().toISOString() : null;
    const previous = sticky;
    setSticky((current) =>
      current.map((item) => (item.id === note.id ? { ...item, completedAt: nextCompletedAt } : item)),
    );
    const { ok } = await request(`/api/sticky/${note.id}`, "PATCH", { completed: nextCompleted });
    if (!ok) {
      setSticky(previous);
      notify("The sticky note could not be updated.");
    } else {
      notify(nextCompleted ? "Marked as resolved (auto-deletes in 48h) ✓" : "Restored to active 📌");
    }
  }

  async function deleteSticky(note) {
    const { ok } = await request(`/api/sticky/${note.id}`, "DELETE");
    if (!ok) return;
    setSticky((current) => current.filter((item) => item.id !== note.id));
    notify("Sticky note removed.");
  }

  // ---------- workspace action requests (Idea 2) ----------

  async function createAction(input) {
    const { ok, data } = await request("/api/actions", "POST", input);
    if (!ok) {
      notify(data?.error ?? "Could not create action request.");
      return null;
    }
    setActionRequests((prev) => [data.action, ...prev]);
    notify("Action request sent to teammate!");
    return data.action;
  }

  async function updateAction(id, patch) {
    const { ok, data } = await request(`/api/actions/${id}`, "PATCH", patch);
    if (!ok) {
      notify(data?.error ?? "Could not update action.");
      return null;
    }
    setActionRequests((prev) => prev.map((a) => (a.id === id ? data.action : a)));
    if (patch.status === "completed") {
      notify("Action marked as completed! 🎉");
    }
    return data.action;
  }

  async function deleteAction(id) {
    const { ok, data } = await request(`/api/actions/${id}`, "DELETE");
    if (!ok) {
      notify(data?.error ?? "Could not delete action.");
      return false;
    }
    setActionRequests((prev) => prev.filter((a) => a.id !== id));
    notify("Action request removed.");
    return true;
  }

  // ---------- derived numbers ----------

  const completed = tasks.filter((task) => task.status === "done").length;
  const active = tasks.filter((task) => task.status === "progress").length;
  const progress = tasks.length ? Math.round((completed / tasks.length) * 100) : 0;

  const isMember = false;
  const myTasks = useMemo(
    () =>
      tasks.filter((t) =>
        !t.projectId
          ? t.assigneeId === currentUser?.id || t.createdBy === currentUser?.id
          : t.assigneeId === currentUser?.id,
      ),
    [tasks, currentUser?.id],
  );
  const myTodos = useMemo(
    () => todos.filter((t) => t.assigneeId === currentUser?.id || t.createdBy === currentUser?.id),
    [todos, currentUser?.id],
  );
  const myProjects = projects;
  const myProjectTasks = tasks;

  const myCompleted = myProjectTasks.filter((task) => task.status === "done").length;
  const myProgress = myProjectTasks.length ? Math.round((myCompleted / myProjectTasks.length) * 100) : 0;

  const myProjectProgress = useMemo(
    () =>
      myProjects.map((project) => {
        const own = tasks.filter((task) => task.projectId === project.id);
        const done = own.filter((task) => task.status === "done").length;
        return { project, total: own.length, done, percent: own.length ? Math.round((done / own.length) * 100) : 0 };
      }),
    [myProjects, tasks],
  );

  const projectProgress = useMemo(
    () =>
      projects.map((project) => {
        const own = tasks.filter((task) => task.projectId === project.id);
        const done = own.filter((task) => task.status === "done").length;
        return { project, total: own.length, done, percent: own.length ? Math.round((done / own.length) * 100) : 0 };
      }),
    [projects, tasks],
  );

  const deadlineTasks = myTasks;
  const nextDeadline = useMemo(() => {
    const floor = now ? startOfDay(now).getTime() : 0;
    return myTasks
      .filter((task) => task.status !== "done" && task.dueAt && new Date(task.dueAt).getTime() >= floor)
      .sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime())[0];
  }, [now, myTasks]);

  const deadlineDays = nextDeadline && now ? daysBetween(now, new Date(nextDeadline.dueAt)) : null;
  const deadlineLabel =
    deadlineDays === null ? "" : deadlineDays === 0 ? "Today" : deadlineDays === 1 ? "Tomorrow" : `${deadlineDays} days left`;
  const deadlineProgress = nextDeadline ? (projectProgress.find((entry) => entry.project.id === nextDeadline.projectId)?.percent ?? 0) : 0;

  const weekLoad = useMemo(() => {
    const counts = [0, 0, 0, 0, 0, 0, 0];
    let todayIndex = -1;
    if (now) {
      const monday = startOfDay(now);
      monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
      todayIndex = daysBetween(monday, now);
      for (const task of myTasks) {
        if (task.status === "done" || !task.dueAt) continue;
        const offset = daysBetween(monday, new Date(task.dueAt));
        if (offset >= 0 && offset < 7) counts[offset] += 1;
      }
    }
    const max = Math.max(...counts, 1);
    return {
      todayIndex,
      counts,
      total: counts.reduce((sum, value) => sum + value, 0),
      heights: counts.map((count) => Math.max(8, Math.round((count / max) * 100))),
    };
  }, [now, myTasks]);

  const unreadNotificationsCount = notifications.filter((n) => !n.read).length;
  const pendingCollaboratorRequestsCount = collaboratorRequests?.incoming?.length || 0;
  const pendingProjectInvitesCount = projectInvites.length;
  const myPendingActionsCount = actionRequests.filter(
    (a) => a.assigneeId === currentUser?.id && a.status === "pending"
  ).length;
  const todayTodos = todos.filter((todo) => todo.todoDate === todayDate);
  // The badge counts what is on *my* plate today.
  const openTodosToday = todayTodos.filter((todo) => !todo.done && (todo.assigneeId === currentUser?.id || todo.createdBy === currentUser?.id)).length;

  /** Applies the top-bar search box to a task list. */
  function filterTasks(list) {
    const needle = query.trim().toLowerCase();
    if (!needle) return list;
    return list.filter((task) => [task.issueKey, task.title, task.projectName, task.type].join(" ").toLowerCase().includes(needle));
  }

  const taskDetailModal = useMemo(
    () => tasks.find((t) => t.id === taskDetailId) || null,
    [tasks, taskDetailId],
  );

  const value = {
    // data
    tasks, projects, setProjects, notes, todos, sticky, focusItems, users, collaborators, collaboratorRequests, pendingCollaboratorRequestsCount, projectInvites, pendingProjectInvitesCount, commentCounts, currentUser, notifications, unreadNotificationsCount, markNotificationAsRead, markAllNotificationsAsRead, refreshNotifications,
    signOut, addUser, editUser, setCommentCount, refreshCollaborators, inviteCollaborator, respondCollaboratorRequest, removeCollaborator, refreshProjectInvites, respondProjectInvite,
    expenseNav, expenseInvites, refreshExpenseAccess, respondExpenseInvite,
    // ui state
    query, setQuery, toast, notify, now, todayDate, sidebarOpen, setSidebarOpen, sidebarCollapsed, setSidebarCollapsed, toggleSidebarCollapsed: () => setSidebarCollapsed((v) => !v),
    dialogState, confirmDialog, alertDialog, closeDialog, confirmModal: confirmDialog, alertModal: alertDialog,
    issueModal, openIssueModal: (parent = null, projectId = null, dueAt = null, task = null, initialStatus = null, startDate = null) => setIssueModal({ parent, projectId, dueAt, task, initialStatus, startDate }), closeIssueModal: () => setIssueModal(null),
    taskDetailModal, openTaskDetail: (taskOrId) => setTaskDetailId(typeof taskOrId === "object" ? taskOrId.id : taskOrId), closeTaskDetail: () => setTaskDetailId(null),
    projectModalOpen, setProjectModalOpen, stickyModalOpen, setStickyModalOpen,
    // actions
    createAction, updateAction, deleteAction,
    updateTask, createIssue, deleteTask, reloadTasks, createProject, updateProject, deleteProject, toggleBlacklistProject, createNote, updateNote, deleteNote, removeAttachment,
    patchTodo, addTodo, deleteTodo, postponeTodo, carryOverTodos,
    addFocus, toggleFocus, deleteFocus, createSticky, toggleSticky, toggleStickyComplete, deleteSticky,
    goToProject: (project) => router.push(`/projects/${project.id}`),
    // derived
    actionRequests, myPendingActionsCount,
    completed, active, progress, projectProgress, myTasks, myTodos, myProjects, myProgress, myProjectProgress, isMember, nextDeadline, deadlineDays, deadlineLabel, deadlineProgress,
    weekLoad, todayTodos, openTodosToday, filterTasks,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
