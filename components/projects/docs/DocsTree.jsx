"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, CornerLeftUp, EllipsisVertical, FileText, Folder, FolderOpen, Pin, Plus, Search, Trash2, Users, X } from "lucide-react";
import { fileLook } from "./format";

/** Marks a drag that started on a tree row (as opposed to files dragged in from the computer). */
export const DRAG_TYPE = "application/x-pms-doc";
const EXPAND_ON_HOVER_MS = 650;

const SHEET_BELOW_PX = 640; // narrower screens get the menu as a sheet from the bottom
const EDGE = 8; // keep the menu this far from the screen's edges

/**
 * A ⋮ menu for a tree row, drawn over the page (so the scrolling tree can't clip it).
 * It is measured once shown, then placed below the button, else above it, else on the roomier side with its own scroll;
 * it never leaves the screen. On phones it opens as a sheet from the bottom instead.
 * `items`: [{ label, Icon, onClick, danger }] (falsy entries skipped).
 */
export function RowMenu({ label, items }) {
  const [open, setOpen] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [place, setPlace] = useState(null); // { top, left, maxHeight }
  const button = useRef(null);
  const menu = useRef(null);
  const count = items.filter(Boolean).length;
  const close = useCallback(() => {
    setOpen(false);
    setPlace(null);
  }, []);

  /** Places the menu by the ⋮ button: below, else above, else on the roomier side with its own scroll; always on screen. */
  const position = useCallback(() => {
    const btn = button.current;
    if (!btn) return;
    const r = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    // The button scrolled out of sight: nothing left to point at.
    if (r.bottom < 0 || r.top > vh) return close();
    const w = menu.current?.offsetWidth || 210;
    const h = menu.current?.scrollHeight || count * 40 + 12;
    const below = vh - r.bottom - 4 - EDGE;
    const above = r.top - 4 - EDGE;
    let top;
    let maxHeight;
    if (h <= below) top = r.bottom + 4;
    else if (h <= above) top = r.top - 4 - h;
    else if (below >= above) {
      top = r.bottom + 4;
      maxHeight = below;
    } else {
      top = EDGE;
      maxHeight = above;
    }
    const left = Math.min(Math.max(EDGE, r.right - w), vw - w - EDGE);
    setPlace((prev) => (prev && prev.top === top && prev.left === left && prev.maxHeight === maxHeight ? prev : { top, left, maxHeight }));
  }, [close, count]);

  // Once drawn, measure the real menu and place it again.
  useLayoutEffect(() => {
    if (open && !sheet) position();
  }, [open, sheet, position]);

  useEffect(() => {
    if (!open) return;
    // A press anywhere but the menu or its ⋮ button closes it.
    const onDown = (e) => {
      if (menu.current?.contains(e.target) || button.current?.contains(e.target)) return;
      close();
    };
    const onKey = (e) => e.key === "Escape" && close();
    // Scrolling or resizing keeps the menu by its button (scrolling inside the menu itself changes nothing).
    const onMove = (e) => {
      if (e?.target && menu.current?.contains(e.target)) return;
      if (!sheet) position();
    };
    document.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    };
  }, [open, sheet, close, position]);

  const shown = items.filter(Boolean);
  if (!shown.length) return null;
  const firstDanger = shown.findIndex((item) => item.danger);
  const title = label.replace(/ options$/, "");

  const entries = (itemClass) =>
    shown.map(({ label: text, Icon, onClick, danger }, i) => (
      <Fragment key={text}>
        {i === firstDanger && i > 0 && <hr className="my-1 border-line" />}
        <button type="button" role="menuitem" className={`${itemClass} ${danger ? "danger" : ""}`} onClick={() => (close(), onClick())}>
          <Icon size={16} /> {text}
        </button>
      </Fragment>
    ));

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        draggable={false}
        className="dots-btn h-6 w-6 text-ink/45 hover:text-ink"
        onClick={(e) => {
          e.stopPropagation();
          if (open) return close();
          setSheet(window.innerWidth < SHEET_BELOW_PX);
          setOpen(true);
        }}
      >
        <EllipsisVertical size={15} />
      </button>
      {open &&
        createPortal(
          sheet ? (
            <div className="fixed inset-0 z-[1000] bg-black/40" onClick={(e) => (e.stopPropagation(), close())}>
              <div
                ref={menu}
                role="menu"
                aria-label={label}
                onClick={(e) => e.stopPropagation()}
                className="menu-sheet absolute inset-x-0 bottom-0 max-h-[75vh] overflow-y-auto rounded-t-2xl bg-white px-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 shadow-2xl"
              >
                <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-black/15" />
                <p className="truncate px-3 pb-2 text-[13px] font-semibold text-muted">{title}</p>
                {entries(
                  "flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[15px] font-medium text-ink transition active:bg-[#eef6f0] [&.danger]:text-red-600 [&>svg]:shrink-0 [&>svg]:text-ink/55 [&.danger>svg]:text-red-500",
                )}
              </div>
            </div>
          ) : (
            <div
              ref={menu}
              role="menu"
              aria-label={label}
              onClick={(e) => e.stopPropagation()}
              // Not `.menu-popover`: the app shell's FloatingMenus re-places those against their parent, which here is <body>.
              className="row-menu min-w-[196px] max-w-[calc(100vw-16px)] overflow-y-auto overscroll-contain rounded-xl border border-line bg-white p-1.5 shadow-[0_18px_40px_-12px_rgba(16,60,35,0.35)]"
              style={{
                position: "fixed",
                zIndex: 1000,
                top: place?.top ?? EDGE,
                left: place?.left ?? EDGE,
                maxHeight: place?.maxHeight,
              }}
            >
              {entries(
                "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13.5px] font-medium text-ink transition hover:bg-[#eef6f0] [&.danger]:text-red-600 [&.danger]:hover:bg-red-50 [&>svg]:shrink-0 [&>svg]:text-ink/55 [&.danger>svg]:text-red-500",
              )}
            </div>
          ),
          document.body,
        )}
    </>
  );
}

