// Pages written inside a project's Documents (rich text kept as TipTap JSON, downloadable as .docx).
// Who may see or change a page is decided here (pageAccess); the API routes only call these helpers.
import { getDb } from "./index.js";
const db = () => getDb();

// Saves by the same person within this window update their last history entry instead of adding one.
const VERSION_MERGE_MINUTES = 10;
const MAX_VERSIONS_PER_PAGE = 100;

/**
 * The project's folders not in the trash, nor inside a folder in the trash (binds the project id).
 * Prefix a query with it, then filter with `folder_id IN (SELECT id FROM live)`.
 */
export const LIVE_FOLDERS = `WITH RECURSIVE live(id) AS (
  SELECT id FROM project_doc_folders WHERE project_id = ? AND parent_id IS NULL AND deleted_at IS NULL
  UNION ALL SELECT f.id FROM project_doc_folders f JOIN live l ON f.parent_id = l.id WHERE f.deleted_at IS NULL
)`;

const pageColumns = `
  p.id, p.project_id AS projectId, p.folder_id AS folderId, p.title, p.member_access AS memberAccess, p.revision,
  p.created_by AS createdBy, cu.name AS createdByName, p.updated_by AS updatedBy, uu.name AS updatedByName,
  p.created_at AS createdAt, p.updated_at AS updatedAt, p.deleted_at AS deletedAt,
  (SELECT COUNT(*) FROM project_doc_page_shares s WHERE s.page_id = p.id) AS shareCount
`;
const pageJoins = `
  FROM project_doc_pages p
  LEFT JOIN users cu ON cu.id = p.created_by
  LEFT JOIN users uu ON uu.id = p.updated_by
`;

// A page the viewer may open: admins see every page; others their own, those shared with them, and those open to all members.
const visibleTo = `(? = 1 OR p.created_by = ? OR p.member_access != 'none'
  OR EXISTS (SELECT 1 FROM project_doc_page_shares s WHERE s.page_id = p.id AND s.user_id = ?))`;

/**
 * What `viewer` ({ userId, admin }) may do with a page: "manage" (edit, share, delete), "edit", "view" or null.
 * Admins (Project Admins and workspace admins) and the creator manage; others get the best of their share and the members' access.
 */
export function pageAccess(page, viewer) {
  if (!page || !viewer) return null;
  if (viewer.admin || (page.createdBy != null && page.createdBy === viewer.userId)) return "manage";
  const share = db().prepare("SELECT can_edit AS canEdit FROM project_doc_page_shares WHERE page_id = ? AND user_id = ?").get(page.id, viewer.userId);
  if (share?.canEdit || page.memberAccess === "edit") return "edit";
  if (share || page.memberAccess === "view") return "view";
  return null;
}

/** The pages of the project the viewer may open, newest change first, each with the viewer's `access`. No content. */
export function listPages(projectId, viewer) {
  const admin = viewer.admin ? 1 : 0;
  return db()
    .prepare(
      `${LIVE_FOLDERS} SELECT ${pageColumns} ${pageJoins}
       WHERE p.project_id = ? AND p.deleted_at IS NULL AND p.folder_id IN (SELECT id FROM live) AND ${visibleTo}
       ORDER BY p.updated_at DESC, p.id DESC`,
    )
    .all(projectId, projectId, admin, viewer.userId, viewer.userId)
    .map((page) => ({ ...page, access: pageAccess(page, viewer) }));
}

