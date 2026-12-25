import { getDocFolder, getProjectDocs } from "@/lib/db/projectDocs";
import { createPage, searchPages } from "@/lib/db/projectPages";
import { cleanTitle, pageForClient, viewerOf } from "@/lib/docPages";
import { fail, readJson } from "@/lib/http";
import { loadProjectDocs } from "@/lib/projectDocsApi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** ?q= searches the titles and text of the pages the caller may open. */
export async function GET(request, { params }) {
  const ctx = await loadProjectDocs(request, params);
  if (ctx.error) return ctx.error;
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 100);
  if (!q) return Response.json({ results: [] });
  return Response.json({ results: searchPages(ctx.projectId, viewerOf(ctx), q) }, { headers: { "Cache-Control": "no-store" } });
}

/** { folderId, title? } creates a page inside a folder; any member may. Every member can view it; its creator and admins can edit. */
export async function POST(request, { params }) {
  const ctx = await loadProjectDocs(request, params);
  if (ctx.error) return ctx.error;
  const body = await readJson(request);
  const folderId = body?.folderId ? Number(body.folderId) : null;
  if (!folderId) return fail("Open a folder first: pages are created inside a folder.");
  if (!getDocFolder(ctx.projectId, folderId)) return fail("That folder no longer exists.", 404);
  const page = createPage(ctx.projectId, folderId, cleanTitle(body?.title), ctx.user.id);
  return Response.json({ page: pageForClient(page, "manage"), ...getProjectDocs(ctx.projectId, viewerOf(ctx)) }, { status: 201 });
}
