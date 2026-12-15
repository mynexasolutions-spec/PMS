// Server helpers for document pages: loading a page with the caller's access, and checking content sent by the editor.
import { isWorkspaceAdmin } from "./access.js";
import { getPage, pageAccess } from "./db/projectPages.js";
import { getDocFolder } from "./db/projectDocs.js";
import { fail } from "./http.js";
import { loadProjectDocs } from "./projectDocsApi.js";

export const MAX_PAGE_TITLE = 200;
export const MAX_PAGE_CONTENT_BYTES = 2 * 1024 * 1024;
export const EMPTY_DOC = '{"type":"doc","content":[]}';

/** Project Admins and workspace admins see and manage every page. */
export const viewerOf = (ctx) => ({ userId: ctx.user.id, admin: Boolean(ctx.isAdmin || isWorkspaceAdmin(ctx.user)) });

/** Signs in, checks project membership, then loads the page in the route and the caller's access to it. */
export async function loadPage(request, params) {
  const ctx = await loadProjectDocs(request, params);
  if (ctx.error) return ctx;
  const pageId = Number((await params).pageId);
  const found = Number.isInteger(pageId) ? getPage(ctx.projectId, pageId) : null;
  // A page in the trash, or inside a trashed folder, opens only from the trash.
  const page = found && !found.deletedAt && getDocFolder(ctx.projectId, found.folderId) ? found : null;
  const viewer = viewerOf(ctx);
  const access = page ? pageAccess(page, viewer) : null;
  // A page the caller may not open answers like a missing one.
  if (!page || !access) return { error: fail("Page not found.", 404) };
  return { ...ctx, viewer, page, access };
}

export const canEditPage = (access) => access === "edit" || access === "manage";

export function cleanTitle(value) {
  // eslint-disable-next-line no-control-regex
  return String(value ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, MAX_PAGE_TITLE) || "Untitled page";
}

// What the editor may store: anything else is refused, so a page never holds markup the editor did not make.
const NODES = new Set([
  "doc", "paragraph", "text", "heading", "bulletList", "orderedList", "listItem", "taskList", "taskItem",
  "blockquote", "codeBlock", "horizontalRule", "hardBreak", "table", "tableRow", "tableHeader", "tableCell", "image",
]);
const IMAGE_ATTRS = new Set(["docId", "alt"]);

/**
 * An image only names an uploaded file of the project (docId); the editor builds its address from that. A page therefore
 * never holds an outside link or inline data as a picture, and the file is served through the members-only documents route.
 */
function checkImage(node) {
  const attrs = node.attrs ?? {};
  if (typeof attrs !== "object" || node.content !== undefined || node.marks !== undefined) return false;
  if (!Object.keys(attrs).every((key) => IMAGE_ATTRS.has(key))) return false;
  if (!Number.isInteger(attrs.docId) || attrs.docId <= 0) return false;
  return attrs.alt == null || (typeof attrs.alt === "string" && attrs.alt.length <= 300);
}
const MARKS = new Set(["bold", "italic", "underline", "strike", "code", "link"]);
const SAFE_LINK = /^(https?:|mailto:|tel:|\/|#)/i;

function checkNode(node, depth) {
  if (!node || typeof node !== "object" || depth > 60) return false;
  if (!NODES.has(node.type)) return false;
  if (node.type === "text" && typeof node.text !== "string") return false;
  if (node.type === "image") return checkImage(node);
  for (const mark of node.marks ?? []) {
    if (!MARKS.has(mark?.type)) return false;
    if (mark.type === "link" && !SAFE_LINK.test(String(mark.attrs?.href ?? "").trim())) return false;
  }
  if (node.content !== undefined && !Array.isArray(node.content)) return false;
  return (node.content ?? []).every((child) => checkNode(child, depth + 1));
}

const BLOCKS = new Set(["paragraph", "heading", "codeBlock", "listItem", "taskItem", "tableRow", "blockquote"]);

/** The page's words in reading order (for search). */
export function plainTextOf(node) {
  if (node.type === "text") return node.text;
  if (node.type === "hardBreak") return "\n";
  if (node.type === "tableCell" || node.type === "tableHeader") return `${(node.content ?? []).map(plainTextOf).join(" ")}\t`;
  const inner = (node.content ?? []).map(plainTextOf).join("");
  return BLOCKS.has(node.type) ? `${inner}\n` : inner;
}

/** Checks editor content sent as a JSON string; returns { content, plainText } or { error }. */
export function parseContent(raw) {
  if (typeof raw !== "string") return { error: "Invalid page content." };
  if (Buffer.byteLength(raw) > MAX_PAGE_CONTENT_BYTES) return { error: "This page is too large (2 MB at most)." };
  let doc;
  try {
    doc = JSON.parse(raw);
  } catch {
    return { error: "Invalid page content." };
  }
  if (doc?.type !== "doc" || !checkNode(doc, 0)) return { error: "The page contains something that can't be saved." };
  return { content: JSON.stringify(doc), plainText: plainTextOf(doc).replace(/\n{3,}/g, "\n\n").trim() };
}

/** A page as the editor receives it. */
export function pageForClient(page, access) {
  return { ...page, access, content: JSON.parse(page.content || EMPTY_DOC) };
}
