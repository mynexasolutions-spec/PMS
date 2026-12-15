"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ImagePlus, Search, Upload, X } from "lucide-react";
import { Thumb } from "./ImageLightbox";
import { formatWhen } from "./format";

const altOf = (filename) => filename.replace(/\.[^.]+$/, "");

/**
 * Inserting a picture into a page: upload new ones (they go to the "Page images" folder beside the page) or pick one
 * already uploaded to the project. `images` are the project's image files; those in `nearFolderIds` (the page's folder
 * and its "Page images") come first.
 */
export default function ImagePickerModal({ images, nearFolderIds, uploadFolderName, pathName, urlOf, onUpload, onChoose, onClose }) {
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const fileInput = useRef(null);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const shown = images.filter((d) => !q || d.filename.toLowerCase().includes(q)).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const near = shown.filter((d) => nearFolderIds.has(d.folderId));
    const nearIds = new Set(near.map((d) => d.id));
    return [
      { title: "This folder", list: near },
      { title: "Other folders", list: shown.filter((d) => !nearIds.has(d.id)) },
    ].filter((g) => g.list.length);
  }, [images, query, nearFolderIds]);

  async function upload(list) {
    const files = [...list];
    if (!files.length) return;
    setBusy(true);
    const uploaded = await onUpload(files);
    setBusy(false);
    if (uploaded?.length) onChoose(uploaded);
  }

  return (
    <div role="dialog" aria-modal="true" aria-label="Insert image" className="fixed inset-0 z-[75] flex items-center justify-center bg-black/45 p-3 backdrop-blur-xs sm:p-6" onClick={() => !busy && onClose()}>
      <div className="flex max-h-full w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-line bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <header className="flex items-center gap-3 border-b border-line px-5 py-3.5">
          <ImagePlus size={20} className="text-brand-700" />
          <h3 className="flex-1 text-[17px] font-bold">Insert image</h3>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="icon-btn h-9 w-9 disabled:opacity-50">
            <X size={18} />
          </button>
        </header>

        <div className="border-b border-line px-5 py-4">
          <div
            className="rounded-xl border-2 border-dashed border-line p-5 text-center transition"
            onDragOver={(e) => [...e.dataTransfer.types].includes("Files") && e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (!busy) upload(e.dataTransfer.files);
            }}
          >
            <button type="button" onClick={() => fileInput.current?.click()} disabled={busy} className="btn-primary btn-compact mx-auto disabled:opacity-60">
              <Upload size={16} /> {busy ? "Uploading…" : "Upload from computer"}
            </button>
            <p className="mt-2 text-[12.5px] text-muted">
              or drop images here. They are saved to the folder <strong className="text-ink/80">{uploadFolderName}</strong>, which everyone in the project can see.
            </p>
          </div>
          <input
            ref={fileInput}
            type="file"
            multiple
            accept=".png,.jpg,.jpeg,.gif,.webp"
            className="hidden"
            onChange={(e) => {
              upload(e.target.files);
              e.target.value = "";
            }}
          />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <label className="relative mb-3 block">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search images already in the project"
              className="w-full rounded-xl border border-line py-2 pl-9 pr-3 text-[13.5px] outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
            />
          </label>
          {!groups.length && <p className="py-8 text-center text-[13px] text-muted">{images.length ? "No image matches." : "No images in this project yet."}</p>}
          {groups.map((g) => (
            <section key={g.title} className="mb-4">
              <h4 className="mb-2 text-[12px] font-semibold uppercase tracking-[0.12em] text-ink/55">{g.title}</h4>
              <ul className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
                {g.list.map((d) => (
                  <li key={d.id}>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onChoose([{ docId: d.id, alt: altOf(d.filename) }])}
                      title={`${d.filename}\n${pathName(d.folderId)} · ${formatWhen(d.createdAt)}`}
                      className="group block w-full overflow-hidden rounded-lg border border-line text-left transition hover:border-brand-400 hover:shadow-sm"
                    >
                      <span className="block aspect-4/3 overflow-hidden bg-[#f4f7f5]">
                        <Thumb src={`${urlOf(d)}?inline=1`} alt={d.filename} className="h-full w-full transition group-hover:scale-[1.03]" />
                      </span>
                      <span className="block truncate px-2 py-1.5 text-[12px] font-medium">{d.filename}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
