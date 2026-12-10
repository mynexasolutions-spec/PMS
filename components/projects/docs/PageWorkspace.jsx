"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Download,
  Eye,
  FileText,
  History,
  Link2,
  Maximize2,
  Minimize2,
  Plus,
  Search,
  Trash2,
  TriangleAlert,
  Users,
} from "lucide-react";
import Avatar from "@/components/ui/Avatar";
import { request } from "@/lib/api";
import { copyText } from "@/lib/clipboard";
import { formatWhen } from "./format";
import PageEditor from "./PageEditor";
import PageHistoryModal from "./PageHistoryModal";
import PageShareModal from "./PageShareModal";

const SAVE_DELAY_MS = 900;

export const isShared = (page) => page.memberAccess !== "none" || page.shareCount > 0;

/** Searches page titles and text on the server (debounced); null while the query is empty. */
export function usePageSearch(base, query) {
  const [results, setResults] = useState(null);
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults(null);
      return;
    }
    let live = true;
    const timer = setTimeout(async () => {
      const { ok, data } = await request(`${base}/pages?q=${encodeURIComponent(q)}`);
      if (live && ok) setResults(data.results);
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [base, query]);
  return results;
}

function HeaderButton({ label, onClick, children, className = "" }) {
  return (
    <button type="button" title={label} aria-label={label} onClick={onClick} className={`icon-btn h-9 w-9 ${className}`}>
      {children}
    </button>
  );
}

/**
 * One page open for reading or writing: the folder's pages on the left, the page on the right.
 * Edits save themselves a moment after typing stops; a save racing someone else's shows a choice instead of overwriting.
 */
