import { getDocument } from "@/lib/db/projectDocs";
import { loadPage } from "@/lib/docPages";
import { pageToDocx } from "@/lib/docxExport";
import { fail } from "@/lib/http";
import { readFile } from "@/lib/uploads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Downloads the page as a Word (.docx) file. Anyone who can open the page may. */
export async function GET(request, { params }) {
  const ctx = await loadPage(request, params);
  if (ctx.error) return ctx.error;
  // Images come only from this project's files that are not in the trash.
  const loadImage = async (docId) => {
    const doc = getDocument(ctx.projectId, docId);
    return doc ? { data: readFile(doc.storedName), mime: doc.mime } : null;
  };
  let data;
  try {
    data = await pageToDocx({ title: ctx.page.title, content: JSON.parse(ctx.page.content), author: ctx.page.createdByName, loadImage });
  } catch (error) {
    console.error("Page export failed:", error);
    return fail("This page could not be turned into a Word file.", 500);
  }
  // eslint-disable-next-line no-control-regex
  const filename = `${ctx.page.title.replace(/[\u0000-\u001f\\/:*?"<>|]/g, "").trim() || "Untitled page"}.docx`;
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Length": String(data.length),
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    },
  });
}
