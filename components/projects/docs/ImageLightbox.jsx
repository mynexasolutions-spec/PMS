"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, ExternalLink, X } from "lucide-react";
import { formatSize, formatWhen } from "./format";

/** A small picture of an uploaded image; falls back to `fallback` if it cannot be loaded. */
export function Thumb({ src, alt = "", className = "", fallback = null }) {
  const [broken, setBroken] = useState(false);
  if (broken) return fallback;
  return <img src={src} alt={alt} loading="lazy" decoding="async" draggable={false} onError={() => setBroken(true)} className={`object-cover ${className}`} />;
}

const btn = "grid h-9 w-9 shrink-0 place-items-center rounded-lg text-white/80 transition hover:bg-white/15 hover:text-white";

/**
 * Shows the images of one folder full size, one at a time: ← / → (or a swipe) for the previous / next one, Esc to close.
 * `urlOf(doc)` is the file's download address.
 */
export default function ImageLightbox({ images, startId, urlOf, onClose }) {
  const [id, setId] = useState(startId);
  const touch = useRef(null);
  const strip = useRef(null);
  // The image may have been deleted or moved meanwhile: show the nearest one that is still there.
  const found = images.findIndex((d) => d.id === id);
  const index = found >= 0 ? found : 0;
  const doc = images[index];
  const many = images.length > 1;

  const go = (step) => images.length && setId(images[(index + step + images.length) % images.length].id);

  useEffect(() => {
    if (!doc) onClose();
  }, [doc, onClose]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  });

  // Load the neighbours ahead, so stepping through is instant; keep the current thumbnail in view.
  useEffect(() => {
    if (!many) return;
    for (const step of [1, -1]) new Image().src = `${urlOf(images[(index + step + images.length) % images.length])}?inline=1`;
    strip.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [index, many, images, urlOf]);

  if (!doc) return null;
  const src = `${urlOf(doc)}?inline=1`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Image preview: ${doc.filename}`}
      className="fixed inset-0 z-[80] flex flex-col bg-black/90 backdrop-blur-sm"
      onTouchStart={(e) => (touch.current = e.touches[0].clientX)}
      onTouchEnd={(e) => {
        const dx = e.changedTouches[0].clientX - (touch.current ?? e.changedTouches[0].clientX);
        if (many && Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
        touch.current = null;
      }}
    >
      <header className="flex items-center gap-3 px-3 py-2.5 text-white sm:px-5">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14.5px] font-semibold">{doc.filename}</p>
          <p className="truncate text-[12px] text-white/60">
            {many && `${index + 1} of ${images.length} · `}
            {formatSize(doc.size)} · {doc.uploadedByName ?? "a former member"} · {formatWhen(doc.createdAt)}
          </p>
        </div>
        <a href={src} target="_blank" rel="noreferrer" title="Open in new tab" aria-label="Open in new tab" className={btn}>
          <ExternalLink size={18} />
        </a>
        <a href={urlOf(doc)} title="Download" aria-label="Download" className={btn}>
          <Download size={18} />
        </a>
        <button type="button" onClick={onClose} title="Close (Esc)" aria-label="Close" className={btn}>
          <X size={20} />
        </button>
      </header>

      {/* A click beside the picture closes the preview. */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-2 sm:px-16" onClick={(e) => e.target === e.currentTarget && onClose()}>
        <img key={doc.id} src={src} alt={doc.filename} className="max-h-full max-w-full select-none rounded-md object-contain shadow-2xl" draggable={false} />
        {many && (
          <>
            <button
              type="button"
              onClick={() => go(-1)}
              title="Previous (←)"
              aria-label="Previous image"
              className="absolute left-2 top-1/2 hidden h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/25 sm:grid"
            >
              <ChevronLeft size={24} />
            </button>
            <button
              type="button"
              onClick={() => go(1)}
              title="Next (→)"
              aria-label="Next image"
              className="absolute right-2 top-1/2 hidden h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/25 sm:grid"
            >
              <ChevronRight size={24} />
            </button>
          </>
        )}
      </div>

      {many && (
        <div ref={strip} className="flex shrink-0 gap-1.5 overflow-x-auto px-3 py-3 sm:justify-center">
          {images.map((d) => (
            <button
              key={d.id}
              type="button"
              aria-label={d.filename}
              aria-current={d.id === doc.id}
              onClick={() => setId(d.id)}
              className={`h-14 w-14 shrink-0 overflow-hidden rounded-md border-2 transition ${d.id === doc.id ? "border-white" : "border-transparent opacity-55 hover:opacity-100"}`}
            >
              <Thumb src={`${urlOf(d)}?inline=1`} className="h-full w-full" fallback={<span className="block h-full w-full bg-white/10" />} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
