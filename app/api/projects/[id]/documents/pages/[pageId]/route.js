import { getProjectDocs } from "@/lib/db/projectDocs";
import { savePage, trashPage } from "@/lib/db/projectPages";
import { canEditPage, cleanTitle, loadPage, pageForClient, parseContent } from "@/lib/docPages";
import { fail, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The page with its content and the caller's access ("view", "edit" or "manage"). */
export async function GET(request, { params }) {
  const ctx = await loadPage(request, params);
  if (ctx.error) return ctx.error;
  return Response.json({ page: pageForClient(ctx.page, ctx.access) }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * { revision, title?, content? } saves the page (content is the editor's JSON as a string).
 * `revision` must be the one the editor loaded: if someone saved in between, answers 409 with the current page.
 */
export async function PATCH(request, { params }) {
  const ctx = await loadPage(request, params);
  if (ctx.error) return ctx.error;
  if (!canEditPage(ctx.access)) return fail("You can view this page but not edit it.", 403);
  const body = await readJson(request);
  if (!body || !Number.isInteger(body.revision)) return fail("Invalid save.");

  const change = { revision: body.revision };
  if (body.title !== undefined) change.title = cleanTitle(body.title);
  if (body.content !== undefined) {
    const parsed = parseContent(body.content);
    if (parsed.error) return fail(parsed.error);
    change.content = parsed.content;
    change.plainText = parsed.plainText;
  }

  const saved = savePage(ctx.projectId, ctx.page.id, change, ctx.user.id);
  if (!saved) return fail("Page not found.", 404);
  if (saved.conflict) {
    const who = saved.conflict.updatedBy === ctx.user.id ? "You (in another tab or window)" : saved.conflict.updatedByName ?? "Someone";
    return fail(`${who} changed this page while you were editing.`, 409, {
      page: pageForClient(saved.conflict, ctx.access),
    });
  }
  const { content: _content, ...meta } = saved;
  return Response.json({ page: { ...meta, access: ctx.access } });
}

/** The page's creator or an admin moves it to the trash (restorable, with its history). */
export async function DELETE(request, { params }) {
  const ctx = await loadPage(request, params);
  if (ctx.error) return ctx.error;
  if (ctx.access !== "manage") return fail("Only the page's creator or a Project Admin can delete it.", 403);
  trashPage(ctx.projectId, ctx.page.id, ctx.user.id);
  return Response.json(getProjectDocs(ctx.projectId, ctx.viewer));
}
