import { viewerOf } from "@/lib/docPages";
import { createDocFolder, deleteDocFolder, folderNameTaken, getDocFolder, getProjectDocs, renameDocFolder } from "@/lib/db/projectDocs";
import { fail, readJson } from "@/lib/http";
import { cleanFolderName, loadProjectDocs } from "@/lib/projectDocsApi";
import { removeFile } from "@/lib/uploads";
import { othersPagesInFolderTree } from "@/lib/db/projectPages";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** { name, parentId } creates a folder (parentId null = top level). Any project member may. */
export async function POST(request, { params }) {
  const ctx = await loadProjectDocs(request, params);
  if (ctx.error) return ctx.error;
  const body = await readJson(request);
  const name = cleanFolderName(body?.name);
  if (!name) return fail("Give the folder a name.");
  const parentId = body?.parentId ? Number(body.parentId) : null;
  if (parentId !== null && !getDocFolder(ctx.projectId, parentId)) return fail("The parent folder no longer exists.", 404);
  if (folderNameTaken(ctx.projectId, parentId, name)) return fail(`A folder named "${name}" already exists here.`);
  createDocFolder(ctx.projectId, parentId, name, ctx.user.id);
  return Response.json(getProjectDocs(ctx.projectId, viewerOf(ctx)), { status: 201 });
}

/** { folderId, name } renames a folder: its creator or a Project Admin. */
export async function PATCH(request, { params }) {
  const ctx = await loadProjectDocs(request, params);
  if (ctx.error) return ctx.error;
  const body = await readJson(request);
  const folder = body?.folderId ? getDocFolder(ctx.projectId, Number(body.folderId)) : null;
  if (!folder) return fail("Folder not found.", 404);
  if (!ctx.isAdmin && folder.createdBy !== ctx.user.id) return fail("Only the folder's creator or a Project Admin can rename it.", 403);
  const name = cleanFolderName(body.name);
  if (!name) return fail("Give the folder a name.");
  if (folderNameTaken(ctx.projectId, folder.parentId, name, folder.id)) return fail(`A folder named "${name}" already exists here.`);
  renameDocFolder(ctx.projectId, folder.id, name);
  return Response.json(getProjectDocs(ctx.projectId, viewerOf(ctx)));
}

/** ?folderId= deletes the folder with everything inside it: its creator or a Project Admin. */
export async function DELETE(request, { params }) {
  const ctx = await loadProjectDocs(request, params);
  if (ctx.error) return ctx.error;
  const folderId = Number(new URL(request.url).searchParams.get("folderId"));
  const folder = folderId ? getDocFolder(ctx.projectId, folderId) : null;
  if (!folder) return fail("Folder not found.", 404);
  if (!ctx.isAdmin && folder.createdBy !== ctx.user.id) return fail("Only the folder's creator or a Project Admin can delete it.", 403);
  // Pages can be private to their author, so only an admin may delete a folder holding someone else's pages.
  if (!viewerOf(ctx).admin && othersPagesInFolderTree(ctx.projectId, folder.id, ctx.user.id) > 0) {
    return fail("This folder holds pages written by other people. Ask a Project Admin to delete it.", 403);
  }
  for (const stored of deleteDocFolder(ctx.projectId, folder.id)) removeFile(stored);
  return Response.json(getProjectDocs(ctx.projectId, viewerOf(ctx)));
}
