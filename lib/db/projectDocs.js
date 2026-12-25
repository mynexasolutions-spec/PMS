// Project documents: a folder tree per project and the files uploaded into it.
// Access is checked by the API routes (project members only); this module only reads and writes rows.
// Deleting puts a folder, file or page in the trash (deleted_at); what is inside a trashed folder is hidden with it.
// From the trash it is restored or removed for good, by hand or TRASH_DAYS after it was deleted.
import { getDb } from "./index.js";
import { LIVE_FOLDERS, listPages } from "./projectPages.js";
const db = () => getDb();

export const TRASH_DAYS = 30;
const KINDS = { folder: "project_doc_folders", file: "project_documents", page: "project_doc_pages" };

const folderSelect = `
  SELECT f.id, f.project_id AS projectId, f.parent_id AS parentId, f.name,
         f.created_by AS createdBy, u.name AS createdByName, f.created_at AS createdAt
  FROM project_doc_folders f
  LEFT JOIN users u ON u.id = f.created_by
`;

const docSelect = `
  SELECT d.id, d.project_id AS projectId, d.folder_id AS folderId, d.filename, d.mime, d.size,
         d.uploaded_by AS uploadedBy, u.name AS uploadedByName, d.created_at AS createdAt
  FROM project_documents d
  LEFT JOIN users u ON u.id = d.uploaded_by
`;

/**
 * Every folder and uploaded file of the project not in the trash, plus the written pages with what `viewer` ({ userId, admin })
 * may do with them and what the viewer pinned; the page builds the tree.
 */
export function getProjectDocs(projectId, viewer) {
  return {
    folders: db()
      .prepare(`${LIVE_FOLDERS} ${folderSelect} WHERE f.id IN (SELECT id FROM live) ORDER BY f.name COLLATE NOCASE`)
      .all(projectId),
    documents: db()
      .prepare(`${LIVE_FOLDERS} ${docSelect} WHERE d.project_id = ? AND d.deleted_at IS NULL AND d.folder_id IN (SELECT id FROM live) ORDER BY d.id DESC`)
      .all(projectId, projectId),
    pages: viewer ? listPages(projectId, viewer) : [],
    pins: viewer ? listPins(projectId, viewer.userId) : [],
  };
}

/** A folder of the project that is not in the trash (nor inside a trashed folder). */
export function getDocFolder(projectId, folderId) {
  return db().prepare(`${LIVE_FOLDERS} ${folderSelect} WHERE f.id = ? AND f.id IN (SELECT id FROM live)`).get(projectId, folderId);
}

/** A folder of the project, in the trash or not. */
export function getAnyDocFolder(projectId, folderId) {
  return db().prepare(`${folderSelect} WHERE f.project_id = ? AND f.id = ?`).get(projectId, folderId);
}

/** Whether `folderId` is `ancestorId` or lies somewhere inside it. */
export function folderIsWithin(projectId, folderId, ancestorId) {
  return Boolean(
    db()
      .prepare(
        `WITH RECURSIVE up(id, parent) AS (
           SELECT id, parent_id FROM project_doc_folders WHERE project_id = ? AND id = ?
           UNION ALL SELECT f.id, f.parent_id FROM project_doc_folders f JOIN up ON f.id = up.parent
         )
         SELECT 1 FROM up WHERE id = ?`,
      )
      .get(projectId, folderId, ancestorId),
  );
}

/** A folder with this name already directly inside `parentId` (case-insensitive), other than `exceptId`. */
export function folderNameTaken(projectId, parentId, name, exceptId = 0) {
  return Boolean(
    db()
      .prepare("SELECT 1 FROM project_doc_folders WHERE project_id = ? AND parent_id IS ? AND name = ? COLLATE NOCASE AND id != ? AND deleted_at IS NULL")
      .get(projectId, parentId, name, exceptId),
  );
}

export function createDocFolder(projectId, parentId, name, userId) {
  const result = db()
    .prepare("INSERT INTO project_doc_folders (project_id, parent_id, name, created_by) VALUES (?, ?, ?, ?)")
    .run(projectId, parentId, name, userId);
  return getDocFolder(projectId, Number(result.lastInsertRowid));
}