/** Highlights the first case-insensitive match of `q` in `text`. */
function Mark({ text, q }) {
  const i = q ? text.toLowerCase().indexOf(q) : -1;
  if (i < 0) return text;
  return (
    <>
      {text.slice(0, i)}
      <mark className="rounded-sm bg-brand-100 px-px text-brand-900">{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  );
}

/** The name being edited in place: Enter or leaving the field saves, Escape cancels. */
function RenameInput({ initial, onDone }) {
  const done = useRef(false);
  const finish = (value) => {
    if (done.current) return;
    done.current = true;
    onDone(value);
  };
  return (
    <input
      autoFocus
      defaultValue={initial}
      maxLength={200}
      onFocus={(e) => {
        // Select the name without its extension, so typing replaces just the name.
        const dot = e.target.value.lastIndexOf(".");
        e.target.setSelectionRange(0, dot > 0 ? dot : e.target.value.length);
      }}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") finish(e.currentTarget.value);
        if (e.key === "Escape") finish(null);
      }}
      onBlur={(e) => finish(e.currentTarget.value)}
      className="min-w-0 flex-1 rounded-md border border-brand-400 bg-white px-1.5 py-0.5 text-[13.5px] font-normal text-ink outline-none ring-2 ring-brand-200"
    />
  );
}

const rowBase = "group relative flex w-full min-w-0 items-center gap-1.5 rounded-lg py-1.5 pr-1 text-left transition";
const rowActive = "bg-brand-50 font-semibold text-brand-800 before:absolute before:inset-y-1 before:left-0 before:w-[3px] before:rounded-full before:bg-brand-600";
const rowIdle = "text-ink/85 hover:bg-[#f2f8f4]";
const rowDrop = "!bg-brand-100 ring-2 ring-brand-400";

