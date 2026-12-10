import { getVersion, listVersions, savePage } from "@/lib/db/projectPages";
import { canEditPage, loadPage, pageForClient, parseContent } from "@/lib/docPages";
import { fail, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The page's history, newest first; ?versionId= returns one entry with its content. */
export async function GET(request, { params }) {
  const ctx = await loadPage(request, params);
  if (ctx.error) return ctx.error;
  const versionId = Number(new URL(request.url).searchParams.get("versionId"));
  if (versionId) {
    const version = getVersion(ctx.page.id, versionId);
    if (!version) return fail("Version not found.", 404);
    return Response.json({ version: { ...version, content: JSON.parse(version.content) } });
  }
  return Response.json({ versions: listVersions(ctx.page.id) }, { headers: { "Cache-Control": "no-store" } });
}

/** { versionId, revision } puts an earlier version back (as a new save, so it can itself be undone). */
export async function POST(request, { params }) {
  const ctx = await loadPage(request, params);
  if (ctx.error) return ctx.error;
  if (!canEditPage(ctx.access)) return fail("You can view this page but not edit it.", 403);
  const body = await readJson(request);
  const version = body?.versionId ? getVersion(ctx.page.id, Number(body.versionId)) : null;
  if (!version) return fail("Version not found.", 404);

  const parsed = parseContent(version.content);
  if (parsed.error) return fail(parsed.error);
  const saved = savePage(
    ctx.projectId,
    ctx.page.id,
    { revision: Number.isInteger(body.revision) ? body.revision : ctx.page.revision, title: version.title, content: parsed.content, plainText: parsed.plainText },
    ctx.user.id,
  );
  if (!saved) return fail("Page not found.", 404);
  if (saved.conflict) return fail("This page changed meanwhile. Reload it and try again.", 409, { page: pageForClient(saved.conflict, ctx.access) });
  return Response.json({ page: pageForClient(saved, ctx.access) });
}