export function renameDocFolder(projectId, folderId, name) {
  db().prepare("UPDATE project_doc_folders SET name = ? WHERE project_id = ? AND id = ?").run(name, projectId, folderId);
  return getDocFolder(projectId, folderId);
}

/** Deletes the folder with everything inside it and returns the stored file names, so the caller can remove the files. */
export function deleteDocFolder(projectId, folderId) {
  const stored = db()
    .prepare(
      `WITH RECURSIVE tree(id) AS (
         SELECT id FROM project_doc_folders WHERE project_id = ? AND id = ?
         UNION ALL SELECT f.id FROM project_doc_folders f JOIN tree t ON f.parent_id = t.id
       )
       SELECT stored_name AS stored FROM project_documents WHERE folder_id IN (SELECT id FROM tree)`,
    )
    .all(projectId, folderId)
    .map((row) => row.stored);
  db().prepare("DELETE FROM project_doc_folders WHERE project_id = ? AND id = ?").run(projectId, folderId);
  return stored;
}

const docWithFile = docSelect.replace("d.created_at AS createdAt", "d.created_at AS createdAt, d.stored_name AS storedName");

/** An uploaded file of the project that is not in the trash (nor inside a trashed folder). */
export function getDocument(projectId, docId) {
  return db()
    .prepare(`${LIVE_FOLDERS} ${docWithFile} WHERE d.project_id = ? AND d.id = ? AND d.deleted_at IS NULL AND d.folder_id IN (SELECT id FROM live)`)
    .get(projectId, projectId, docId);
}

/** An uploaded file of the project, in the trash or not. */
export function getAnyDocument(projectId, docId) {
  return db().prepare(`${docWithFile} WHERE d.project_id = ? AND d.id = ?`).get(projectId, docId);
}