/** Pages the viewer may open whose title or text contains `query`, with a short snippet around the first text match. */
export function searchPages(projectId, viewer, query) {
  const admin = viewer.admin ? 1 : 0;
  const like = `%${query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  return db()
    .prepare(
      `${LIVE_FOLDERS} SELECT ${pageColumns}, p.plain_text AS plainText ${pageJoins}
       WHERE p.project_id = ? AND p.deleted_at IS NULL AND p.folder_id IN (SELECT id FROM live) AND ${visibleTo} AND (p.title LIKE ? ESCAPE '\\' OR p.plain_text LIKE ? ESCAPE '\\')
       ORDER BY p.updated_at DESC LIMIT 50`,
    )
    .all(projectId, projectId, admin, viewer.userId, viewer.userId, like, like)
    .map(({ plainText, ...page }) => {
      const at = plainText.toLowerCase().indexOf(query.toLowerCase());
      const snippet = at < 0 ? "" : `${at > 40 ? "…" : ""}${plainText.slice(Math.max(0, at - 40), at + query.length + 80).replace(/\s+/g, " ").trim()}…`;
      return { ...page, snippet, access: pageAccess(page, viewer) };
    });
}

/** How many pages (not in the trash) show the uploaded image `docId`. Counts pages the caller may not open too, but names none. */
export function countPagesUsingImage(projectId, docId) {
  const id = Number(docId);
  return db()
    .prepare(
      `${LIVE_FOLDERS} SELECT COUNT(*) AS n FROM project_doc_pages p
       WHERE p.project_id = ? AND p.deleted_at IS NULL AND p.folder_id IN (SELECT id FROM live) AND (p.content LIKE ? OR p.content LIKE ?)`,
    )
    .get(projectId, projectId, `%"docId":${id},%`, `%"docId":${id}}%`).n;
}

/** One page with its content (no access check). */
export function getPage(projectId, pageId) {
  return db().prepare(`SELECT ${pageColumns}, p.content ${pageJoins} WHERE p.project_id = ? AND p.id = ?`).get(projectId, pageId);
}

export function createPage(projectId, folderId, title, userId) {
  const result = db()
    .prepare("INSERT INTO project_doc_pages (project_id, folder_id, title, created_by, updated_by) VALUES (?, ?, ?, ?, ?)")
    .run(projectId, folderId, title, userId, userId);
  return getPage(projectId, Number(result.lastInsertRowid));
}

/** Records the page's state in its history: merged into the saver's own entry from the last few minutes, else a new entry. */
function recordVersion(pageId, title, content, userId) {
  const last = db()
    .prepare(
      `SELECT id, saved_by AS savedBy, (julianday('now') - julianday(created_at)) * 1440 AS ageMinutes
       FROM project_doc_page_versions WHERE page_id = ? ORDER BY id DESC LIMIT 1`,
    )
    .get(pageId);
  if (last && last.savedBy === userId && last.ageMinutes < VERSION_MERGE_MINUTES) {
    db().prepare("UPDATE project_doc_page_versions SET title = ?, content = ? WHERE id = ?").run(title, content, last.id);
  } else {
    db().prepare("INSERT INTO project_doc_page_versions (page_id, title, content, saved_by) VALUES (?, ?, ?, ?)").run(pageId, title, content, userId);
    db()
      .prepare(
        `DELETE FROM project_doc_page_versions WHERE page_id = ? AND id NOT IN
         (SELECT id FROM project_doc_page_versions WHERE page_id = ? ORDER BY id DESC LIMIT ?)`,
      )
      .run(pageId, pageId, MAX_VERSIONS_PER_PAGE);
  }
}

/**
 * Saves title and/or content when `revision` is still the page's current one; returns the saved page,
 * or { conflict: page } when someone else saved in between.
 */
export function savePage(projectId, pageId, { title, content, plainText, revision }, userId) {
  return db().transaction(() => {
    const page = getPage(projectId, pageId);
    if (!page) return null;
    if (revision !== page.revision) return { conflict: page };
    const nextTitle = title ?? page.title;
    const nextContent = content ?? page.content;
    db()
      .prepare(
        `UPDATE project_doc_pages SET title = ?, content = ?, plain_text = COALESCE(?, plain_text), revision = revision + 1,
         updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      )
      .run(nextTitle, nextContent, content == null ? null : plainText, userId, pageId);
    recordVersion(pageId, nextTitle, nextContent, userId);
    return getPage(projectId, pageId);
  }).immediate();
}

