import { createCategory, deleteCategory, getCategories, getCategory, updateCategory } from "@/lib/db/expenses";
import { cleanColor, cleanText, folderJson, loadFolder } from "@/lib/expenseApi";
import { fail, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_CATEGORIES = 40;
const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Expense categories are managed by folder admins only. */
export async function POST(request, { params }) {
  const ctx = await loadFolder(request, params, { admin: true });
  if (ctx.error) return ctx.error;
  const body = await readJson(request);
  const name = cleanText(body?.name, 40);
  if (!name) return fail("A category name is required.");
  const existing = getCategories(ctx.folderId);
  if (existing.length >= MAX_CATEGORIES) return fail(`A folder can have at most ${MAX_CATEGORIES} categories.`);
  if (existing.some((c) => sameName(c.name, name))) return fail("That category already exists.");
  createCategory(ctx.folderId, name, cleanColor(body?.color, "#64748b"));
  return folderJson(ctx.folderId, ctx.user.id, 201);
}

export async function PATCH(request, { params }) {
  const ctx = await loadFolder(request, params, { admin: true });
  if (ctx.error) return ctx.error;
  const body = await readJson(request);
  const category = getCategory(ctx.folderId, Number(body?.categoryId));
  if (!category) return fail("Category not found.", 404);
  const patch = {};
  if (body.name !== undefined) {
    patch.name = cleanText(body.name, 40);
    if (!patch.name) return fail("A category name is required.");
    if (getCategories(ctx.folderId).some((c) => c.id !== category.id && sameName(c.name, patch.name))) return fail("That category already exists.");
  }
  if (body.color !== undefined) patch.color = cleanColor(body.color, category.color);
  updateCategory(ctx.folderId, category.id, patch);
  return folderJson(ctx.folderId, ctx.user.id);
}

/** Expenses in a deleted category stay, without a category. */
export async function DELETE(request, { params }) {
  const ctx = await loadFolder(request, params, { admin: true });
  if (ctx.error) return ctx.error;
  const categoryId = Number(new URL(request.url).searchParams.get("categoryId"));
  if (!deleteCategory(ctx.folderId, categoryId)) return fail("Category not found.", 404);
  return folderJson(ctx.folderId, ctx.user.id);
}