export function addDocument({ projectId, folderId, filename, storedName, mime, size, userId }) {
  const result = db()
    .prepare("INSERT INTO project_documents (project_id, folder_id, filename, stored_name, mime, size, uploaded_by) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(projectId, folderId, filename, storedName, mime, size, userId);
  return Number(result.lastInsertRowid);
}

/** Deletes the document row and returns its stored file name (or null). */
export function deleteDocument(projectId, docId) {
  const doc = getAnyDocument(projectId, docId);
  if (!doc) return null;
  db().prepare("DELETE FROM project_documents WHERE id = ?").run(docId);
  return doc.storedName;
}

/** Stored names of every document of the project (to remove the files when the project is deleted). */
export function projectDocFiles(projectId) {
  return db()
    .prepare("SELECT stored_name AS stored FROM project_documents WHERE project_id = ?")
    .all(projectId)
    .map((row) => row.stored);
}

export function renameDocument(projectId, docId, filename) {
  db().prepare("UPDATE project_documents SET filename = ? WHERE project_id = ? AND id = ?").run(filename, projectId, docId);
}

/** Moves a folder (`folderId` = its new parent, null = top level), a page or a file (`folderId` = the folder it goes into). */
export function moveDocItem(projectId, kind, id, folderId) {
  const column = kind === "folder" ? "parent_id" : "folder_id";
  db().prepare(`UPDATE ${KINDS[kind]} SET ${column} = ? WHERE project_id = ? AND id = ?`).run(folderId, projectId, id);
}

/** Puts a folder (with everything inside it), a file or a page in the trash. */
export function trashDocItem(projectId, kind, id, userId) {
  db().prepare(`UPDATE ${KINDS[kind]} SET deleted_at = CURRENT_TIMESTAMP, deleted_by = ? WHERE project_id = ? AND id = ?`).run(userId, projectId, id);
}

/** Takes an item out of the trash; a folder gets `name` (changed when its old name was taken meanwhile). */
export function restoreDocItem(projectId, kind, id, name) {
  db().prepare(`UPDATE ${KINDS[kind]} SET deleted_at = NULL, deleted_by = NULL WHERE project_id = ? AND id = ?`).run(projectId, id);
  if (kind === "folder" && name) renameDocFolder(projectId, id, name);
}

/** A folder name not yet used next to it: "KW50", else "KW50 (restored)", "KW50 (restored 2)"… */
export function freeFolderName(projectId, parentId, name, exceptId) {
  if (!folderNameTaken(projectId, parentId, name, exceptId)) return name;
  for (let i = 1; ; i++) {
    const next = `${name} (restored${i > 1 ? ` ${i}` : ""})`;
    if (!folderNameTaken(projectId, parentId, next, exceptId)) return next;
  }
}

/** Folders and files in the trash, newest first, with who deleted them, the folder they were in and how much a folder holds. */
export function trashedFoldersAndFiles(projectId) {
  const folders = db()
    .prepare(
      `SELECT f.id, f.parent_id AS parentId, f.name, f.created_by AS createdBy, f.deleted_at AS deletedAt,
              f.deleted_by AS deletedBy, du.name AS deletedByName, pf.name AS folderName,
              (SELECT COUNT(*) FROM project_doc_folders c WHERE c.parent_id = f.id)
              + (SELECT COUNT(*) FROM project_documents c WHERE c.folder_id = f.id)
              + (SELECT COUNT(*) FROM project_doc_pages c WHERE c.folder_id = f.id) AS items
       FROM project_doc_folders f
       LEFT JOIN users du ON du.id = f.deleted_by
       LEFT JOIN project_doc_folders pf ON pf.id = f.parent_id
       WHERE f.project_id = ? AND f.deleted_at IS NOT NULL ORDER BY f.deleted_at DESC`,
    )
    .all(projectId);
  const documents = db()
    .prepare(
      `SELECT d.id, d.folder_id AS folderId, d.filename, d.mime, d.size, d.uploaded_by AS uploadedBy, d.deleted_at AS deletedAt,
              d.deleted_by AS deletedBy, du.name AS deletedByName, pf.name AS folderName
       FROM project_documents d
       LEFT JOIN users du ON du.id = d.deleted_by
       LEFT JOIN project_doc_folders pf ON pf.id = d.folder_id
       WHERE d.project_id = ? AND d.deleted_at IS NOT NULL ORDER BY d.deleted_at DESC`,
    )
    .all(projectId);
  return { folders, documents };
}

/**
 * Removes for good what has been in the trash longer than `days` (0 = everything in the trash).
 * Returns the stored names of the files removed with it, so the caller can delete them from disk.
 */
export function purgeTrash(projectId, days = TRASH_DAYS) {
  const old = `deleted_at IS NOT NULL AND julianday(deleted_at) <= julianday('now') - ?`;
  return db().transaction(() => {
    const stored = [];
    const folders = db().prepare(`SELECT id FROM project_doc_folders WHERE project_id = ? AND ${old}`).all(projectId, days);
    for (const { id } of folders) if (getAnyDocFolder(projectId, id)) stored.push(...deleteDocFolder(projectId, id));
    const files = db().prepare(`SELECT id FROM project_documents WHERE project_id = ? AND ${old}`).all(projectId, days);
    for (const { id } of files) {
      const name = deleteDocument(projectId, id);
      if (name) stored.push(name);
    }
    db().prepare(`DELETE FROM project_doc_pages WHERE project_id = ? AND ${old}`).run(projectId, days);
    return stored;
  })();
}

/** What `userId` pinned in the project: [{ kind, id }], oldest pin first. */
export function listPins(projectId, userId) {
  return db()
    .prepare("SELECT kind, item_id AS id FROM project_doc_pins WHERE project_id = ? AND user_id = ? ORDER BY created_at, rowid")
    .all(projectId, userId);
}

export function setPin(projectId, userId, kind, id, pinned) {
  if (pinned) {
    db().prepare("INSERT OR IGNORE INTO project_doc_pins (user_id, project_id, kind, item_id) VALUES (?, ?, ?, ?)").run(userId, projectId, kind, id);
  } else {
    db().prepare("DELETE FROM project_doc_pins WHERE user_id = ? AND project_id = ? AND kind = ? AND item_id = ?").run(userId, projectId, kind, id);
  }
}