export default function PageWorkspace({
  project, base, pageId, fresh, folderPath, folderPages, onOpenPage, onNewPage, onClose, onDocs, onPageMeta, notify, confirmDialog,
  fullscreen, setFullscreen, query, setQuery,
}) {
  const [page, setPage] = useState(null);
  const [editorKey, setEditorKey] = useState(0);
  const [title, setTitle] = useState("");
  const [status, setStatus] = useState("saved"); // saved | dirty | saving | error | conflict
  const [conflict, setConflict] = useState(null); // the other person's page
  const [modal, setModal] = useState(null); // "share" | "history"
  const results = usePageSearch(base, query);

  const pageUrl = `${base}/pages/${pageId}`;
  const revision = useRef(0);
  const pending = useRef({}); // { title: true, content: true } since the last save
  const latestDoc = useRef(null);
  const latestTitle = useRef("");
  const timer = useRef(null);
  const inflight = useRef(null); // the save on its way, if any
  const titleInput = useRef(null);
  const editor = useRef(null);

  const canEdit = page?.access === "edit" || page?.access === "manage";
  const canManage = page?.access === "manage";

  // The parent mounts one workspace per page (key = page id), so every ref here belongs to this page.
  useEffect(() => {
    let live = true;
    request(pageUrl).then(({ ok, data }) => {
      if (!live) return;
      if (!ok) {
        notify(data?.error ?? "This page could not be opened.");
        onClose();
        return;
      }
      revision.current = data.page.revision;
      latestDoc.current = data.page.content;
      latestTitle.current = data.page.title;
      setTitle(data.page.title);
      setPage(data.page);
      setEditorKey((k) => k + 1);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageUrl]);

  // A new page opens with its title selected, ready to be typed over.
  useEffect(() => {
    if (page && fresh && canEdit) {
      titleInput.current?.focus();
      titleInput.current?.select();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page?.id]);

  const bodyOf = useCallback((change) => {
    const body = { revision: revision.current };
    if (change.title) body.title = latestTitle.current;
    if (change.content) body.content = JSON.stringify(latestDoc.current);
    return body;
  }, []);

  /**
   * Sends what changed since the last save, one save at a time (a call during a save waits for it, then sends the rest).
   * Resolves true when everything is saved. Keeps working after the workspace closes, so the last edits still go out.
   */
  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    if (inflight.current) {
      await inflight.current;
      return flush();
    }
    const change = pending.current;
    if (!change.title && !change.content) return true;
    pending.current = {};
    setStatus("saving");
    inflight.current = request(pageUrl, "PATCH", bodyOf(change));
    const { ok, data } = await inflight.current;
    inflight.current = null;
    if (ok) {
      revision.current = data.page.revision;
      setPage((p) => (p ? { ...p, ...data.page, content: p.content } : p));
      onPageMeta(data.page);
      if (pending.current.title || pending.current.content) return flush();
      setStatus("saved");
      return true;
    }
    // Keep what was not saved, so the next attempt sends it.
    pending.current = { title: change.title || pending.current.title, content: change.content || pending.current.content };
    if (data?.page) {
      setConflict(data.page);
      setStatus("conflict");
    } else {
      setStatus("error");
      notify(data?.error ?? "Could not save the page. Check your connection.");
    }
    return false;
  }, [pageUrl, bodyOf, onPageMeta, notify]);

  const schedule = useCallback(
    (what) => {
      pending.current = { ...pending.current, [what]: true };
      if (conflict) return; // wait for the person to choose
      setStatus("dirty");
      clearTimeout(timer.current);
      timer.current = setTimeout(flush, SAVE_DELAY_MS);
    },
    [flush, conflict],
  );

  // Leaving the page (another page, the folder, another tab of the project) still saves the last edits;
  // closing the browser tab with unsaved edits asks first.
  useEffect(() => {
    const warn = (e) => {
      if (pending.current.title || pending.current.content) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      clearTimeout(timer.current);
      // During a save, flush() itself sends the rest once it is back; otherwise send now.
      if (!inflight.current && (pending.current.title || pending.current.content)) flush();
    };
  }, [flush]);

  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e) => e.key === "Escape" && !document.querySelector('[role="dialog"]') && setFullscreen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fullscreen]);

  async function done() {
    if (await flush()) onClose();
  }

  /** Conflict: take the other person's version (dropping these edits) or save these edits over it. */
  function loadTheirs() {
    pending.current = {};
    revision.current = conflict.revision;
    latestDoc.current = conflict.content;
    latestTitle.current = conflict.title;
    setTitle(conflict.title);
    setPage(conflict);
    setEditorKey((k) => k + 1);
    setConflict(null);
    setStatus("saved");
  }

  function keepMine() {
    revision.current = conflict.revision;
    pending.current = { title: true, content: true };
    setConflict(null);
    flush();
  }

  async function restore(versionId) {
    if (!(await flush())) return false;
    const { ok, data } = await request(`${pageUrl}/versions`, "POST", { versionId, revision: revision.current });
    if (!ok) {
      notify(data?.error ?? "Could not restore this version.");
      return false;
    }
    revision.current = data.page.revision;
    latestDoc.current = data.page.content;
    latestTitle.current = data.page.title;
    setTitle(data.page.title);
    setPage(data.page);
    setEditorKey((k) => k + 1);
    const { content: _content, ...meta } = data.page;
    onPageMeta(meta);
    notify("Version restored.");
    return true;
  }

  async function remove() {
    const ok = await confirmDialog({
      title: `Delete "${page.title}"?`,
      message: "The page and its history will be deleted for everyone. This can't be undone.",
      confirmText: "Delete",
      type: "danger",
    });
    if (!ok) return;
    pending.current = {};
    const res = await request(pageUrl, "DELETE");
    if (!res.ok) return notify(res.data?.error ?? "Could not delete the page.");
    onDocs(res.data);
    notify("Page deleted.");
    onClose();
  }

  async function copyLink() {
    const link = `${window.location.origin}/projects/${project.id}?tab=documents&page=${pageId}`;
    notify((await copyText(link)) ? "Link copied. Only people with access to this page can open it." : link);
  }

  const statusText = {
    saved: canEdit ? "Saved" : "",
    dirty: "Unsaved changes",
    saving: "Saving…",
    error: "Not saved",
    conflict: "Not saved",
  }[status];

  const listed = results ?? folderPages;

  return (
    <div className={`doc-workspace ${fullscreen ? "fixed inset-0 z-[55] flex flex-col overflow-hidden bg-[#f6f8f7] p-2 sm:p-4" : ""}`}>
      <div className={`doc-grid grid gap-4 ${fullscreen ? "min-h-0 flex-1" : ""}`}>
        {/* The folder's pages */}
        <aside className={`hidden flex-col rounded-2xl border border-line bg-white lg:flex ${fullscreen ? "min-h-0" : "max-h-[calc(100vh-220px)] lg:sticky lg:top-4"}`}>
          <div className="flex items-center gap-2 border-b border-line p-3">
            <button type="button" onClick={done} title="Back to folder" className="dots-btn">
              <ArrowLeft size={16} />
            </button>
            <p className="min-w-0 flex-1 truncate text-[14.5px] font-bold">{folderPath.at(-1)?.name ?? "Documents"}</p>
            <button type="button" onClick={onNewPage} title="New page in this folder" className="icon-btn h-8 w-8">
              <Plus size={16} />
            </button>
          </div>
          <label className="relative m-3 mb-2 block">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search titles and text…"
              className="h-9 w-full rounded-lg border border-line bg-[#f8faf9] pl-8 pr-2 text-[13px] outline-none focus:border-brand-500 focus:bg-white"
            />
          </label>
          <ul className="doc-side-list min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-3">
            {listed.length === 0 && <li className="px-2 py-3 text-[12.5px] text-muted">{results ? "No pages match." : "No pages in this folder yet."}</li>}
            {listed.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => p.id !== pageId && onOpenPage(p.id)}
                  className={`flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left transition ${
                    p.id === pageId ? "bg-brand-50 text-brand-800 ring-1 ring-brand-200" : "hover:bg-black/5"
                  }`}
                >
                  <FileText size={15} className="mt-0.5 shrink-0 text-ink/50" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-semibold">{p.id === pageId ? title || "Untitled page" : p.title}</span>
                    {p.snippet && <span className="mt-0.5 line-clamp-2 block text-[11.5px] text-muted">{p.snippet}</span>}
                  </span>
                  {isShared(p) && <Users size={13} className="mt-1 shrink-0 text-ink/45" aria-label="Shared" />}
                </button>
              </li>
            ))}
          </ul>
        </aside>

        {/* The page */}
        <section className={`min-w-0 rounded-2xl border border-line bg-white ${fullscreen ? "min-h-0 overflow-y-auto" : ""}`}>
          <div className="px-4 pt-3 sm:px-8 sm:pt-5">
            <div className="flex flex-wrap items-center gap-2">
              <nav aria-label="Page location" className="flex min-w-0 flex-1 flex-wrap items-center gap-1 text-[12.5px] text-muted">
                <button type="button" onClick={done} className="inline-flex items-center gap-1 font-semibold hover:text-brand-700 lg:hidden">
                  <ArrowLeft size={14} /> Back
                </button>
                <span className="hidden lg:inline">Documents</span>
                {folderPath.map((f) => (
                  <span key={f.id} className="hidden items-center gap-1 lg:inline-flex">
                    <ChevronRight size={12} /> {f.name}
                  </span>
                ))}
              </nav>
              {page && (
                <div className="doc-actions flex flex-wrap items-center gap-1.5">
                  <HeaderButton label="Copy link" onClick={copyLink}>
                    <Link2 size={16} />
                  </HeaderButton>
                  <button type="button" onClick={() => flush().then(() => setModal("history"))} className="btn-secondary btn-compact">
                    <History size={15} /> History
                  </button>
                  {canManage && (
                    <button type="button" onClick={() => setModal("share")} className="btn-secondary btn-compact">
                      <Users size={15} /> Share
                    </button>
                  )}
                  <HeaderButton label="Download as Word (.docx)" onClick={() => flush().then(() => window.location.assign(`${pageUrl}/export`))}>
                    <Download size={16} />
                  </HeaderButton>
                  {canManage && (
                    <HeaderButton label="Delete page" onClick={remove} className="hover:!bg-red-50 hover:text-red-600">
                      <Trash2 size={16} />
                    </HeaderButton>
                  )}
                  <button type="button" onClick={done} className="btn-primary btn-compact">
                    <Check size={15} /> Done
                  </button>
                  <HeaderButton label={fullscreen ? "Exit full screen" : "Full screen"} onClick={() => setFullscreen((v) => !v)} className="hidden sm:grid">
                    {fullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
                  </HeaderButton>
                </div>
              )}
            </div>

            {!page ? (
              <p className="py-16 text-center text-[13.5px] text-muted">Opening page…</p>
            ) : (
              <>
                <input
                  ref={titleInput}
                  value={title}
                  readOnly={!canEdit}
                  maxLength={200}
                  placeholder="Untitled page"
                  aria-label="Page title"
                  onChange={(e) => {
                    setTitle(e.target.value);
                    latestTitle.current = e.target.value;
                    schedule("title");
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      editor.current?.commands.focus("start");
                    }
                  }}
                  className="doc-title mt-4 w-full border-b border-line bg-transparent pb-2 text-[26px] font-bold leading-tight outline-none placeholder:text-ink/30 sm:text-[32px]"
                />
                <div className="doc-meta mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-muted">
                  <Avatar name={page.createdByName ?? "?"} id={page.createdBy} size={20} />
                  <span>
                    Created by <strong className="font-semibold text-ink/80">{page.createdByName ?? "a former member"}</strong>
                  </span>
                  <span>·</span>
                  <span>
                    Last updated: {formatWhen(page.updatedAt)}
                    {page.updatedByName && page.updatedBy !== page.createdBy ? ` by ${page.updatedByName}` : ""}
                  </span>
                  {!canEdit && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-600">
                      <Eye size={12} /> View only
                    </span>
                  )}
                  {statusText && <span className={`ml-auto font-medium ${status === "error" || status === "conflict" ? "text-red-600" : ""}`}>{statusText}</span>}
                </div>

                {conflict && (
                  <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-[13px] text-amber-900">
                    <TriangleAlert size={16} className="shrink-0" />
                    <span className="min-w-0 flex-1">
                      <strong>{conflict.updatedByName ?? "Someone"}</strong> changed this page while you were editing. Your latest edits are not saved yet.
                    </span>
                    <button type="button" onClick={loadTheirs} className="btn-secondary btn-compact">
                      Load their version
                    </button>
                    <button type="button" onClick={keepMine} className="btn-primary btn-compact">
                      Keep mine
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          {page && (
            <div className="px-4 pb-10 sm:px-8">
              <PageEditor
                key={`${page.id}:${editorKey}`}
                content={page.content}
                editable={canEdit}
                onReady={(e) => (editor.current = e)}
                onChange={(json) => {
                  latestDoc.current = json;
                  schedule("content");
                }}
              />
            </div>
          )}
        </section>
      </div>

      {modal === "share" && page && (
        <PageShareModal
          url={`${pageUrl}/share`}
          pageTitle={title || "Untitled page"}
          notify={notify}
          onClose={() => setModal(null)}
          onSaved={(data) => {
            onDocs(data);
            setPage((p) => ({ ...p, memberAccess: data.memberAccess, shareCount: data.shares.length }));
          }}
        />
      )}
      {modal === "history" && page && (
        <PageHistoryModal url={`${pageUrl}/versions`} canRestore={canEdit} onRestore={restore} onClose={() => setModal(null)} notify={notify} />
      )}
    </div>
  );
}
