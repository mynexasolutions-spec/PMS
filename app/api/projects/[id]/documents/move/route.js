import { canEditPage, viewerOf } from "@/lib/docPages";
import { folderIsWithin, folderNameTaken, getDocFolder, getDocument, getProjectDocs, moveDocItem } from "@/lib/db/projectDocs";
import { getPage, pageAccess } from "@/lib/db/projectPages";
import { fail, readJson } from "@/lib/http";
import { loadProjectDocs } from "@/lib/projectDocsApi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * { kind: "folder" | "page" | "file", id, folderId } moves an item into another folder (a folder may also go to the top level, folderId null).
 * Folders: their creator or a Project Admin. Pages: anyone who may edit them. Files: their uploader or a Project Admin.
 */
export async function POST(request, { params }) {
  const ctx = await loadProjectDocs(request, params);
  if (ctx.error) return ctx.error;
  const body = await readJson(request);
  const kind = body?.kind;
  const id = Number(body?.id);
  if (!["folder", "page", "file"].includes(kind) || !Number.isInteger(id)) return fail("Invalid move.");
  const targetId = body.folderId ? Number(body.folderId) : null;
  if (kind !== "folder" && !targetId) return fail("Pages and files go inside a folder: pick one.");
  if (targetId && !getDocFolder(ctx.projectId, targetId)) return fail("That folder no longer exists.", 404);
  const viewer = viewerOf(ctx);

  if (kind === "folder") {
    const folder = getDocFolder(ctx.projectId, id);
    if (!folder) return fail("Folder not found.", 404);
    if (!ctx.isAdmin && folder.createdBy !== ctx.user.id) return fail("Only the folder's creator or a Project Admin can move it.", 403);
    if (targetId && folderIsWithin(ctx.projectId, targetId, folder.id)) return fail("A folder can't go inside itself or one of its own sub-folders.");
    if ((folder.parentId ?? null) === targetId) return Response.json(getProjectDocs(ctx.projectId, viewer));
    if (folderNameTaken(ctx.projectId, targetId, folder.name, folder.id)) return fail(`A folder named "${folder.name}" is already there. Rename one of them first.`);
  } else if (kind === "page") {
    const page = getPage(ctx.projectId, id);
    const access = page && !page.deletedAt ? pageAccess(page, viewer) : null;
    if (!access || !getDocFolder(ctx.projectId, page.folderId)) return fail("Page not found.", 404);
    if (!canEditPage(access)) return fail("You can view this page but not move it.", 403);
  } else {
    const doc = getDocument(ctx.projectId, id);
    if (!doc) return fail("Document not found.", 404);
    if (!ctx.isAdmin && doc.uploadedBy !== ctx.user.id) return fail("Only the uploader or a Project Admin can move this file.", 403);
  }

  moveDocItem(ctx.projectId, kind, id, targetId);
  return Response.json(getProjectDocs(ctx.projectId, viewer));
}
