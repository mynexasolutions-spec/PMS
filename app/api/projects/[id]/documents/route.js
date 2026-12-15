import { viewerOf } from "@/lib/docPages";
import { addDocument, getDocFolder, getProjectDocs, purgeTrash } from "@/lib/db/projectDocs";
import { fail } from "@/lib/http";
import { MAX_DOCS_PER_UPLOAD, MAX_DOC_BYTES, loadProjectDocs } from "@/lib/projectDocsApi";
import { cleanName, mimeFor, removeFile, saveFile } from "@/lib/uploads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

/** Every folder and document of the project (what has been in the trash too long is removed first). */
export async function GET(request, { params }) {
  const ctx = await loadProjectDocs(request, params);
  if (ctx.error) return ctx.error;
  for (const stored of purgeTrash(ctx.projectId)) removeFile(stored);
  return Response.json(getProjectDocs(ctx.projectId, viewerOf(ctx)), { headers: noStore });
}

/** Multipart upload: one or more `files` and the `folderId` they go into (files live only inside folders). Validated as a whole before anything is written. */
export async function POST(request, { params }) {
  const ctx = await loadProjectDocs(request, params);
  if (ctx.error) return ctx.error;

  let form;
  try {
    form = await request.formData();
  } catch {
    return fail("Invalid upload.");
  }

  const folderIdRaw = form.get("folderId");
  const folderId = folderIdRaw ? Number(folderIdRaw) : null;
  if (!folderId) return fail("Open a folder first: documents can only be uploaded inside a folder.");
  if (!getDocFolder(ctx.projectId, folderId)) return fail("That folder no longer exists.", 404);

  const files = form.getAll("files").filter((entry) => typeof entry !== "string");
  if (!files.length) return fail("Choose a file to upload.");
  if (files.length > MAX_DOCS_PER_UPLOAD) return fail(`Upload at most ${MAX_DOCS_PER_UPLOAD} files at a time.`);

  const accepted = [];
  for (const file of files) {
    const filename = cleanName(file.name);
    const mime = mimeFor(filename);
    if (!mime) return fail(`"${filename}" is not an allowed file type.`);
    if (file.size > MAX_DOC_BYTES) return fail(`"${filename}" is larger than ${MAX_DOC_BYTES / 1024 / 1024} MB.`);
    accepted.push({ file, filename, mime });
  }

  // `uploaded` names the new files, in the order sent (the page editor places uploaded images with it).
  const uploaded = [];
  for (const { file, filename, mime } of accepted) {
    const storedName = saveFile(Buffer.from(await file.arrayBuffer()), filename);
    const id = addDocument({ projectId: ctx.projectId, folderId, filename, storedName, mime, size: file.size, userId: ctx.user.id });
    uploaded.push({ id, filename, mime });
  }
  return Response.json({ ...getProjectDocs(ctx.projectId, viewerOf(ctx)), uploaded }, { status: 201, headers: noStore });
}
