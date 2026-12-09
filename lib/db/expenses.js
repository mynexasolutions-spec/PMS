// Expense Management: folders, their members, Kanban columns, categories, onboarded projects and expenses.
//
// Who sees what:
// - A user the superadmin gave expense_access can create folders and becomes their owner (a folder admin).
// - A folder is hidden from everyone while its owner's expense_access is off (the data is kept).
// - Invited people join only after accepting. Folder admins see and do everything in the folder;
//   members see only the projects they onboarded and those projects' expenses.
import { getDb } from "./index.js";
import { DEFAULT_CATEGORIES, DEFAULT_COLUMNS } from "./expenseDefaults.js";
import { unreadTotal } from "./expenseChat.js";
import { getFolderActivities } from "./expenseActivities.js";
const db = () => getDb();

export { DEFAULT_CATEGORIES, DEFAULT_COLUMNS } from "./expenseDefaults.js";

// ---------- access ----------

/** Whether the superadmin switched Expense Management on for this account. */
export function hasExpenseAccess(userId) {
  if (!userId) return false;
  return db().prepare("SELECT expense_access FROM users WHERE id = ? AND active = 1").get(userId)?.expense_access === 1;
}

const visibleFolderSql = `
  SELECT f.id, f.name, f.description, f.color, f.created_by AS createdBy, f.created_at AS createdAt, u.name AS createdByName
  FROM expense_folders f
  JOIN users u ON u.id = f.created_by AND u.expense_access = 1
`;

/** The folder if it is visible (its owner still has access), else undefined. */
export function getVisibleFolder(folderId) {
  return db().prepare(`${visibleFolderSql} WHERE f.id = ?`).get(folderId);
}

/** 'admin', 'member' or null: the user's role in a visible folder. A pending invitation gives no role. */
export function folderRole(folderId, userId) {
  if (!folderId || !userId) return null;
  const folder = getVisibleFolder(folderId);
  if (!folder) return null;
  if (folder.createdBy === userId) return "admin";
  const row = db().prepare("SELECT role, status FROM expense_folder_members WHERE folder_id = ? AND user_id = ?").get(folderId, userId);
  return row?.status === "accepted" ? row.role : null;
}

/** The sidebar shows Expense Management to users with access, and to accepted members of a visible folder. */
export function showsExpenseNav(userId) {
  if (!userId) return false;
  if (hasExpenseAccess(userId)) return true;
  return Boolean(
    db()
      .prepare(
        `SELECT 1 FROM expense_folder_members m
         JOIN expense_folders f ON f.id = m.folder_id
         JOIN users o ON o.id = f.created_by AND o.expense_access = 1
         WHERE m.user_id = ? AND m.status = 'accepted' LIMIT 1`,
      )
      .get(userId),
  );
}

// ---------- folders ----------

/** Visible folders the user owns or has joined, with a few totals for the folder cards. */
export function listFoldersFor(userId) {
  const folders = db()
    .prepare(
      `${visibleFolderSql}
       LEFT JOIN expense_folder_members m ON m.folder_id = f.id AND m.user_id = ?
       WHERE f.created_by = ? OR m.status = 'accepted'
       ORDER BY f.id DESC`,
    )
    .all(userId, userId);

  // The card totals are worked out from exactly what this user may see in the folder.
  return folders.map((folder) => {
    const view = getFolderView(folder.id, userId);
    const sum = (key) => view.projects.reduce((total, p) => total + p[key], 0);
    return {
      ...folder,
      myRole: view.myRole,
      isOwner: folder.createdBy === userId,
      memberCount: view.members.filter((m) => m.status === "accepted").length,
      projects: view.projects.length,
      dealValue: view.projects.reduce((total, p) => total + (p.cancelledAt ? 0 : p.dealValue), 0),
      received: sum("received"),
      toCollect: sum("toCollect"),
      spent: sum("spent"),
      pending: view.expenses.filter((e) => e.status === "pending").length + view.payments.filter((p) => p.status === "pending").length,
    };
  });
}

