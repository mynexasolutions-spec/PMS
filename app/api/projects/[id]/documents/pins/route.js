import { getProjectDocs, setPin } from "@/lib/db/projectDocs";
import { viewerOf } from "@/lib/docPages";
import { fail, readJson } from "@/lib/http";
import { loadProjectDocs } from "@/lib/projectDocsApi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** { kind: "folder" | "page" | "file", id, pinned } pins an item to the top of the caller's own documents tree, or unpins it. */
export async function POST(request, { params }) {
  const ctx = await loadProjectDocs(request, params);
  if (ctx.error) return ctx.error;
  const body = await readJson(request);
  const id = Number(body?.id);
  if (!["folder", "page", "file"].includes(body?.kind) || !Number.isInteger(id)) return fail("Invalid pin.");
  setPin(ctx.projectId, ctx.user.id, body.kind, id, Boolean(body.pinned));
  return Response.json(getProjectDocs(ctx.projectId, viewerOf(ctx)));
}
