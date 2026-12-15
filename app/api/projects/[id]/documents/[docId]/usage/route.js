import { getDocument } from "@/lib/db/projectDocs";
import { countPagesUsingImage } from "@/lib/db/projectPages";
import { fail } from "@/lib/http";
import { loadProjectDocs } from "@/lib/projectDocsApi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** { pages }: how many pages show this uploaded image (asked before it is deleted). */
export async function GET(request, { params }) {
  const ctx = await loadProjectDocs(request, params);
  if (ctx.error) return ctx.error;
  const id = Number((await params).docId);
  const doc = Number.isInteger(id) ? getDocument(ctx.projectId, id) : null;
  if (!doc) return fail("Document not found.", 404);
  return Response.json({ pages: countPagesUsingImage(ctx.projectId, doc.id) }, { headers: { "Cache-Control": "no-store" } });
}