/** Props for a focusable, clickable area that is not a <button> (Firefox can't start a drag on a button). */
function pressable(onPress, onRename) {
  return {
    role: "button",
    tabIndex: 0,
    onClick: onPress,
    onDoubleClick: onRename ?? undefined,
    onKeyDown: (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onPress();
      } else if (e.key === "F2" && onRename) {
        e.preventDefault();
        onRename();
      }
    },
  };
}

/**
 * The project's documents as a tree: pinned items, then folders (expandable), each with its sub-folders, pages and uploaded files.
 * Rows drag onto folders to move; files dragged in from the computer upload into the folder they are dropped on.
 * With a search typed, a flat list of matches takes the tree's place.
 */
export default function DocsTree({
  tree, // { folders: Map(parentId -> folder[]), pages: Map(folderId -> page[]), documents: Map(folderId -> doc[]), count(id) }
  expanded,
  onToggle,
  onExpand,
  selected, // { kind: "folder" | "page" | "root" | "trash", id }
  query,
  setQuery,
  results, // { folders, pages, documents } while searching
  pathName, // (folderId) => "A / B"
  pins, // [{ kind, item }]
  onOpenFolder,
  onOpenPage,
  onOpenFile,
  onOpenTrash,
  onNewFolder, // (parentId)
  onDropFiles, // (files, folder)
  menus, // { folder(f, place), page(p, place), file(d, place) } => items; place is where the row is: "tree", "pin" or "search"
  renaming, // "kind:id@place" being renamed in place
  setRenaming,
  onRename, // (kind, item, name)
  canRename, // (kind, item)
  canDrag, // (kind, item)
  onMove, // ({ kind, id, from }, folderId)
  className = "",
}) {
  const [dropOn, setDropOn] = useState(null); // folder id (or "top") under a drag
  const [drag, setDrag] = useState(null); // { kind, id, from } dragged from the tree
  const hoverTimer = useRef(null);
  const q = query.trim().toLowerCase();
  const searchInput = useRef(null);

  useEffect(() => () => clearTimeout(hoverTimer.current), []);

  /** Whether the row being dragged may go into `folderId` (null = top level, folders only). */
  function canDropInto(folderId) {
    if (!drag) return false;
    if (folderId === drag.from) return false;
    if (drag.kind !== "folder") return folderId != null;
    // Not into itself or one of its own sub-folders.
    for (let id = folderId; id != null; id = tree.parentOf(id)) if (id === drag.id) return false;
    return true;
  }

  function dragProps(kind, item, from) {
    if (!canDrag(kind, item) || renaming) return {};
    return {
      draggable: true,
      onDragStart: (e) => {
        e.dataTransfer.setData(DRAG_TYPE, `${kind}:${item.id}`);
        e.dataTransfer.effectAllowed = "move";
        setDrag({ kind, id: item.id, from: from ?? null });
      },
      onDragEnd: () => {
        setDrag(null);
        setDropOn(null);
        clearTimeout(hoverTimer.current);
      },
    };
  }

  function dropProps(folder) {
    const id = folder?.id ?? null;
    const key = folder ? folder.id : "top";
    return {
      onDragOver: (e) => {
        const types = [...e.dataTransfer.types];
        const inside = types.includes(DRAG_TYPE);
        if (inside ? !canDropInto(id) : !folder || !types.includes("Files")) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = inside ? "move" : "copy";
        if (dropOn !== key) {
          setDropOn(key);
          clearTimeout(hoverTimer.current);
          // Hovering a closed folder opens it, so the drag can go deeper.
          if (folder && !expanded.has(folder.id)) hoverTimer.current = setTimeout(() => onExpand(folder.id), EXPAND_ON_HOVER_MS);
        }
      },
      onDragLeave: (e) => {
        if (e.currentTarget.contains(e.relatedTarget)) return;
        setDropOn((v) => (v === key ? null : v));
        clearTimeout(hoverTimer.current);
      },
      onDrop: (e) => {
        e.preventDefault();
        e.stopPropagation();
        setDropOn(null);
        clearTimeout(hoverTimer.current);
        if ([...e.dataTransfer.types].includes(DRAG_TYPE)) {
          if (drag && canDropInto(id)) onMove(drag, id);
          setDrag(null);
        } else if (folder && e.dataTransfer.files?.length) {
          onDropFiles(e.dataTransfer.files, folder);
        }
      },
    };
  }

  const startRename = (kind, item, place) => (canRename(kind, item) ? () => setRenaming(`${kind}:${item.id}@${place}`) : null);
  const nameOrInput = (kind, item, place, text, label) =>
    renaming === `${kind}:${item.id}@${place}` ? (
      <RenameInput
        initial={text}
        onDone={(value) => {
          setRenaming(null);
          if (value != null && value.trim() && value.trim() !== text) onRename(kind, item, value.trim());
        }}
      />
    ) : (
      label
    );

  function renderFolder(folder, depth) {
    const open = expanded.has(folder.id);
    const active = selected.kind === "folder" && selected.id === folder.id;
    const n = tree.count(folder.id);
    return (
      <li key={`f${folder.id}`} role="treeitem" aria-expanded={open} aria-selected={active}>
        <div
          className={`${rowBase} ${active ? rowActive : rowIdle} ${dropOn === folder.id ? rowDrop : ""} ${drag?.kind === "folder" && drag.id === folder.id ? "opacity-50" : ""}`}
          style={{ paddingLeft: 4 + depth * 16 }}
          {...dragProps("folder", folder, folder.parentId)}
          {...dropProps(folder)}
        >
          <button
            type="button"
            draggable={false}
            aria-label={open ? `Collapse ${folder.name}` : `Expand ${folder.name}`}
            onClick={() => onToggle(folder.id)}
            className={`grid h-6 w-5 shrink-0 place-items-center rounded text-ink/45 hover:text-ink ${n ? "" : "invisible"}`}
          >
            <ChevronRight size={14} className={`transition-transform ${open ? "rotate-90" : ""}`} />
          </button>
          <div {...pressable(() => onOpenFolder(folder.id), startRename("folder", folder, "tree"))} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded py-0.5 outline-none focus-visible:ring-2 focus-visible:ring-brand-300">
            {open && n ? (
              <FolderOpen size={17} className="shrink-0 fill-brand-100 text-brand-700" />
            ) : (
              <Folder size={17} className="shrink-0 fill-brand-100 text-brand-700" />
            )}
            {nameOrInput(
              "folder",
              folder,
              "tree",
              folder.name,
              <>
                <span className="min-w-0 flex-1 truncate text-[13.5px]" title={folder.name}>
                  {folder.name}
                </span>
                {n > 0 && <span className="shrink-0 rounded-full bg-black/5 px-1.5 text-[11px] font-semibold text-ink/55">{n}</span>}
              </>,
            )}
          </div>
          <RowMenu label={`${folder.name} options`} items={menus.folder(folder, "tree")} />
        </div>
        {open && n > 0 && (
          <ul role="group">
            {(tree.folders.get(folder.id) ?? []).map((f) => renderFolder(f, depth + 1))}
            {(tree.pages.get(folder.id) ?? []).map((p) => renderPage(p, depth + 1, "", "tree"))}
            {(tree.documents.get(folder.id) ?? []).map((d) => renderFile(d, depth + 1, "", "tree"))}
          </ul>
        )}
      </li>
    );
  }

  /** A folder as one line (pinned or found by search): opens it, no children. */
  function renderFolderLine(folder, place) {
    const active = selected.kind === "folder" && selected.id === folder.id;
    return (
      <li key={`f${folder.id}`}>
        <div className={`${rowBase} ${active ? rowActive : rowIdle} ${dropOn === folder.id ? rowDrop : ""} pl-2`} {...dropProps(folder)}>
          <div {...pressable(() => (setQuery(""), onOpenFolder(folder.id)), startRename("folder", folder, place))} className="flex min-w-0 flex-1 cursor-pointer items-start gap-2 py-0.5 outline-none">
            <Folder size={16} className="mt-px shrink-0 fill-brand-100 text-brand-700" />
            {nameOrInput(
              "folder",
              folder,
              place,
              folder.name,
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px]">
                  <Mark text={folder.name} q={q} />
                </span>
                {folder.parentId && <span className="block truncate text-[11.5px] font-normal text-muted">in {pathName(folder.parentId)}</span>}
              </span>,
            )}
          </div>
          <RowMenu label={`${folder.name} options`} items={menus.folder(folder, place)} />
        </div>
      </li>
    );
  }

  function renderPage(page, depth, where, place) {
    const active = selected.kind === "page" && selected.id === page.id;
    const shared = page.memberAccess !== "none" || page.shareCount > 0;
    const title = page.title || "Untitled page";
    return (
      <li key={`p${page.id}`} role="treeitem" aria-selected={active}>
        <div
          className={`${rowBase} ${active ? rowActive : rowIdle} ${drag?.kind === "page" && drag.id === page.id ? "opacity-50" : ""}`}
          style={{ paddingLeft: 4 + depth * 16 + 20 }}
          {...dragProps("page", page, page.folderId)}
        >
          <div {...pressable(() => onOpenPage(page.id), startRename("page", page, place))} className="flex min-w-0 flex-1 cursor-pointer items-start gap-2 py-0.5 text-left outline-none">
            <FileText size={16} className="mt-px shrink-0 text-ink/50" />
            {nameOrInput(
              "page",
              page,
              place,
              title,
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px]" title={title}>
                  <Mark text={title} q={q} />
                </span>
                {where && <span className="block truncate text-[11.5px] font-normal text-muted">in {where}</span>}
                {page.snippet && <span className="mt-0.5 line-clamp-2 block text-[11.5px] font-normal text-muted">{page.snippet}</span>}
              </span>,
            )}
          </div>
          {shared && <Users size={13} className="shrink-0 text-ink/40" aria-label="Shared with members" />}
          <RowMenu label={`${title} options`} items={menus.page(page, place)} />
        </div>
      </li>
    );
  }

  function renderFile(doc, depth, where, place) {
    const { Icon, tone } = fileLook(doc.filename);
    return (
      <li key={`d${doc.id}`} role="treeitem">
        <div
          className={`${rowBase} ${rowIdle} ${drag?.kind === "file" && drag.id === doc.id ? "opacity-50" : ""}`}
          style={{ paddingLeft: 4 + depth * 16 + 20 }}
          {...dragProps("file", doc, doc.folderId)}
        >
          <div {...pressable(() => onOpenFile(doc), startRename("file", doc, place))} className="flex min-w-0 flex-1 cursor-pointer items-start gap-2 py-0.5 text-left outline-none">
            <span className={`mt-px grid h-[18px] w-[18px] shrink-0 place-items-center rounded ${tone}`}>
              <Icon size={12} />
            </span>
            {nameOrInput(
              "file",
              doc,
              place,
              doc.filename,
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px]" title={doc.filename}>
                  <Mark text={doc.filename} q={q} />
                </span>
                {where && <span className="block truncate text-[11.5px] text-muted">in {where}</span>}
              </span>,
            )}
          </div>
          <RowMenu label={`${doc.filename} options`} items={menus.file(doc, place)} />
        </div>
      </li>
    );
  }

  function renderSearch() {
    const { folders, pages, documents } = results;
    if (!folders.length && !pages.length && !documents.length) return <li className="px-3 py-4 text-[12.5px] text-muted">Nothing matches “{query.trim()}”.</li>;
    return (
      <>
        {folders.map((f) => renderFolderLine(f, "search"))}
        {pages.map((p) => renderPage(p, 0, p.folderId ? pathName(p.folderId) : "", "search"))}
        {documents.map((d) => renderFile(d, 0, d.folderId ? pathName(d.folderId) : "", "search"))}
      </>
    );
  }

  const top = tree.folders.get(null) ?? [];

  return (
    <aside className={`flex min-h-0 flex-col rounded-2xl border border-line bg-white ${className}`} aria-label="Documents tree">
      <div className="flex items-center gap-2 px-4 pb-2 pt-3.5">
        <FileText size={18} className="shrink-0 text-brand-700" />
        <h3 className="min-w-0 flex-1 truncate text-[16px] font-bold">Documents</h3>
        <button type="button" onClick={() => onNewFolder(null)} title="New folder" aria-label="New folder" className="icon-btn h-8 w-8">
          <Plus size={16} />
        </button>
      </div>
      <label className="relative mx-3 mb-2 block">
        <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
        <input
          ref={searchInput}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && setQuery("")}
          placeholder="Search titles and text…"
          className="h-9 w-full rounded-lg border border-line bg-[#f8faf9] pl-8 pr-8 text-[13px] outline-none focus:border-brand-500 focus:bg-white focus:ring-2 focus:ring-brand-200"
        />
        {query && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => (setQuery(""), searchInput.current?.focus())}
            className="absolute right-1.5 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded text-muted hover:bg-black/5 hover:text-ink"
          >
            <X size={14} />
          </button>
        )}
      </label>

      <div className="doc-side-list custom-scrollbar min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {!q && pins.length > 0 && (
          <div className="mb-2 border-b border-line pb-2">
            <p className="flex items-center gap-1.5 px-2 pb-1 pt-0.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-ink/50">
              <Pin size={11} /> Pinned
            </p>
            <ul className="space-y-px">
              {pins.map(({ kind, item }) =>
                kind === "folder"
                  ? renderFolderLine(item, "pin")
                  : kind === "page"
                    ? renderPage(item, 0, item.folderId ? pathName(item.folderId) : "", "pin")
                    : renderFile(item, 0, item.folderId ? pathName(item.folderId) : "", "pin"),
              )}
            </ul>
          </div>
        )}

        <ul role="tree" aria-label="Folders, pages and files" className="space-y-px">
          {q ? (
            renderSearch()
          ) : top.length === 0 ? (
            <li className="px-3 py-6 text-center text-[12.5px] text-muted">
              No folders yet.
              <button type="button" onClick={() => onNewFolder(null)} className="mt-2 block w-full font-semibold text-brand-700 hover:underline">
                Create the first folder
              </button>
            </li>
          ) : (
            top.map((f) => renderFolder(f, 0))
          )}
        </ul>

        {/* While a sub-folder is dragged: a place to drop it at the top level. */}
        {drag?.kind === "folder" && drag.from != null && (
          <div
            {...dropProps(null)}
            className={`mt-2 flex items-center justify-center gap-1.5 rounded-lg border-2 border-dashed px-3 py-3 text-[12.5px] font-semibold transition ${
              dropOn === "top" ? "border-brand-500 bg-brand-50 text-brand-800" : "border-line text-muted"
            }`}
          >
            <CornerLeftUp size={14} /> Drop here to move to the top level
          </div>
        )}
      </div>

      <div className="space-y-0.5 border-t border-line p-2">
        <button
          type="button"
          onClick={() => onNewFolder(null)}
          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-[13.5px] font-medium text-ink/80 transition hover:bg-[#f2f8f4] hover:text-brand-800"
        >
          <Plus size={16} /> New folder
        </button>
        <button
          type="button"
          onClick={onOpenTrash}
          className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-[13.5px] font-medium transition ${
            selected.kind === "trash" ? "bg-brand-50 font-semibold text-brand-800" : "text-ink/80 hover:bg-[#f2f8f4] hover:text-brand-800"
          }`}
        >
          <Trash2 size={16} /> Trash
        </button>
      </div>
    </aside>
  );
}
