import { deleteFolder, updateFolder } from "@/lib/db/expenses";
import { cleanColor, cleanText, folderJson, loadFolder } from "@/lib/expenseApi";
import { fail, noContent, readJson } from "@/lib/http";
import { removeFile } from "@/lib/uploads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request, { params }) {
  const ctx = await loadFolder(request, params);
  if (ctx.error) return ctx.error;
  return folderJson(ctx.folderId, ctx.user.id);
}

/** Rename the folder or change its description / colour (folder admins). */
export async function PATCH(request, { params }) {
  const ctx = await loadFolder(request, params, { admin: true });
  if (ctx.error) return ctx.error;
  const body = await readJson(request);
  if (!body) return fail("Invalid request.");

  const patch = {};
  if (body.name !== undefined) {
    patch.name = cleanText(body.name, 60);
    if (!patch.name) return fail("A folder name is required.");
  }
  if (body.description !== undefined) patch.description = cleanText(body.description, 200);
  if (body.color !== undefined) patch.color = cleanColor(body.color, ctx.folder.color);
  updateFolder(ctx.folderId, patch);
  return folderJson(ctx.folderId, ctx.user.id);
}

/** Only the owner may delete the folder, with everything in it. */
export async function DELETE(request, { params }) {
  const ctx = await loadFolder(request, params, { admin: true });
  if (ctx.error) return ctx.error;
  if (ctx.folder.createdBy !== ctx.user.id) return fail("Only the folder owner can delete it.", 403);
  deleteFolder(ctx.folderId).forEach(removeFile);
  return noContent();
}
