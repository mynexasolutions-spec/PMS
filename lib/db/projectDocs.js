// Project documents: a folder tree per project and the files uploaded into it.
// Access is checked by the API routes (project members only); this module only reads and writes rows.
import { getDb } from "./index.js";
import { listPages } from "./projectPages.js";
const db = () => getDb();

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

/** Every folder and uploaded file of the project, plus the written pages `viewer` ({ userId, admin }) may open; the page builds the tree. */
export function getProjectDocs(projectId, viewer) {
  return {
    folders: db().prepare(`${folderSelect} WHERE f.project_id = ? ORDER BY f.name COLLATE NOCASE`).all(projectId),
    documents: db().prepare(`${docSelect} WHERE d.project_id = ? ORDER BY d.id DESC`).all(projectId),
    pages: viewer ? listPages(projectId, viewer) : [],
  };
}

export function getDocFolder(projectId, folderId) {
  return db().prepare(`${folderSelect} WHERE f.project_id = ? AND f.id = ?`).get(projectId, folderId);
}

/** A folder with this name already directly inside `parentId` (case-insensitive), other than `exceptId`. */
export function folderNameTaken(projectId, parentId, name, exceptId = 0) {
  return Boolean(
    db()
      .prepare("SELECT 1 FROM project_doc_folders WHERE project_id = ? AND parent_id IS ? AND name = ? COLLATE NOCASE AND id != ?")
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

export function getDocument(projectId, docId) {
  return db()
    .prepare(`${docSelect.replace("d.created_at AS createdAt", "d.created_at AS createdAt, d.stored_name AS storedName")} WHERE d.project_id = ? AND d.id = ?`)
    .get(projectId, docId);
}

export function addDocument({ projectId, folderId, filename, storedName, mime, size, userId }) {
  const result = db()
    .prepare("INSERT INTO project_documents (project_id, folder_id, filename, stored_name, mime, size, uploaded_by) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(projectId, folderId, filename, storedName, mime, size, userId);
  return Number(result.lastInsertRowid);
}

/** Deletes the document row and returns its stored file name (or null). */
export function deleteDocument(projectId, docId) {
  const doc = getDocument(projectId, docId);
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
