import { viewerOf } from "@/lib/docPages";
import { getDocument, getProjectDocs, renameDocument, trashDocItem } from "@/lib/db/projectDocs";
import { fail, readJson } from "@/lib/http";
import { loadProjectDocs } from "@/lib/projectDocsApi";
import { INLINE_IMAGE_TYPES, cleanName, readFile } from "@/lib/uploads";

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

/** { filename } renames a document (its extension stays): the uploader or a Project Admin. */
export async function PATCH(request, { params }) {
  const ctx = await loadProjectDocs(request, params);
  if (ctx.error) return ctx.error;
  const id = await docId(params);
  const doc = id === null ? null : getDocument(ctx.projectId, id);
  if (!doc) return fail("Document not found.", 404);
  if (!ctx.isAdmin && doc.uploadedBy !== ctx.user.id) return fail("Only the uploader or a Project Admin can rename this document.", 403);
  const body = await readJson(request);
  const raw = String(body?.filename ?? "").trim();
  if (!raw) return fail("Give the file a name.");
  const ext = doc.filename.includes(".") ? doc.filename.slice(doc.filename.lastIndexOf(".")) : "";
  const withExt = ext && !raw.toLowerCase().endsWith(ext.toLowerCase()) ? `${raw}${ext}` : raw;
  const filename = cleanName(withExt);
  if (!filename) return fail("Give the file a name.");
  renameDocument(ctx.projectId, doc.id, filename);
  return Response.json(getProjectDocs(ctx.projectId, viewerOf(ctx)));
}

/** The uploader or a Project Admin moves a document to the trash. */
export async function DELETE(request, { params }) {
  const ctx = await loadProjectDocs(request, params);
  if (ctx.error) return ctx.error;
  const id = await docId(params);
  const doc = id === null ? null : getDocument(ctx.projectId, id);
  if (!doc) return fail("Document not found.", 404);
  if (!ctx.isAdmin && doc.uploadedBy !== ctx.user.id) return fail("Only the uploader or a Project Admin can delete this document.", 403);
  trashDocItem(ctx.projectId, "file", doc.id, ctx.user.id);
  return Response.json(getProjectDocs(ctx.projectId, viewerOf(ctx)));
}