export function createFolder({ name, description = null, color = "#2e9e4f", userId }) {
  const conn = db();
  return conn.transaction(() => {
    const id = Number(
      conn.prepare("INSERT INTO expense_folders (name, description, color, created_by) VALUES (?, ?, ?, ?)").run(name, description, color, userId)
        .lastInsertRowid,
    );
    const addColumn = conn.prepare("INSERT INTO expense_columns (folder_id, name, color, position) VALUES (?, ?, ?, ?)");
    DEFAULT_COLUMNS.forEach((column, index) => addColumn.run(id, column.name, column.color, index));
    const addCategory = conn.prepare("INSERT INTO expense_categories (folder_id, name, color) VALUES (?, ?, ?)");
    DEFAULT_CATEGORIES.forEach((category) => addCategory.run(id, category.name, category.color));
    return id;
  })();
}

export function updateFolder(folderId, { name, description, color }) {
  if (name !== undefined) db().prepare("UPDATE expense_folders SET name = ? WHERE id = ?").run(name, folderId);
  if (description !== undefined) db().prepare("UPDATE expense_folders SET description = ? WHERE id = ?").run(description, folderId);
  if (color !== undefined) db().prepare("UPDATE expense_folders SET color = ? WHERE id = ?").run(color, folderId);
}

/** Deletes the folder and returns the stored receipt file names, so the caller can remove the files. */
export function deleteFolder(folderId) {
  const receipts = db()
    .prepare(
      `SELECT e.receipt_stored AS stored FROM expenses e JOIN expense_projects p ON p.id = e.project_id
       WHERE p.folder_id = ? AND e.receipt_stored IS NOT NULL`,
    )
    .all(folderId)
    .map((row) => row.stored);
  const proofs = db()
    .prepare(
      `SELECT x.proof_stored AS stored FROM expense_payments x JOIN expense_projects p ON p.id = x.project_id
       WHERE p.folder_id = ? AND x.proof_stored IS NOT NULL`,
    )
    .all(folderId)
    .map((row) => row.stored);
  db().prepare("DELETE FROM expense_folders WHERE id = ?").run(folderId);
  return [...receipts, ...proofs];
}

// ---------- members & invitations ----------

export function getFolderMembers(folderId) {
  const folder = db()
    .prepare("SELECT f.created_by AS userId, f.created_at AS createdAt, u.name, u.email FROM expense_folders f JOIN users u ON u.id = f.created_by WHERE f.id = ?")
    .get(folderId);
  const rows = db()
    .prepare(
      `SELECT m.user_id AS userId, m.role, m.status, m.created_at AS createdAt, u.name, u.email
       FROM expense_folder_members m JOIN users u ON u.id = m.user_id
       WHERE m.folder_id = ?
       ORDER BY (m.status = 'pending'), (m.role <> 'admin'), u.name COLLATE NOCASE`,
    )
    .all(folderId);
  const owner = folder ? [{ ...folder, role: "admin", status: "accepted", isOwner: true }] : [];
  return [...owner, ...rows.filter((row) => row.userId !== folder?.userId).map((row) => ({ ...row, isOwner: false }))];
}

export function getMembership(folderId, userId) {
  return db().prepare("SELECT role, status FROM expense_folder_members WHERE folder_id = ? AND user_id = ?").get(folderId, userId);
}

export function inviteMember(folderId, userId, role, invitedBy) {
  db()
    .prepare("INSERT INTO expense_folder_members (folder_id, user_id, role, status, invited_by) VALUES (?, ?, ?, 'pending', ?)")
    .run(folderId, userId, role, invitedBy);
}

export function setMemberRole(folderId, userId, role) {
  db().prepare("UPDATE expense_folder_members SET role = ? WHERE folder_id = ? AND user_id = ?").run(role, folderId, userId);
}

