import { createColumn, deleteColumn, getColumn, getColumns, reorderColumns, updateColumn } from "@/lib/db/expenses";
import { cleanColor, cleanText, folderJson, loadFolder } from "@/lib/expenseApi";
import { fail, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_COLUMNS = 12;

/** Kanban columns are managed by folder admins only. */
export async function POST(request, { params }) {
  const ctx = await loadFolder(request, params, { admin: true });
  if (ctx.error) return ctx.error;
  const body = await readJson(request);
  const name = cleanText(body?.name, 40);
  if (!name) return fail("A column name is required.");
  if (getColumns(ctx.folderId).length >= MAX_COLUMNS) return fail(`A board can have at most ${MAX_COLUMNS} columns.`);
  createColumn(ctx.folderId, name, cleanColor(body?.color, "#64748b"));
  return folderJson(ctx.folderId, ctx.user.id, 201);
}

/** { columnId, name?, color? } edits a column; { order: [ids] } reorders them. */
export async function PATCH(request, { params }) {
  const ctx = await loadFolder(request, params, { admin: true });
  if (ctx.error) return ctx.error;
  const body = await readJson(request);
  if (!body) return fail("Invalid request.");

  if (Array.isArray(body.order)) {
    reorderColumns(ctx.folderId, body.order.map(Number).filter(Number.isInteger));
    return folderJson(ctx.folderId, ctx.user.id);
  }

  const column = getColumn(ctx.folderId, Number(body.columnId));
  if (!column) return fail("Column not found.", 404);
  const patch = {};
  if (body.name !== undefined) {
    patch.name = cleanText(body.name, 40);
    if (!patch.name) return fail("A column name is required.");
  }
  if (body.color !== undefined) patch.color = cleanColor(body.color, column.color);
  updateColumn(ctx.folderId, column.id, patch);
  return folderJson(ctx.folderId, ctx.user.id);
}

/** Deletes a column; its projects move to ?moveTo= (or the first other column). The last column cannot go. */
export async function DELETE(request, { params }) {
  const ctx = await loadFolder(request, params, { admin: true });
  if (ctx.error) return ctx.error;
  const url = new URL(request.url);
  const columnId = Number(url.searchParams.get("columnId"));
  const columns = getColumns(ctx.folderId);
  if (!columns.some((c) => c.id === columnId)) return fail("Column not found.", 404);
  const others = columns.filter((c) => c.id !== columnId);
  if (!others.length) return fail("A board needs at least one column.");
  const requested = Number(url.searchParams.get("moveTo"));
  const moveTo = others.some((c) => c.id === requested) ? requested : others[0].id;
  deleteColumn(ctx.folderId, columnId, moveTo);
  return folderJson(ctx.folderId, ctx.user.id);
}
