// Project Chat for Expense Management: every expense project has one group chat. Its people are the
// member who onboarded the project and the folder's admins; nobody else can read or write in it.
import { getDb } from "./index.js";
import { getFolderMembers } from "./expenses.js";

const db = () => getDb();
const PAGE = 200;

/** The people in a project's chat: accepted folder admins (owner included) plus whoever onboarded it. */
export function chatPeople(folderId, project) {
  const members = getFolderMembers(folderId).filter((m) => m.status === "accepted");
  const people = members.filter((m) => m.role === "admin" || m.userId === project.onboardedBy);
  return people.map((m) => ({ userId: m.userId, name: m.name, role: m.userId === project.onboardedBy ? "onboarder" : "admin", isAdmin: m.role === "admin" }));
}

/** Whether this user may use this project's chat (same rule as seeing the project). */
export const canChat = (ctx, project) => Boolean(project) && (ctx.isAdmin || project.onboardedBy === ctx.user.id);

const visibleProjects = (folderId, userId, isAdmin) =>
  db()
    .prepare(
      `SELECT p.id, p.name, p.client_name AS clientName, p.column_id AS columnId, p.onboarded_by AS onboardedBy,
              ob.name AS onboardedByName, p.cancelled_at AS cancelledAt, p.created_at AS createdAt
       FROM expense_projects p LEFT JOIN users ob ON ob.id = p.onboarded_by
       WHERE p.folder_id = ?${isAdmin ? "" : " AND p.onboarded_by = ?"}`,
    )
    .all(...(isAdmin ? [folderId] : [folderId, userId]));

/** Unread messages in one chat for a user (their own messages never count). */
function unreadIn(projectId, userId) {
  return db()
    .prepare(
      `SELECT COUNT(*) AS n FROM expense_chat_messages m
       WHERE m.project_id = ? AND m.user_id <> ? AND m.id > COALESCE((SELECT last_read_id FROM expense_chat_reads WHERE user_id = ? AND project_id = ?), 0)`,
    )
    .get(projectId, userId, userId, projectId).n;
}

/** Every chat this user is in, newest activity first, with the last message and the unread count. */
export function listChats(folderId, userId, isAdmin) {
  const lastOf = db().prepare(
    `SELECT m.id, m.body, m.created_at AS createdAt, m.user_id AS userId, u.name AS userName
     FROM expense_chat_messages m JOIN users u ON u.id = m.user_id WHERE m.project_id = ? ORDER BY m.id DESC LIMIT 1`,
  );
  return visibleProjects(folderId, userId, isAdmin)
    .map((p) => ({ ...p, last: lastOf.get(p.id) ?? null, unread: unreadIn(p.id, userId) }))
    .sort((a, b) => (b.last?.createdAt ?? b.createdAt).localeCompare(a.last?.createdAt ?? a.createdAt) || b.id - a.id);
}

/** Total unread across the user's chats in a folder (for the tab badge). */
export function unreadTotal(folderId, userId, isAdmin) {
  return visibleProjects(folderId, userId, isAdmin).reduce((sum, p) => sum + unreadIn(p.id, userId), 0);
}

/** The latest messages of a chat, oldest first; with afterId only the newer ones. */
export function getMessages(projectId, afterId = 0) {
  const rows = db()
    .prepare(
      `SELECT m.id, m.body, m.created_at AS createdAt, m.user_id AS userId, u.name AS userName
       FROM expense_chat_messages m JOIN users u ON u.id = m.user_id
       WHERE m.project_id = ? AND m.id > ? ORDER BY m.id DESC LIMIT ${PAGE}`,
    )
    .all(projectId, afterId);
  return rows.reverse();
}

export const getMessage = (messageId) =>
  db().prepare("SELECT id, project_id AS projectId, user_id AS userId, body FROM expense_chat_messages WHERE id = ?").get(messageId);

export function addMessage(projectId, userId, body) {
  const id = Number(db().prepare("INSERT INTO expense_chat_messages (project_id, user_id, body) VALUES (?, ?, ?)").run(projectId, userId, body).lastInsertRowid);
  markRead(projectId, userId, id);
  return getMessages(projectId, id - 1).find((m) => m.id === id);
}

export const deleteMessage = (messageId) => db().prepare("DELETE FROM expense_chat_messages WHERE id = ?").run(messageId);

/** Marks a chat read up to a message (default: its newest). */
export function markRead(projectId, userId, upToId = null) {
  const last = upToId ?? db().prepare("SELECT COALESCE(MAX(id), 0) AS id FROM expense_chat_messages WHERE project_id = ?").get(projectId).id;
  db()
    .prepare(
      `INSERT INTO expense_chat_reads (user_id, project_id, last_read_id) VALUES (?, ?, ?)
       ON CONFLICT(user_id, project_id) DO UPDATE SET last_read_id = MAX(last_read_id, excluded.last_read_id)`,
    )
    .run(userId, projectId, last);
}

/** Whether a user has nothing unread in this chat (used to notify only on the first new message). */
export const isCaughtUp = (projectId, userId) => unreadIn(projectId, userId) === 0;
