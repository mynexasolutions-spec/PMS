"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, FileText, Folder, RotateCcw, Trash2 } from "lucide-react";
import { request } from "@/lib/api";
import { fileLook, formatWhen } from "./format";

/** Days left before an item deleted at `deletedAt` (UTC "YYYY-MM-DD HH:MM:SS") is removed for good. */
function daysLeft(deletedAt, days) {
  const at = new Date(deletedAt.includes("T") ? deletedAt : `${deletedAt.replace(" ", "T")}Z`).getTime();
  return Math.max(0, Math.ceil((at + days * 86400000 - Date.now()) / 86400000));
}

/**
 * The project's trash: deleted folders (with what was inside them), pages and files, each restorable
 * or removable for good until it is removed by itself after `days` days.
 */
export default function TrashPane({ base, className, headerExtra, onBack, onDocs, notify, confirmDialog }) {
  const [trash, setTrash] = useState(null);
  const [busy, setBusy] = useState(null); // "kind:id" while acting on it

  useEffect(() => {
    let live = true;
    request(`${base}/trash`).then(({ ok, data }) => {
      if (!live) return;
      if (ok) setTrash(data.trash);
      else notify(data?.error ?? "Could not open the trash.");
    });
    return () => {
      live = false;
    };
  }, [base, notify]);

  async function act(action, kind, item, name) {
    if (action === "delete") {
      const ok = await confirmDialog({
        title: `Delete "${name}" for good?`,
        message: kind === "folder" ? "The folder and everything inside it will be gone for everyone. This can't be undone." : "It will be gone for everyone. This can't be undone.",
        confirmText: "Delete for good",
        type: "danger",
      });
      if (!ok) return;
    }
    setBusy(`${kind}:${item.id}`);
    const { ok, data } = await request(`${base}/trash`, "POST", { action, kind, id: item.id });
    setBusy(null);
    if (!ok) return notify(data?.error ?? "Something went wrong.");
    setTrash(data.trash);
    onDocs(data);
    notify(action === "restore" ? `"${name}" restored.` : `"${name}" deleted for good.`);
  }

  async function empty() {
    const ok = await confirmDialog({
      title: "Empty the trash?",
      message: "Everything in the trash will be deleted for good, for everyone. This can't be undone.",
      confirmText: "Empty trash",
      type: "danger",
    });
    if (!ok) return;
    const { ok: done, data } = await request(`${base}/trash`, "DELETE");
    if (!done) return notify(data?.error ?? "Could not empty the trash.");
    setTrash(data.trash);
    onDocs(data);
    notify("Trash emptied.");
  }

  const rows = trash
    ? [
        ...trash.folders.map((f) => ({ kind: "folder", item: f, name: f.name, extra: `${f.items} item${f.items === 1 ? "" : "s"} inside` })),
        ...trash.pages.map((p) => ({ kind: "page", item: p, name: p.title || "Untitled page", extra: "Page" })),
        ...trash.documents.map((d) => ({ kind: "file", item: d, name: d.filename, extra: fileLook(d.filename).tag })),
      ].sort((a, b) => String(b.item.deletedAt).localeCompare(String(a.item.deletedAt)))
    : [];

  return (
    <section className={`${className} p-4 sm:p-6`}>
      <button type="button" onClick={onBack} className="mb-3 inline-flex items-center gap-1 text-[13px] font-semibold text-muted hover:text-brand-700 lg:hidden">
        <ArrowLeft size={14} /> All documents
      </button>
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-2.5 text-[24px] font-bold leading-tight sm:text-[26px]">
            <Trash2 size={24} className="shrink-0 text-brand-700" /> Trash
          </h2>
          <p className="mt-1.5 text-[13px] text-muted">
            Deleted folders, pages and files stay here for {trash?.days ?? 30} days, then they are removed for good.
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {trash?.canEmpty && rows.length > 0 && (
            <button type="button" onClick={empty} className="btn-secondary btn-compact text-red-600 hover:!bg-red-50">
              <Trash2 size={15} /> Empty trash
            </button>
          )}
          {headerExtra}
        </div>
      </div>

      <div className="mt-5">
        {!trash ? (
          <div className="empty-view">Opening the trash…</div>
        ) : rows.length === 0 ? (
          <div className="rounded-2xl border-2 border-dashed border-line p-10 text-center">
            <Trash2 size={32} className="mx-auto text-brand-300" />
            <p className="mt-2 font-semibold">The trash is empty.</p>
          </div>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
            {rows.map(({ kind, item, name, extra }) => {
              const look = kind === "file" ? fileLook(item.filename) : null;
              const left = daysLeft(item.deletedAt, trash.days);
              const key = `${kind}:${item.id}`;
              return (
                <li key={key} className="flex flex-wrap items-center gap-3 bg-white px-3 py-2.5 sm:px-4">
                  <span
                    className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${
                      kind === "folder" ? "bg-brand-50 text-brand-700" : kind === "page" ? "bg-[#f2f5f3] text-ink/60" : look.tone
                    }`}
                  >
                    {kind === "folder" ? <Folder size={18} className="fill-brand-100" /> : kind === "page" ? <FileText size={18} /> : <look.Icon size={18} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-semibold text-ink/80">{name}</span>
                    <span className="mt-0.5 block text-[12px] text-muted">
                      {extra}
                      {item.folderName ? ` · was in ${item.folderName}` : ""} · deleted {formatWhen(item.deletedAt)}
                      {item.deletedByName ? ` by ${item.deletedByName}` : ""} ·{" "}
                      <span className={left <= 3 ? "font-semibold text-red-600" : ""}>
                        {left} day{left === 1 ? "" : "s"} left
                      </span>
                    </span>
                  </span>
                  {item.canManage && (
                    <span className="flex shrink-0 items-center gap-1.5">
                      <button type="button" disabled={busy === key} onClick={() => act("restore", kind, item, name)} className="btn-secondary btn-compact disabled:opacity-60">
                        <RotateCcw size={15} /> Restore
                      </button>
                      <button
                        type="button"
                        title="Delete for good"
                        aria-label="Delete for good"
                        disabled={busy === key}
                        onClick={() => act("delete", kind, item, name)}
                        className="icon-btn h-9 w-9 text-ink/55 hover:!bg-red-50 hover:text-red-600 disabled:opacity-60"
                      >
                        <Trash2 size={16} />
                      </button>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