export function removeMember(folderId, userId) {
  return db().prepare("DELETE FROM expense_folder_members WHERE folder_id = ? AND user_id = ?").run(folderId, userId).changes > 0;
}

export function acceptInvite(folderId, userId) {
  return (
    db().prepare("UPDATE expense_folder_members SET status = 'accepted' WHERE folder_id = ? AND user_id = ? AND status = 'pending'").run(folderId, userId)
      .changes > 0
  );
}

export function declineInvite(folderId, userId) {
  return db().prepare("DELETE FROM expense_folder_members WHERE folder_id = ? AND user_id = ? AND status = 'pending'").run(folderId, userId).changes > 0;
}

/** Pending invitations to visible folders. */
export function getPendingInvites(userId) {
  return db()
    .prepare(
      `SELECT f.id AS folderId, f.name AS folderName, f.color, m.role, m.created_at AS invitedAt, i.name AS inviterName
       FROM expense_folder_members m
       JOIN expense_folders f ON f.id = m.folder_id
       JOIN users o ON o.id = f.created_by AND o.expense_access = 1
       LEFT JOIN users i ON i.id = COALESCE(m.invited_by, f.created_by)
       WHERE m.user_id = ? AND m.status = 'pending'
       ORDER BY m.id DESC`,
    )
    .all(userId);
}

/** Marks read the invite notifications of one folder (after the person answered it). */
export function markInviteNotificationsRead(folderId, userId) {
  db()
    .prepare("UPDATE notifications SET read = 1 WHERE user_id = ? AND type = 'expense_invite' AND metadata LIKE ?")
    .run(userId, `%"expenseFolderId":${folderId},%`);
}

// ---------- columns ----------

export function getColumns(folderId) {
  return db().prepare("SELECT id, name, color, position FROM expense_columns WHERE folder_id = ? ORDER BY position, id").all(folderId);
}

export const getColumn = (folderId, columnId) =>
  db().prepare("SELECT id, name, color, position FROM expense_columns WHERE folder_id = ? AND id = ?").get(folderId, columnId);

export function createColumn(folderId, name, color) {
  const next = db().prepare("SELECT COALESCE(MAX(position), -1) + 1 AS n FROM expense_columns WHERE folder_id = ?").get(folderId).n;
  db().prepare("INSERT INTO expense_columns (folder_id, name, color, position) VALUES (?, ?, ?, ?)").run(folderId, name, color, next);
}

export function updateColumn(folderId, columnId, { name, color }) {
  if (name !== undefined) db().prepare("UPDATE expense_columns SET name = ? WHERE folder_id = ? AND id = ?").run(name, folderId, columnId);
  if (color !== undefined) db().prepare("UPDATE expense_columns SET color = ? WHERE folder_id = ? AND id = ?").run(color, folderId, columnId);
}

/** Saves a new left-to-right order; ids that are not this folder's columns are ignored. */
export function reorderColumns(folderId, ids) {
  const conn = db();
  conn.transaction(() => {
    const stmt = conn.prepare("UPDATE expense_columns SET position = ? WHERE folder_id = ? AND id = ?");
    ids.forEach((id, index) => stmt.run(index, folderId, id));
  })();
}

/** Deletes a column; its cards move to `moveTo` (another column of the same folder). */
export function deleteColumn(folderId, columnId, moveTo) {
  const conn = db();
  conn.transaction(() => {
    conn.prepare("UPDATE expense_projects SET column_id = ? WHERE folder_id = ? AND column_id = ?").run(moveTo, folderId, columnId);
    conn.prepare("DELETE FROM expense_columns WHERE folder_id = ? AND id = ?").run(folderId, columnId);
  })();
}

// ---------- categories ----------

export function getCategories(folderId) {
  return db().prepare("SELECT id, name, color FROM expense_categories WHERE folder_id = ? ORDER BY name COLLATE NOCASE").all(folderId);
}

