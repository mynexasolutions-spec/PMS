import { viewerOf } from "@/lib/docPages";
import {
  TRASH_DAYS,
  deleteDocFolder,
  deleteDocument,
  freeFolderName,
  getAnyDocFolder,
  getAnyDocument,
  getDocFolder,
  getProjectDocs,
  purgeTrash,
  restoreDocItem,
  trashedFoldersAndFiles,
} from "@/lib/db/projectDocs";
import { deletePage, getPage, othersPagesInFolderTree, pageAccess, trashedPages } from "@/lib/db/projectPages";
import { fail, readJson } from "@/lib/http";
import { loadProjectDocs } from "@/lib/projectDocsApi";
import { removeFile } from "@/lib/uploads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

// Who may restore or remove an item for good: whoever could delete it, and whoever put it in the trash.
const mayFolder = (ctx, folder) => ctx.isAdmin || folder.createdBy === ctx.user.id || folder.deletedBy === ctx.user.id;
const mayFile = (ctx, doc) => ctx.isAdmin || doc.uploadedBy === ctx.user.id || doc.deletedBy === ctx.user.id;

/** The trash as the caller sees it: folders and files of the project, and the pages they may open. */
function trashOf(ctx) {
  const viewer = viewerOf(ctx);
  const { folders, documents } = trashedFoldersAndFiles(ctx.projectId);
  return {
    days: TRASH_DAYS,
    canEmpty: viewer.admin,
    folders: folders.map((f) => ({ ...f, canManage: mayFolder(ctx, f) })),
    documents: documents.map((d) => ({ ...d, canManage: mayFile(ctx, d) })),
    pages: trashedPages(ctx.projectId, viewer).map((p) => ({ ...p, canManage: p.access === "manage" })),
  };
}

const answer = (ctx) => Response.json({ ...getProjectDocs(ctx.projectId, viewerOf(ctx)), trash: trashOf(ctx) }, { headers: noStore });

export async function GET(request, { params }) {
  const ctx = await loadProjectDocs(request, params);
  if (ctx.error) return ctx.error;
  for (const stored of purgeTrash(ctx.projectId)) removeFile(stored);
  return Response.json({ trash: trashOf(ctx) }, { headers: noStore });
}

/** The folder an item sits in, when that folder is itself in the trash (the item can't come back before it). */
function trashedParent(ctx, folderId) {
  if (!folderId || getDocFolder(ctx.projectId, folderId)) return null;
  return getAnyDocFolder(ctx.projectId, folderId) ?? { name: "its folder" };
}

/** { action: "restore" | "delete", kind: "folder" | "page" | "file", id } restores an item or removes it for good. */
export async function POST(request, { params }) {
  const ctx = await loadProjectDocs(request, params);
  if (ctx.error) return ctx.error;
  const body = await readJson(request);
  const { action, kind } = body ?? {};
  const id = Number(body?.id);
  if (!["restore", "delete"].includes(action) || !["folder", "page", "file"].includes(kind) || !Number.isInteger(id)) return fail("Invalid request.");
  const viewer = viewerOf(ctx);
  const restore = action === "restore";
  const blocked = (parent) => fail(`It was inside "${parent.name}", which is in the trash too. Restore that folder first.`);

  if (kind === "folder") {
    const folder = getAnyDocFolder(ctx.projectId, id);
    const row = folder && trashedFoldersAndFiles(ctx.projectId).folders.find((f) => f.id === id);
    if (!row) return fail("That folder is not in the trash.", 404);
    if (!mayFolder(ctx, row)) return fail("Only the folder's creator, the person who deleted it or a Project Admin can do this.", 403);
    if (restore) {
      const parent = trashedParent(ctx, folder.parentId);
      if (parent) return blocked(parent);
      restoreDocItem(ctx.projectId, "folder", id, freeFolderName(ctx.projectId, folder.parentId ?? null, folder.name, id));
    } else {
      if (!viewer.admin && othersPagesInFolderTree(ctx.projectId, id, ctx.user.id) > 0) {
        return fail("This folder holds pages written by other people. Ask a Project Admin to delete it for good.", 403);
      }
      for (const stored of deleteDocFolder(ctx.projectId, id)) removeFile(stored);
    }
  } else if (kind === "file") {
    const doc = getAnyDocument(ctx.projectId, id);
    const row = doc && trashedFoldersAndFiles(ctx.projectId).documents.find((d) => d.id === id);
    if (!row) return fail("That file is not in the trash.", 404);
    if (!mayFile(ctx, row)) return fail("Only the uploader, the person who deleted it or a Project Admin can do this.", 403);
    if (restore) {
      const parent = trashedParent(ctx, doc.folderId);
      if (parent) return blocked(parent);
      restoreDocItem(ctx.projectId, "file", id);
    } else {
      const stored = deleteDocument(ctx.projectId, id);
      if (stored) removeFile(stored);
    }
  } else {
    const page = getPage(ctx.projectId, id);
    if (!page?.deletedAt || !pageAccess(page, viewer)) return fail("That page is not in the trash.", 404);
    if (pageAccess(page, viewer) !== "manage") return fail("Only the page's creator or a Project Admin can do this.", 403);
    if (restore) {
      const parent = trashedParent(ctx, page.folderId);
      if (parent) return blocked(parent);
      restoreDocItem(ctx.projectId, "page", id);
    } else {
      deletePage(ctx.projectId, id);
    }
  }
  return answer(ctx);
}

/** Empties the trash: Project Admins and workspace admins. */
export async function DELETE(request, { params }) {
  const ctx = await loadProjectDocs(request, params);
  if (ctx.error) return ctx.error;
  if (!viewerOf(ctx).admin) return fail("Only a Project Admin can empty the trash.", 403);
  for (const stored of purgeTrash(ctx.projectId, 0)) removeFile(stored);
  return answer(ctx);
}
