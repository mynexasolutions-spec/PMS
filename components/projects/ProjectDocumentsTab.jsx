"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronRight,
  Download,
  Ellipsis,
  Eye,
  File,
  FileArchive,
  FileImage,
  FilePlus,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Home,
  Pencil,
  Presentation,
  Search,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import Avatar from "@/components/ui/Avatar";
import { useCloseOnOutsideClick } from "@/components/ui/useCloseOnOutsideClick";
import { request, upload } from "@/lib/api";
import PageWorkspace, { isShared, usePageSearch } from "./docs/PageWorkspace";

// Kept in step with lib/projectDocsApi.js and the ALLOWED list in lib/uploads.js.
const MAX_BYTES = 25 * 1024 * 1024;
const MAX_FILES = 10;
const ACCEPT = ".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.md,.png,.jpg,.jpeg,.gif,.webp,.zip";
const INLINE = new Set(["application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp"]);

function fileLook(filename) {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  if (["doc", "docx"].includes(ext)) return { Icon: FileText, tone: "bg-blue-50 text-blue-600", tag: "Word" };
  if (ext === "pdf") return { Icon: FileText, tone: "bg-red-50 text-red-600", tag: "PDF" };
  if (["xls", "xlsx", "csv"].includes(ext)) return { Icon: FileSpreadsheet, tone: "bg-emerald-50 text-emerald-600", tag: ext === "csv" ? "CSV" : "Excel" };
  if (["ppt", "pptx"].includes(ext)) return { Icon: Presentation, tone: "bg-orange-50 text-orange-600", tag: "PowerPoint" };
  if (["png", "jpg", "jpeg", "gif", "webp"].includes(ext)) return { Icon: FileImage, tone: "bg-purple-50 text-purple-600", tag: "Image" };
  if (ext === "zip") return { Icon: FileArchive, tone: "bg-amber-50 text-amber-700", tag: "ZIP" };
  return { Icon: File, tone: "bg-slate-100 text-slate-600", tag: ext.toUpperCase() || "File" };
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Stored as UTC "YYYY-MM-DD HH:MM:SS". */
function formatWhen(value) {
  if (!value) return "";
  const d = new Date(value.includes("T") ? value : `${value.replace(" ", "T")}Z`);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(d);
}

/** Rename / delete menu on a folder card. */
function FolderMenu({ onRename, onDelete }) {
  const [open, setOpen] = useState(false);
  useCloseOnOutsideClick(open, () => setOpen(false));
  return (
    <div className="relative" onClick={(e) => e.stopPropagation()}>
      <button type="button" className="dots-btn" aria-label="Folder options" aria-expanded={open} onClick={(e) => (e.stopPropagation(), setOpen((v) => !v))}>
        <Ellipsis size={17} />
      </button>
      {open && (
        <div className="menu-popover">
          <button type="button" onClick={() => (setOpen(false), onRename())}>
            <Pencil size={16} /> Rename
          </button>
          <button type="button" className="danger" onClick={() => (setOpen(false), onDelete())}>
            <Trash2 size={16} /> Delete folder
          </button>
        </div>
      )}
    </div>
  );
}

/** Asks for a folder name (new folder or rename). */
function FolderNameModal({ title, initial, onCancel, onSave }) {
  const [name, setName] = useState(initial);
  const [saving, setSaving] = useState(false);
  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs" onClick={onCancel}>
      <form
        className="w-full max-w-sm rounded-2xl border border-line bg-white p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim() || saving) return;
          setSaving(true);
          const ok = await onSave(name.trim());
          setSaving(false);
          if (ok) onCancel();
        }}
      >
        <h3 className="mb-3 text-[17px] font-bold">{title}</h3>
        <input
          autoFocus
          value={name}
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Contracts, Designs, Invoices"
          className="w-full rounded-xl border border-line px-3 py-2.5 text-[14px] outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
        />
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="btn-secondary">
            Cancel
          </button>
          <button type="submit" disabled={!name.trim() || saving} className="btn-primary disabled:opacity-50">
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </div>
  );
}

/** The ?page= of the address bar (a shared link to a page). */
function pageFromUrl() {
  const id = Number(new URLSearchParams(window.location.search).get("page"));
  return Number.isInteger(id) && id > 0 ? { id, fresh: false } : null;
}