export const getCategory = (folderId, categoryId) =>
  db().prepare("SELECT id, name, color FROM expense_categories WHERE folder_id = ? AND id = ?").get(folderId, categoryId);

export function createCategory(folderId, name, color) {
  db().prepare("INSERT INTO expense_categories (folder_id, name, color) VALUES (?, ?, ?)").run(folderId, name, color);
}

export function updateCategory(folderId, categoryId, { name, color }) {
  if (name !== undefined) db().prepare("UPDATE expense_categories SET name = ? WHERE folder_id = ? AND id = ?").run(name, folderId, categoryId);
  if (color !== undefined) db().prepare("UPDATE expense_categories SET color = ? WHERE folder_id = ? AND id = ?").run(color, folderId, categoryId);
}

export function deleteCategory(folderId, categoryId) {
  return db().prepare("DELETE FROM expense_categories WHERE folder_id = ? AND id = ?").run(folderId, categoryId).changes > 0;
}

// ---------- projects (Kanban cards) ----------

const projectSelect = `
  SELECT p.id, p.folder_id AS folderId, p.column_id AS columnId, p.name, p.client_name AS clientName, p.details,
         p.deal_value AS dealValue, p.budget, p.start_date AS startDate, p.deadline, p.position,
         p.cancelled_at AS cancelledAt, p.cancel_outcome AS cancelOutcome,
         p.onboarded_by AS onboardedBy, ob.name AS onboardedByName,
         p.created_by AS createdBy, p.created_at AS createdAt, p.updated_at AS updatedAt
  FROM expense_projects p
  LEFT JOIN users ob ON ob.id = p.onboarded_by
`;

export const getProject = (folderId, projectId) => db().prepare(`${projectSelect} WHERE p.folder_id = ? AND p.id = ?`).get(folderId, projectId);

