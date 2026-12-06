// Activities of expense projects: the work items shown as sub-cards on a project's Kanban card.
import { getDb } from "./index.js";

const db = () => getDb();

export const ACTIVITY_STATUSES = ["todo", "doing", "done"];

const select = `
  SELECT a.id, a.project_id AS projectId, a.title, a.status, a.due_date AS dueDate, a.notes,
         a.milestone_amount AS milestoneAmount, a.milestone_payment_id AS milestonePaymentId,
         a.position, a.done_at AS doneAt, a.created_at AS createdAt
  FROM expense_activities a
`;

/** Every activity of the folder's projects, in board order. */
export const getFolderActivities = (folderId) =>
  db()
    .prepare(`${select} JOIN expense_projects p ON p.id = a.project_id WHERE p.folder_id = ? ORDER BY a.project_id, a.position, a.id`)
    .all(folderId);

export const getActivity = (folderId, activityId) =>
  db().prepare(`${select} JOIN expense_projects p ON p.id = a.project_id WHERE p.folder_id = ? AND a.id = ?`).get(folderId, activityId);

export function createActivity({ projectId, title, dueDate = null, notes = null, milestoneAmount = 0, createdBy }) {
  const position = db().prepare("SELECT COALESCE(MAX(position), -1) + 1 AS n FROM expense_activities WHERE project_id = ?").get(projectId).n;
  return Number(
    db()
      .prepare("INSERT INTO expense_activities (project_id, title, due_date, notes, milestone_amount, position, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(projectId, title, dueDate, notes, milestoneAmount, position, createdBy).lastInsertRowid,
  );
}

const columns = { title: "title", status: "status", dueDate: "due_date", notes: "notes", milestoneAmount: "milestone_amount" };

export function updateActivity(activityId, patch) {
  const keys = Object.keys(patch).filter((key) => Object.hasOwn(columns, key) && patch[key] !== undefined);
  if (!keys.length) return;
  const doneAt = patch.status === undefined ? "" : patch.status === "done" ? ", done_at = COALESCE(done_at, CURRENT_TIMESTAMP)" : ", done_at = NULL";
  db()
    .prepare(`UPDATE expense_activities SET ${keys.map((key) => `${columns[key]} = ?`).join(", ")}${doneAt}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
    .run(...keys.map((key) => patch[key]), activityId);
}

/** Puts a project's activities in the given order (ids not in the project are ignored). */
export function reorderActivities(projectId, ids) {
  const conn = db();
  const own = new Set(conn.prepare("SELECT id FROM expense_activities WHERE project_id = ?").all(projectId).map((r) => r.id));
  const order = ids.map(Number).filter((id) => own.has(id));
  conn.transaction(() => {
    const stmt = conn.prepare("UPDATE expense_activities SET position = ? WHERE id = ?");
    order.forEach((id, index) => stmt.run(index, id));
  })();
}

export const deleteActivity = (activityId) => db().prepare("DELETE FROM expense_activities WHERE id = ?").run(activityId);

/** Links the payment recorded for an activity's milestone. */
export const linkMilestonePayment = (activityId, paymentId) =>
  db().prepare("UPDATE expense_activities SET milestone_payment_id = ? WHERE id = ?").run(paymentId, activityId);