/** Keeps ?page= in the address bar in step with the open page, so the link can be copied or reloaded. */
function setPageInUrl(id) {
  const params = new URLSearchParams(window.location.search);
  if (id) params.set("page", String(id));
  else params.delete("page");
  const query = params.toString();
  window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
}

/**
 * Project documents: folders (nested) holding uploaded files any member can add, and pages written in the app
 * (private to their author and admins until shared with project members; downloadable as .docx).
 */
export default function ProjectDocumentsTab({ project }) {
  const { currentUser, notify, confirmDialog } = useApp();
  const [data, setData] = useState({ folders: [], documents: [], pages: [] });
  const [openPage, setOpenPage] = useState(null); // { id, fresh }
  const [fullscreen, setFullscreen] = useState(false);
  const [sideQuery, setSideQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [folderId, setFolderId] = useState(null); // null = top level
  const [query, setQuery] = useState("");
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [nameModal, setNameModal] = useState(null); // { folder } to rename, {} for a new one
  const fileInput = useRef(null);

  const isAdmin =
    project?.isProjectAdmin ||
    project?.createdBy === currentUser?.id ||
    (project?.members || []).some((m) => m.userId === currentUser?.id && m.role === "admin");
  const base = `/api/projects/${project.id}/documents`;

  const load = useCallback(async () => {
    const { ok, data: next } = await request(base);
    setLoading(false);
    if (ok && next) setData({ pages: [], ...next });
  }, [base]);

  useEffect(() => {
    load();
  }, [load]);

  // A link to a page opens it. Read after mounting: the server render has no address bar, and both renders must match.
  // Leaving the Documents tab drops ?page= so other tabs don't carry it.
  // (Kept in a ref, so React's dev-mode double run of effects still finds it after the cleanup removed it from the URL.)
  const linkedPage = useRef(undefined);
  useEffect(() => {
    if (linkedPage.current === undefined) linkedPage.current = pageFromUrl();
    if (linkedPage.current) showPage(linkedPage.current.id);
    return () => setPageInUrl(null);
  }, []);

  const folderById = useMemo(() => new Map(data.folders.map((f) => [f.id, f])), [data.folders]);
  // A folder deleted by someone else while open falls back to the top level.
  const current = folderId != null ? folderById.get(folderId) ?? null : null;
  const currentId = current?.id ?? null;

  const pathOf = useCallback(
    (id) => {
      const path = [];
      for (let f = folderById.get(id); f && path.length < 50; f = folderById.get(f.parentId)) path.unshift(f);
      return path;
    },
    [folderById],
  );

  const countIn = useCallback(
    (id) =>
      data.folders.filter((f) => f.parentId === id).length +
      data.documents.filter((d) => d.folderId === id).length +
      data.pages.filter((p) => p.folderId === id).length,
    [data],
  );

  const q = query.trim().toLowerCase();
  const folders = q ? [] : data.folders.filter((f) => f.parentId === currentId);
  const documents = q
    ? data.documents.filter((d) => [d.filename, d.uploadedByName].some((t) => t?.toLowerCase().includes(q)))
    : data.documents.filter((d) => d.folderId === currentId);
  // Search looks through page text on the server; without a query the open folder's pages are listed.
  const pageResults = usePageSearch(base, query);
  const pages = q ? pageResults ?? data.pages.filter((p) => p.title.toLowerCase().includes(q)) : data.pages.filter((p) => p.folderId === currentId);

  /** Sends a change; every endpoint answers with the whole document list. */
  async function send(url, method, body) {
    const { ok, data: next } = await request(url, method, body);
    if (!ok) {
      notify(next?.error ?? "Something went wrong.");
      return false;
    }
    if (next?.folders) setData({ pages: [], ...next });
    return true;
  }

  function showPage(id, fresh = false) {
    setOpenPage(id ? { id, fresh } : null);
    setPageInUrl(id);
  }

  /** Creates an empty page in `folderId` and opens it with the title selected. */
  async function newPage(folderId) {
    if (!folderId) return notify("Open a folder first: pages are created inside a folder.");
    const { ok, data: next } = await request(`${base}/pages`, "POST", { folderId });
    if (!ok) return notify(next?.error ?? "Could not create the page.");
    setData({ folders: next.folders, documents: next.documents, pages: next.pages });
    showPage(next.page.id, true);
  }

  // Title and sharing changes made in the editor show up in the lists without reloading them.
  const updatePageMeta = useCallback((meta) => {
    setData((prev) => ({ ...prev, pages: prev.pages.map((p) => (p.id === meta.id ? { ...p, ...meta } : p)) }));
  }, []);

  async function uploadFiles(list) {
    const files = [...list];
    if (!files.length || uploading) return;
    if (!current) return notify("Open a folder first: documents can only be uploaded inside a folder.");
    if (files.length > MAX_FILES) return notify(`Upload at most ${MAX_FILES} files at a time.`);
    const big = files.find((f) => f.size > MAX_BYTES);
    if (big) return notify(`"${big.name}" is larger than 25 MB.`);

    const form = new FormData();
    for (const file of files) form.append("files", file);
    form.append("folderId", String(currentId));
    setUploading(true);
    const { ok, data: next } = await upload(base, form);
    setUploading(false);
    if (!ok) return notify(next?.error ?? "Upload failed.");
    if (next?.folders) setData({ pages: [], ...next });
    notify(`${files.length} file${files.length === 1 ? "" : "s"} uploaded to ${current.name}.`);
  }

  async function deleteFolder(folder) {
    const inside = countIn(folder.id);
    const ok = await confirmDialog({
      title: `Delete "${folder.name}"?`,
      message: inside ? "Everything inside it (sub-folders, pages and files) will be deleted too. This can't be undone." : "This can't be undone.",
      confirmText: "Delete",
      type: "danger",
    });
    if (ok && (await send(`${base}/folders?folderId=${folder.id}`, "DELETE"))) notify("Folder deleted.");
  }

  async function deleteDoc(doc) {
    const ok = await confirmDialog({ title: `Delete "${doc.filename}"?`, message: "This can't be undone.", confirmText: "Delete", type: "danger" });
    if (ok && (await send(`${base}/${doc.id}`, "DELETE"))) notify("Document deleted.");
  }

  const crumbs = current ? pathOf(current.id) : [];
  const empty = !loading && folders.length === 0 && documents.length === 0 && pages.length === 0;

  if (openPage) {
    const page = data.pages.find((p) => p.id === openPage.id);
    // The page's folder (known once the list has loaded; a page opened from a link may arrive first).
    const pageFolderId = page?.folderId ?? currentId;
    return (
      <PageWorkspace
        key={openPage.id}
        fullscreen={fullscreen}
        setFullscreen={setFullscreen}
        query={sideQuery}
        setQuery={setSideQuery}
        project={project}
        base={base}
        pageId={openPage.id}
        fresh={openPage.fresh}
        folderPath={pageFolderId ? pathOf(pageFolderId) : []}
        folderPages={data.pages.filter((p) => p.folderId === pageFolderId)}
        onOpenPage={(id) => showPage(id)}
        onNewPage={() => newPage(pageFolderId)}
        onClose={() => {
          if (page?.folderId) setFolderId(page.folderId);
          setFullscreen(false);
          showPage(null);
        }}
        onDocs={(next) => next?.folders && setData({ folders: next.folders, documents: next.documents, pages: next.pages ?? [] })}
        onPageMeta={updatePageMeta}
        notify={notify}
        confirmDialog={confirmDialog}
      />
    );
  }

  return (
    <div
      className={`panel relative p-4 transition sm:p-5 ${dragOver ? "ring-2 ring-brand-400 ring-offset-2" : ""}`}
      onDragOver={(e) => {
        if (![...e.dataTransfer.types].includes("Files")) return;
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setDragOver(false)}
      onDrop={(e) => {
        if (!e.dataTransfer.files?.length) return;
        e.preventDefault();
        setDragOver(false);
        uploadFiles(e.dataTransfer.files);
      }}
    >
      {/* Header */}
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="eyebrow">Project documents</p>
          <h3 className="text-[18px] font-bold">{project.name} Documents</h3>
          <p className="mt-0.5 text-[13px] text-muted">
            {current ? `Write a page or upload files into ${current.name} (or drag them here).` : "Create or open a folder to write pages and upload documents into it."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setNameModal({})} className="btn-secondary">
            <FolderPlus size={16} /> New folder
          </button>
          {/* Files live only inside folders, so uploading is offered once a folder is open. */}
          {current && (
            <button type="button" onClick={() => newPage(currentId)} className="btn-primary">
              <FilePlus size={16} /> New page
            </button>
          )}
          {current && (
            <button type="button" onClick={() => fileInput.current?.click()} disabled={uploading} className="btn-secondary disabled:opacity-60">
              <Upload size={16} /> {uploading ? "Uploading…" : `Upload to ${current.name}`}
            </button>
          )}
          <input
            ref={fileInput}
            type="file"
            multiple
            accept={ACCEPT}
            className="hidden"
            onChange={(e) => {
              const files = e.target.files;
              if (files?.length) uploadFiles(files);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      {/* Breadcrumb + search */}
      <div className="mt-4 flex flex-wrap items-center gap-2.5 border-t border-line pt-3">
        <nav aria-label="Folder path" className="flex min-w-0 flex-1 flex-wrap items-center gap-1 text-[13.5px]">
          <button
            type="button"
            onClick={() => (setFolderId(null), setQuery(""))}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 font-semibold transition hover:bg-[#f2f8f4] ${current ? "text-brand-700" : "text-ink"}`}
          >
            <Home size={15} /> All documents
          </button>
          {crumbs.map((f, i) => (
            <span key={f.id} className="inline-flex items-center gap-1">
              <ChevronRight size={14} className="text-muted" />
              <button
                type="button"
                onClick={() => (setFolderId(f.id), setQuery(""))}
                className={`rounded-lg px-2 py-1 font-semibold wrap-anywhere transition hover:bg-[#f2f8f4] ${i === crumbs.length - 1 ? "text-ink" : "text-brand-700"}`}
              >
                {f.name}
              </button>
            </span>
          ))}
        </nav>
        <label className="relative w-full sm:w-[260px]">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search files, pages and page text…"
            className="h-[40px] w-full rounded-xl border border-line bg-white pl-9 pr-3 text-[13.5px] outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
          />
        </label>
      </div>

      {loading ? (
        <div className="empty-view mt-4">Loading documents…</div>
      ) : empty ? (
        <div className="mt-4 rounded-2xl border-2 border-dashed border-line p-10 text-center">
          <FolderOpen size={34} className="mx-auto text-muted" />
          <p className="mt-2 font-semibold">{q ? "Nothing matches your search." : current ? "This folder is empty." : "No documents yet."}</p>
          {!q && (
            <p className="mt-1 text-[13px] text-muted">
              {current ? "Write a new page, or upload / drop Word, PDF, Excel and other files here." : "Create a folder first, then open it to write pages and upload documents."}
            </p>
          )}
          {!q && !current && (
            <button type="button" onClick={() => setNameModal({})} className="btn-primary mx-auto mt-3">
              <FolderPlus size={16} /> Create first folder
            </button>
          )}
        </div>
      ) : (
        <>
          {folders.length > 0 && (
            <ul className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {folders.map((f) => {
                const canEdit = isAdmin || f.createdBy === currentUser?.id;
                const n = countIn(f.id);
                return (
                  <li key={f.id}>
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => setFolderId(f.id)}
                      onKeyDown={(e) => e.key === "Enter" && setFolderId(f.id)}
                      className="flex h-full cursor-pointer items-start gap-3 rounded-xl border border-line bg-white p-3 transition hover:border-brand-300 hover:bg-[#f6faf7]"
                    >
                      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-50 text-amber-600">
                        <Folder size={20} className="fill-amber-200" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold leading-snug wrap-anywhere">{f.name}</p>
                        <p className="mt-0.5 text-[12px] text-muted">
                          {n} item{n === 1 ? "" : "s"} · by {f.createdByName ?? "—"}
                        </p>
                      </div>
                      {canEdit && <FolderMenu onRename={() => setNameModal({ folder: f })} onDelete={() => deleteFolder(f)} />}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {pages.length > 0 && (
            <ul className="mt-4 divide-y divide-line overflow-hidden rounded-xl border border-line">
              {pages.map((p) => {
                const where = q && p.folderId ? pathOf(p.folderId).map((f) => f.name).join(" / ") : "";
                return (
                  <li key={p.id}>
                    <button type="button" onClick={() => showPage(p.id)} className="flex w-full items-start gap-3 bg-white p-3 text-left transition hover:bg-[#f9fcfa]">
                      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-600">
                        <FileText size={20} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold leading-snug wrap-anywhere">{p.title}</p>
                        {p.snippet && <p className="mt-0.5 line-clamp-2 text-[12.5px] text-ink/70">{p.snippet}</p>}
                        <p className="mt-0.5 text-[12px] text-muted">
                          Page{where ? ` · in ${where}` : ""} · by {p.createdByName ?? "a former member"} · edited {formatWhen(p.updatedAt)}
                          {p.access === "view" ? " · view only" : ""}
                        </p>
                      </div>
                      <span
                        title={isShared(p) ? "Shared with project members" : "Private: only its creator and admins"}
                        className={`mt-1 inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${isShared(p) ? "bg-brand-50 text-brand-800" : "bg-slate-100 text-slate-600"}`}
                      >
                        {isShared(p) ? <Users size={12} /> : null}
                        {isShared(p) ? "Shared" : "Private"}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {documents.length > 0 && (
            <ul className="mt-4 divide-y divide-line overflow-hidden rounded-xl border border-line">
              {documents.map((d) => {
                const { Icon, tone, tag } = fileLook(d.filename);
                const url = `${base}/${d.id}`;
                const canDelete = isAdmin || d.uploadedBy === currentUser?.id;
                const where = q && d.folderId ? pathOf(d.folderId).map((f) => f.name).join(" / ") : "";
                return (
                  <li key={d.id} className="flex items-start gap-3 bg-white p-3 transition hover:bg-[#f9fcfa]">
                    <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${tone}`}>
                      <Icon size={20} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <a href={INLINE.has(d.mime) ? `${url}?inline=1` : url} target={INLINE.has(d.mime) ? "_blank" : undefined} rel="noreferrer" className="font-semibold leading-snug wrap-anywhere hover:text-brand-700 hover:underline">
                        {d.filename}
                      </a>
                      <p className="mt-0.5 text-[12px] text-muted">
                        {tag} · {formatSize(d.size)}
                        {where && (
                          <>
                            {" · "}
                            <button type="button" onClick={() => (setFolderId(d.folderId), setQuery(""))} className="text-brand-700 hover:underline">
                              in {where}
                            </button>
                          </>
                        )}
                      </p>
                      {/* Who uploaded it, right under the file. */}
                      <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[12px] text-ink/75">
                        <Avatar name={d.uploadedByName ?? "?"} id={d.uploadedBy} size={18} />
                        <span>
                          Uploaded by <strong className="font-semibold text-ink">{d.uploadedByName ?? "a former member"}</strong>
                        </span>
                        <span className="text-muted">· {formatWhen(d.createdAt)}</span>
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {INLINE.has(d.mime) && (
                        <a href={`${url}?inline=1`} target="_blank" rel="noreferrer" title="Open" className="grid h-8 w-8 place-items-center rounded-lg text-ink/60 transition hover:bg-[#eef6f0] hover:text-ink">
                          <Eye size={16} />
                        </a>
                      )}
                      <a href={url} title="Download" className="grid h-8 w-8 place-items-center rounded-lg text-ink/60 transition hover:bg-[#eef6f0] hover:text-ink">
                        <Download size={16} />
                      </a>
                      {canDelete && (
                        <button type="button" title="Delete" onClick={() => deleteDoc(d)} className="grid h-8 w-8 place-items-center rounded-lg text-ink/50 transition hover:bg-red-50 hover:text-red-600">
                          <Trash2 size={16} />
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      {dragOver && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center rounded-[inherit] bg-brand-50/85">
          <p className="flex items-center gap-2 px-4 text-center text-[15px] font-bold text-brand-800">
            <Upload size={18} className="shrink-0" /> {current ? `Drop to upload to ${current.name}` : "Open a folder to upload files into it"}
          </p>
        </div>
      )}

      {nameModal && (
        <FolderNameModal
          title={nameModal.folder ? "Rename folder" : current ? `New folder in ${current.name}` : "New folder"}
          initial={nameModal.folder?.name ?? ""}
          onCancel={() => setNameModal(null)}
          onSave={(name) =>
            nameModal.folder
              ? send(`${base}/folders`, "PATCH", { folderId: nameModal.folder.id, name })
              : send(`${base}/folders`, "POST", { name, parentId: currentId })
          }
        />
      )}
    </div>
  );
}
