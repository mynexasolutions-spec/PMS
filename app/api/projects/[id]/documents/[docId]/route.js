import { viewerOf } from "@/lib/docPages";
import { deleteDocument, getDocument, getProjectDocs } from "@/lib/db/projectDocs";
import { fail } from "@/lib/http";
import { loadProjectDocs } from "@/lib/projectDocsApi";
import { INLINE_IMAGE_TYPES, readFile, removeFile } from "@/lib/uploads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Besides raster images, PDFs may open in the browser (?inline=1); everything else is always downloaded.
const INLINE_TYPES = new Set([...INLINE_IMAGE_TYPES, "application/pdf"]);

async function docId(params) {
  const id = Number((await params).docId);
  return Number.isInteger(id) ? id : null;
}

/** Downloads the document (or shows an image / PDF with ?inline=1). */
export async function GET(request, { params }) {
  const ctx = await loadProjectDocs(request, params);
  if (ctx.error) return ctx.error;
  const id = await docId(params);
  const doc = id === null ? null : getDocument(ctx.projectId, id);
  if (!doc) return fail("Document not found.", 404);

  let data;
  try {
    data = readFile(doc.storedName);
  } catch {
    return fail("The file is missing from the server.", 404);
  }
  const inline = new URL(request.url).searchParams.get("inline") === "1" && INLINE_TYPES.has(doc.mime);
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": doc.mime,
      "Content-Length": String(data.length),
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(doc.filename)}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=3600",
    },
  });
}

/** The uploader or a Project Admin deletes a document. */
export async function DELETE(request, { params }) {
  const ctx = await loadProjectDocs(request, params);
  if (ctx.error) return ctx.error;
  const id = await docId(params);
  const doc = id === null ? null : getDocument(ctx.projectId, id);
  if (!doc) return fail("Document not found.", 404);
  if (!ctx.isAdmin && doc.uploadedBy !== ctx.user.id) return fail("Only the uploader or a Project Admin can delete this document.", 403);
  const stored = deleteDocument(ctx.projectId, doc.id);
  if (stored) removeFile(stored);
  return Response.json(getProjectDocs(ctx.projectId, viewerOf(ctx)));
}