export function createProject(folderId, input) {
  const columnId = input.columnId ?? getColumns(folderId)[0]?.id ?? null;
  const position = db().prepare("SELECT COALESCE(MAX(position), -1) + 1 AS n FROM expense_projects WHERE folder_id = ? AND column_id IS ?").get(folderId, columnId).n;
  const result = db()
    .prepare(
      `INSERT INTO expense_projects (folder_id, column_id, name, client_name, details, deal_value, budget, start_date, deadline, onboarded_by, created_by, position)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      folderId,
      columnId,
      input.name,
      input.clientName ?? null,
      input.details ?? null,
      input.dealValue ?? 0,
      input.budget ?? 0,
      input.startDate ?? null,
      input.deadline ?? null,
      input.onboardedBy,
      input.createdBy,
      position,
    );
  return Number(result.lastInsertRowid);
}

const projectColumns = {
  name: "name",
  clientName: "client_name",
  details: "details",
  dealValue: "deal_value",
  budget: "budget",
  startDate: "start_date",
  deadline: "deadline",
  onboardedBy: "onboarded_by",
  columnId: "column_id",
  position: "position",
};

export function updateProject(folderId, projectId, patch) {
  const keys = Object.keys(patch).filter((key) => Object.hasOwn(projectColumns, key) && patch[key] !== undefined);
  if (!keys.length) return;
  db()
    .prepare(`UPDATE expense_projects SET ${keys.map((key) => `${projectColumns[key]} = ?`).join(", ")}, updated_at = CURRENT_TIMESTAMP WHERE folder_id = ? AND id = ?`)
    .run(...keys.map((key) => patch[key]), folderId, projectId);
}

/** Marks the deal cancelled: the token (and anything else received) was either kept ('forfeited') or 'refunded'. */
export function cancelProject(folderId, projectId, outcome) {
  db()
    .prepare("UPDATE expense_projects SET cancelled_at = CURRENT_TIMESTAMP, cancel_outcome = ?, updated_at = CURRENT_TIMESTAMP WHERE folder_id = ? AND id = ?")
    .run(outcome, folderId, projectId);
}

export function reopenProject(folderId, projectId) {
  db()
    .prepare("UPDATE expense_projects SET cancelled_at = NULL, cancel_outcome = NULL, updated_at = CURRENT_TIMESTAMP WHERE folder_id = ? AND id = ?")
    .run(folderId, projectId);
}

/** Moves a card into a column at an index, renumbering that column's cards. */
export function moveProject(folderId, projectId, columnId, index) {
  const conn = db();
  conn.transaction(() => {
    const ids = conn
      .prepare("SELECT id FROM expense_projects WHERE folder_id = ? AND column_id = ? AND id <> ? ORDER BY position, id")
      .all(folderId, columnId, projectId)
      .map((row) => row.id);
    ids.splice(Math.max(0, Math.min(index, ids.length)), 0, projectId);
    conn.prepare("UPDATE expense_projects SET column_id = ?, updated_at = CURRENT_TIMESTAMP WHERE folder_id = ? AND id = ?").run(columnId, folderId, projectId);
    const stmt = conn.prepare("UPDATE expense_projects SET position = ? WHERE folder_id = ? AND id = ?");
    ids.forEach((id, position) => stmt.run(position, folderId, id));
  })();
}

/** Deletes a project and returns its receipt file names. */
export function deleteProject(folderId, projectId) {
  const receipts = db()
    .prepare("SELECT receipt_stored AS stored FROM expenses WHERE project_id = ? AND receipt_stored IS NOT NULL")
    .all(projectId)
    .map((row) => row.stored);
  const proofs = db()
    .prepare("SELECT proof_stored AS stored FROM expense_payments WHERE project_id = ? AND proof_stored IS NOT NULL")
    .all(projectId)
    .map((row) => row.stored);
  db().prepare("DELETE FROM expense_projects WHERE folder_id = ? AND id = ?").run(folderId, projectId);
  return [...receipts, ...proofs];
}

// ---------- expenses ----------

const expenseSelect = `
  SELECT e.id, e.project_id AS projectId, e.category_id AS categoryId, e.title, e.amount, e.expense_date AS expenseDate, e.notes,
         e.receipt_name AS receiptName, e.receipt_mime AS receiptMime, e.status, e.review_note AS reviewNote,
         e.reviewed_by AS reviewedBy, rv.name AS reviewedByName, e.reviewed_at AS reviewedAt,
         e.created_by AS createdBy, cb.name AS createdByName, e.created_at AS createdAt
  FROM expenses e
  JOIN expense_projects p ON p.id = e.project_id
  LEFT JOIN users rv ON rv.id = e.reviewed_by
  LEFT JOIN users cb ON cb.id = e.created_by
`;

export const getExpense = (folderId, expenseId) => db().prepare(`${expenseSelect} WHERE p.folder_id = ? AND e.id = ?`).get(folderId, expenseId);

/** Includes the stored file name: only for serving or deleting the receipt. */
export const getExpenseReceipt = (folderId, expenseId) =>
  db()
    .prepare(
      `SELECT e.receipt_name AS name, e.receipt_stored AS stored, e.receipt_mime AS mime, p.onboarded_by AS onboardedBy
       FROM expenses e JOIN expense_projects p ON p.id = e.project_id WHERE p.folder_id = ? AND e.id = ?`,
    )
    .get(folderId, expenseId);

export function createExpense(input) {
  const approved = input.status === "approved";
  const result = db()
    .prepare(
      `INSERT INTO expenses (project_id, category_id, title, amount, expense_date, notes, receipt_name, receipt_stored, receipt_mime, status, reviewed_by, reviewed_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${approved ? "CURRENT_TIMESTAMP" : "NULL"}, ?)`,
    )
    .run(
      input.projectId,
      input.categoryId ?? null,
      input.title,
      input.amount,
      input.expenseDate,
      input.notes ?? null,
      input.receipt?.name ?? null,
      input.receipt?.stored ?? null,
      input.receipt?.mime ?? null,
      input.status,
      approved ? input.createdBy : null,
      input.createdBy,
    );
  return Number(result.lastInsertRowid);
}

const expenseColumns = { title: "title", amount: "amount", expenseDate: "expense_date", notes: "notes", categoryId: "category_id", projectId: "project_id" };

export function updateExpense(expenseId, patch) {
  const keys = Object.keys(patch).filter((key) => Object.hasOwn(expenseColumns, key) && patch[key] !== undefined);
  if (!keys.length) return;
  db()
    .prepare(`UPDATE expenses SET ${keys.map((key) => `${expenseColumns[key]} = ?`).join(", ")} WHERE id = ?`)
    .run(...keys.map((key) => patch[key]), expenseId);
}

/** Replaces the receipt and returns the old stored file name (or null). */
export function setExpenseReceipt(expenseId, receipt) {
  const old = db().prepare("SELECT receipt_stored AS stored FROM expenses WHERE id = ?").get(expenseId)?.stored ?? null;
  db()
    .prepare("UPDATE expenses SET receipt_name = ?, receipt_stored = ?, receipt_mime = ? WHERE id = ?")
    .run(receipt?.name ?? null, receipt?.stored ?? null, receipt?.mime ?? null, expenseId);
  return old;
}

export function reviewExpense(expenseId, status, reviewerId, note = null) {
  if (status === "pending") {
    db().prepare("UPDATE expenses SET status = 'pending', review_note = NULL, reviewed_by = NULL, reviewed_at = NULL WHERE id = ?").run(expenseId);
    return;
  }
  db()
    .prepare("UPDATE expenses SET status = ?, review_note = ?, reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP WHERE id = ?")
    .run(status, note, reviewerId, expenseId);
}

/** Deletes an expense and returns its receipt file name (or null). */
export function deleteExpense(expenseId) {
  const stored = db().prepare("SELECT receipt_stored AS stored FROM expenses WHERE id = ?").get(expenseId)?.stored ?? null;
  db().prepare("DELETE FROM expenses WHERE id = ?").run(expenseId);
  return stored;
}

// ---------- payments received from clients ----------

export const PAYMENT_TYPES = ["token", "advance", "installment", "final"];
export const PAYMENT_MODES = ["upi", "bank", "cash", "cheque", "other"];

const paymentSelect = `
  SELECT x.id, x.project_id AS projectId, x.amount, x.payment_date AS paymentDate, x.type, x.mode, x.reference, x.notes,
         x.received_by AS receivedBy, rb.name AS receivedByName,
         x.proof_name AS proofName, x.proof_mime AS proofMime, x.status, x.review_note AS reviewNote,
         x.reviewed_by AS reviewedBy, rv.name AS reviewedByName, x.reviewed_at AS reviewedAt,
         x.created_by AS createdBy, cb.name AS createdByName, x.created_at AS createdAt
  FROM expense_payments x
  JOIN expense_projects p ON p.id = x.project_id
  LEFT JOIN users rv ON rv.id = x.reviewed_by
  LEFT JOIN users cb ON cb.id = x.created_by
  LEFT JOIN users rb ON rb.id = x.received_by
`;

export const getPayment = (folderId, paymentId) => db().prepare(`${paymentSelect} WHERE p.folder_id = ? AND x.id = ?`).get(folderId, paymentId);

/** Includes the stored file name: only for serving or deleting the proof. */
export const getPaymentProof = (folderId, paymentId) =>
  db()
    .prepare(
      `SELECT x.proof_name AS name, x.proof_stored AS stored, x.proof_mime AS mime, p.onboarded_by AS onboardedBy
       FROM expense_payments x JOIN expense_projects p ON p.id = x.project_id WHERE p.folder_id = ? AND x.id = ?`,
    )
    .get(folderId, paymentId);

export function createPayment(input) {
  const verified = input.status === "verified";
  const result = db()
    .prepare(
      `INSERT INTO expense_payments (project_id, amount, payment_date, type, mode, reference, notes, received_by, proof_name, proof_stored, proof_mime, status, reviewed_by, reviewed_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${verified ? "CURRENT_TIMESTAMP" : "NULL"}, ?)`,
    )
    .run(
      input.projectId,
      input.amount,
      input.paymentDate,
      input.type,
      input.mode,
      input.reference ?? null,
      input.notes ?? null,
      input.receivedBy === undefined ? input.createdBy : input.receivedBy,
      input.proof?.name ?? null,
      input.proof?.stored ?? null,
      input.proof?.mime ?? null,
      input.status,
      verified ? input.createdBy : null,
      input.createdBy,
    );
  return Number(result.lastInsertRowid);
}

const paymentColumns = { amount: "amount", paymentDate: "payment_date", type: "type", mode: "mode", reference: "reference", notes: "notes", receivedBy: "received_by", projectId: "project_id" };

export function updatePayment(paymentId, patch) {
  const keys = Object.keys(patch).filter((key) => Object.hasOwn(paymentColumns, key) && patch[key] !== undefined);
  if (!keys.length) return;
  db()
    .prepare(`UPDATE expense_payments SET ${keys.map((key) => `${paymentColumns[key]} = ?`).join(", ")} WHERE id = ?`)
    .run(...keys.map((key) => patch[key]), paymentId);
}

/** Replaces the proof and returns the old stored file name (or null). */
export function setPaymentProof(paymentId, proof) {
  const old = db().prepare("SELECT proof_stored AS stored FROM expense_payments WHERE id = ?").get(paymentId)?.stored ?? null;
  db()
    .prepare("UPDATE expense_payments SET proof_name = ?, proof_stored = ?, proof_mime = ? WHERE id = ?")
    .run(proof?.name ?? null, proof?.stored ?? null, proof?.mime ?? null, paymentId);
  return old;
}

export function reviewPayment(paymentId, status, reviewerId, note = null) {
  if (status === "pending") {
    db().prepare("UPDATE expense_payments SET status = 'pending', review_note = NULL, reviewed_by = NULL, reviewed_at = NULL WHERE id = ?").run(paymentId);
    return;
  }
  db()
    .prepare("UPDATE expense_payments SET status = ?, review_note = ?, reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP WHERE id = ?")
    .run(status, note, reviewerId, paymentId);
}

/** Deletes a payment and returns its proof file name (or null). */
export function deletePayment(paymentId) {
  const stored = db().prepare("SELECT proof_stored AS stored FROM expense_payments WHERE id = ?").get(paymentId)?.stored ?? null;
  db().prepare("DELETE FROM expense_payments WHERE id = ?").run(paymentId);
  return stored;
}

/** Money logged against a project: verified and pending payments (rejected ones don't count), optionally leaving one out. */
export function committedPayments(projectId, exceptPaymentId = null) {
  return db()
    .prepare("SELECT COALESCE(SUM(amount), 0) AS total FROM expense_payments WHERE project_id = ? AND status != 'rejected' AND id != ?")
    .get(projectId, exceptPaymentId ?? 0).total;
}

/**
 * The money picture of one project.
 * received: verified payments. A cancelled deal has nothing left to collect; if its money was refunded it also
 * counts as nothing received. paymentStatus: unpaid | token | partial | paid | cancelled.
 */
function moneyFor(project, payments, expenseTotals) {
  const verified = payments.filter((x) => x.status === "verified");
  const pending = payments.filter((x) => x.status === "pending");
  const paid = verified.reduce((sum, x) => sum + x.amount, 0);
  const cancelled = Boolean(project.cancelledAt);
  const received = cancelled && project.cancelOutcome === "refunded" ? 0 : paid;
  const toCollect = cancelled ? 0 : Math.max(0, project.dealValue - paid);

  let paymentStatus = "unpaid";
  if (cancelled) paymentStatus = "cancelled";
  else if (paid > 0 && project.dealValue > 0 && paid >= project.dealValue) paymentStatus = "paid";
  else if (paid > 0 && verified.every((x) => x.type === "token")) paymentStatus = "token";
  else if (paid > 0) paymentStatus = "partial";

  return {
    ...expenseTotals,
    paidTotal: paid,
    received,
    toCollect,
    paymentStatus,
    paymentCount: payments.length,
    paymentPendingCount: pending.length,
    paymentPendingAmount: pending.reduce((sum, x) => sum + x.amount, 0),
    // Booked: what the deal should leave once all of it is paid. Cash: what is actually in hand today.
    bookedProfit: (cancelled ? received : project.dealValue) - expenseTotals.spent,
    cashProfit: received - expenseTotals.spent,
  };
}

// ---------- the whole folder, as one user may see it ----------

export function getFolderView(folderId, userId) {
  const folder = getVisibleFolder(folderId);
  const role = folderRole(folderId, userId);
  if (!folder || !role) return null;
  const isAdmin = role === "admin";

  const projects = db()
    .prepare(`${projectSelect} WHERE p.folder_id = ?${isAdmin ? "" : " AND p.onboarded_by = ?"} ORDER BY p.position, p.id`)
    .all(...(isAdmin ? [folderId] : [folderId, userId]));
  const projectIds = new Set(projects.map((p) => p.id));

  const expenses = db()
    .prepare(`${expenseSelect} WHERE p.folder_id = ? ORDER BY e.expense_date DESC, e.id DESC`)
    .all(folderId)
    .filter((expense) => projectIds.has(expense.projectId));

  const totals = new Map();
  for (const expense of expenses) {
    const t = totals.get(expense.projectId) ?? { spent: 0, pendingAmount: 0, pendingCount: 0, expenseCount: 0 };
    t.expenseCount += 1;
    if (expense.status === "approved") t.spent += expense.amount;
    if (expense.status === "pending") {
      t.pendingAmount += expense.amount;
      t.pendingCount += 1;
    }
    totals.set(expense.projectId, t);
  }

  const payments = db()
    .prepare(`${paymentSelect} WHERE p.folder_id = ? ORDER BY x.payment_date DESC, x.id DESC`)
    .all(folderId)
    .filter((payment) => projectIds.has(payment.projectId));
  const activities = getFolderActivities(folderId).filter((a) => projectIds.has(a.projectId));
  const activityCounts = new Map();
  for (const a of activities) {
    const c = activityCounts.get(a.projectId) ?? { activityCount: 0, activityDone: 0 };
    c.activityCount += 1;
    if (a.status === "done") c.activityDone += 1;
    activityCounts.set(a.projectId, c);
  }

  const paymentsByProject = new Map();
  for (const payment of payments) paymentsByProject.set(payment.projectId, [...(paymentsByProject.get(payment.projectId) ?? []), payment]);

  return {
    folder: { ...folder, isOwner: folder.createdBy === userId },
    myRole: role,
    members: getFolderMembers(folderId).filter((m) => isAdmin || m.status === "accepted"),
    columns: getColumns(folderId),
    categories: getCategories(folderId),
    projects: projects.map((p) => ({
      ...p,
      ...moneyFor(p, paymentsByProject.get(p.id) ?? [], totals.get(p.id) ?? { spent: 0, pendingAmount: 0, pendingCount: 0, expenseCount: 0 }),
      ...(activityCounts.get(p.id) ?? { activityCount: 0, activityDone: 0 }),
    })),
    activities,
    expenses,
    payments,
    chatUnread: unreadTotal(folderId, userId, isAdmin),
  };
}