/** Moves a page to the trash. */
export function trashPage(projectId, pageId, userId) {
  db().prepare("UPDATE project_doc_pages SET deleted_at = CURRENT_TIMESTAMP, deleted_by = ? WHERE project_id = ? AND id = ?").run(userId, projectId, pageId);
}

export function movePage(projectId, pageId, folderId) {
  db().prepare("UPDATE project_doc_pages SET folder_id = ? WHERE project_id = ? AND id = ?").run(folderId, projectId, pageId);
}

/** Pages in the trash the viewer may open, with who put them there and the folder they were in. */
export function trashedPages(projectId, viewer) {
  const admin = viewer.admin ? 1 : 0;
  return db()
    .prepare(
      `SELECT ${pageColumns}, p.deleted_by AS deletedBy, du.name AS deletedByName, pf.name AS folderName ${pageJoins}
       LEFT JOIN users du ON du.id = p.deleted_by
       LEFT JOIN project_doc_folders pf ON pf.id = p.folder_id
       WHERE p.project_id = ? AND p.deleted_at IS NOT NULL AND ${visibleTo}
       ORDER BY p.deleted_at DESC`,
    )
    .all(projectId, admin, viewer.userId, viewer.userId)
    .map((page) => ({ ...page, access: pageAccess(page, viewer) }));
}

export function deletePage(projectId, pageId) {
  db().prepare("DELETE FROM project_doc_pages WHERE project_id = ? AND id = ?").run(projectId, pageId);
}

/** The people a page is shared with by name. */
export function getPageShares(pageId) {
  return db()
    .prepare(
      `SELECT s.user_id AS userId, u.name, u.email, s.can_edit AS canEdit
       FROM project_doc_page_shares s JOIN users u ON u.id = s.user_id
       WHERE s.page_id = ? ORDER BY u.name COLLATE NOCASE`,
    )
    .all(pageId)
    .map((share) => ({ ...share, canEdit: Boolean(share.canEdit) }));
}

/** Replaces the page's sharing: what all members get, plus [{ userId, canEdit }] for named people. */
export function setPageSharing(pageId, memberAccess, shares) {
  db().transaction(() => {
    db().prepare("UPDATE project_doc_pages SET member_access = ? WHERE id = ?").run(memberAccess, pageId);
    db().prepare("DELETE FROM project_doc_page_shares WHERE page_id = ?").run(pageId);
    const add = db().prepare("INSERT INTO project_doc_page_shares (page_id, user_id, can_edit) VALUES (?, ?, ?)");
    for (const share of shares) add.run(pageId, share.userId, share.canEdit ? 1 : 0);
  })();
}

export function listVersions(pageId) {
  return db()
    .prepare(
      `SELECT v.id, v.title, v.saved_by AS savedBy, u.name AS savedByName, v.created_at AS createdAt
       FROM project_doc_page_versions v LEFT JOIN users u ON u.id = v.saved_by
       WHERE v.page_id = ? ORDER BY v.id DESC`,
    )
    .all(pageId);
}

export function getVersion(pageId, versionId) {
  return db()
    .prepare(
      `SELECT v.id, v.title, v.content, v.saved_by AS savedBy, u.name AS savedByName, v.created_at AS createdAt
       FROM project_doc_page_versions v LEFT JOIN users u ON u.id = v.saved_by
       WHERE v.page_id = ? AND v.id = ?`,
    )
    .get(pageId, versionId);
}

/** How many pages in the folder (and its sub-folders) were not created by `userId`. */
export function othersPagesInFolderTree(projectId, folderId, userId) {
  return db()
    .prepare(
      `WITH RECURSIVE tree(id) AS (
         SELECT id FROM project_doc_folders WHERE project_id = ? AND id = ?
         UNION ALL SELECT f.id FROM project_doc_folders f JOIN tree t ON f.parent_id = t.id
       )
       SELECT COUNT(*) AS n FROM project_doc_pages WHERE folder_id IN (SELECT id FROM tree) AND created_by IS NOT ?`,
    )
    .get(projectId, folderId, userId).n;
}
