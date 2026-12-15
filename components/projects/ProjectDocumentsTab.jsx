"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUpDown,
  ChevronRight,
  Download,
  ExternalLink,
  Eye,
  FilePlus,
  FileText,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  LayoutGrid,
  Link2,
  List,
  Lock,
  Maximize2,
  Minimize2,
  Pencil,
  Pin,
  PinOff,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import Avatar from "@/components/ui/Avatar";
import { request, upload } from "@/lib/api";
import { copyText } from "@/lib/clipboard";
import DocsTree from "./docs/DocsTree";
import { fileLook, formatSize, formatWhen, INLINE } from "./docs/format";
import ImageLightbox, { Thumb } from "./docs/ImageLightbox";
import { IMAGE_MIMES, isImage, namePasted, shrinkPhoto } from "./docs/imageFiles";
import MoveModal from "./docs/MoveModal";
import PageWorkspace, { isShared, usePageSearch } from "./docs/PageWorkspace";
import TrashPane from "./docs/TrashPane";

// Kept in step with lib/projectDocsApi.js and the ALLOWED list in lib/uploads.js.
const MAX_BYTES = 25 * 1024 * 1024;
const MAX_FILES = 10;
const ACCEPT = ".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.md,.png,.jpg,.jpeg,.gif,.webp,.zip";
const MIN_GRID_PX = 480;
const GRID_BOTTOM_GAP_PX = 16;
const TRASH_NOTE = "You can restore it from the Trash for 30 days.";
const PAGE_IMAGES = "Page images"; // sub-folder (beside a page) that pictures uploaded from the page editor go to

const SORTS = { name: "Name", edited: "Last edited", created: "Date created" };
const SORT_KEY = "pms-docs-sort";
const VIEW_KEY = "pms-docs-view"; // "list" or "grid", remembered on this device
const byName = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
const newestFirst = (a, b) => String(b ?? "").localeCompare(String(a ?? ""));

/** Orders folders, pages and files (each kept as its own group) the way the person chose. */
function sorters(sort) {
  if (sort === "name") {
    return {
      folders: (a, b) => byName(a.name, b.name),
      pages: (a, b) => byName(a.title || "", b.title || ""),
      documents: (a, b) => byName(a.filename, b.filename),
    };
  }
  return {
    folders: (a, b) => newestFirst(a.createdAt, b.createdAt),
    pages: (a, b) => newestFirst(sort === "edited" ? a.updatedAt : a.createdAt, sort === "edited" ? b.updatedAt : b.createdAt),
    documents: (a, b) => newestFirst(a.createdAt, b.createdAt),
  };
}

/** Asks for a folder name (new folder or rename). */
function FolderNameModal({ title, initial, onCancel, onSave }) {
  const [name, setName] = useState(initial);
  const [saving, setSaving] = useState(false);
  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-[70] flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs" onClick={onCancel}>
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
          placeholder="e.g. KW51, Contracts, Designs"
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

/** Groups rows by one of their keys (null for none), each group sorted with `compare`. */
function groupBy(list, key, compare) {
  const map = new Map();
  for (const row of list) {
    const k = row[key] ?? null;
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(row);
  }
  for (const rows of map.values()) rows.sort(compare);
  return map;
}

/** One row of the list in the right pane: icon, title and details, a date on the right, then actions. */
function ItemRow({ icon, title, details, when, onOpen, actions }) {
  return (
    <li className="group flex items-center gap-3 bg-white px-3 py-2.5 transition hover:bg-[#f6faf7] sm:px-4">
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        {icon}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-semibold group-hover:text-brand-800">{title}</span>
          {details && <span className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 text-[12px] text-muted">{details}</span>}
        </span>
        {when && <span className="hidden shrink-0 text-[12.5px] text-muted sm:block">{when}</span>}
      </button>
      {actions && <div className="flex shrink-0 items-center gap-0.5">{actions}</div>}
    </li>
  );
}

function SmallAction({ label, onClick, href, target, danger, children }) {
  const cls = `grid h-8 w-8 place-items-center rounded-lg transition ${danger ? "text-ink/45 hover:bg-red-50 hover:text-red-600" : "text-ink/55 hover:bg-[#eef6f0] hover:text-ink"}`;
  return href ? (
    <a href={href} target={target} rel="noreferrer" title={label} aria-label={label} className={cls}>
      {children}
    </a>
  ) : (
    <button type="button" title={label} aria-label={label} onClick={onClick} className={cls}>
      {children}
    </button>
  );
}

const SharedBadge = ({ page }) =>
  isShared(page) ? (
    <span className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-1.5 py-px text-[11px] font-semibold text-brand-800">
      <Users size={11} /> Shared
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-1.5 py-px text-[11px] font-semibold text-slate-600">
      <Lock size={10} /> Private
    </span>
  );

/**
 * Project documents: a tree of folders (nested) on the left, holding pages written in the app (private to their
 * author and admins until shared; downloadable as .docx) and uploaded files. The right side shows the chosen folder,
 * page or the trash. Items move by dragging them onto a folder in the tree, or with "Move to…".
 */
export default function ProjectDocumentsTab({ project }) {
  const { currentUser, notify, confirmDialog } = useApp();
  const [data, setData] = useState({ folders: [], documents: [], pages: [], pins: [] });
  const [loading, setLoading] = useState(true);
  const [openPage, setOpenPage] = useState(null); // { id, fresh }
  const [folderId, setFolderId] = useState(null); // the folder shown on the right; null = overview
  const [showTrash, setShowTrash] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [query, setQuery] = useState("");
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [nameModal, setNameModal] = useState(null); // { folder } to rename, { parentId } for a new one
  const [moveModal, setMoveModal] = useState(null); // { kind, id, name, from }
  const [renaming, setRenaming] = useState(null); // "kind:id@place" renamed in place in the tree
  const [sort, setSort] = useState("name");
  const [view, setView] = useState("list");
  const [lightbox, setLightbox] = useState(null); // { folderId, id }: the image shown full size
  const fileInput = useRef(null);
  const uploadTarget = useRef(null);
  const grid = useRef(null);
  const [gridHeight, setGridHeight] = useState(640);

  // On wide screens the tree and the right side are one height: from where they start down to the bottom of the screen
  // (measured with the page scrolled to the top, so it stays put while scrolling), never shorter than MIN_GRID_PX.
  useLayoutEffect(() => {
    if (fullscreen) return;
    const measure = () => {
      if (!grid.current) return;
      const top = grid.current.getBoundingClientRect().top + window.scrollY;
      setGridHeight(Math.max(MIN_GRID_PX, Math.round(window.innerHeight - top - GRID_BOTTOM_GAP_PX)));
    };
    measure();
    const frame = requestAnimationFrame(measure); // again once fonts and the header above have settled
    window.addEventListener("resize", measure);
    // The project header above can change height after loading (members, banners): measure again then.
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [fullscreen, loading]);

  const isAdmin =
    project?.isProjectAdmin ||
    project?.createdBy === currentUser?.id ||
    (project?.members || []).some((m) => m.userId === currentUser?.id && m.role === "admin");
  const base = `/api/projects/${project.id}/documents`;

  /** Takes in a whole document list as the API answers it. */
  const applyDocs = useCallback((next) => {
    if (next?.folders) setData({ folders: next.folders, documents: next.documents ?? [], pages: next.pages ?? [], pins: next.pins ?? [] });
  }, []);

  const load = useCallback(async () => {
    const { ok, data: next } = await request(base);
    setLoading(false);
    if (ok) applyDocs(next);
  }, [base, applyDocs]);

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

  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e) => e.key === "Escape" && !document.querySelector('[role="dialog"]') && setFullscreen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fullscreen]);

  // The chosen order, remembered on this device.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(SORT_KEY);
      if (saved && SORTS[saved]) setSort(saved);
      if (localStorage.getItem(VIEW_KEY) === "grid") setView("grid");
    } catch {
      /* storage blocked */
    }
  }, []);
  function changeView(next) {
    setView(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      /* storage blocked */
    }
  }
  function changeSort(next) {
    setSort(next);
    try {
      localStorage.setItem(SORT_KEY, next);
    } catch {
      /* storage blocked */
    }
  }

  const folderById = useMemo(() => new Map(data.folders.map((f) => [f.id, f])), [data.folders]);
  // A folder deleted by someone else while open falls back to the overview.
  const current = folderId != null ? folderById.get(folderId) ?? null : null;

  const pathOf = useCallback(
    (id) => {
      const path = [];
      for (let f = folderById.get(id); f && path.length < 50; f = folderById.get(f.parentId)) path.unshift(f);
      return path;
    },
    [folderById],
  );
  const pathName = useCallback((id) => pathOf(id).map((f) => f.name).join(" / "), [pathOf]);

  const tree = useMemo(() => {
    const order = sorters(sort);
    const folders = groupBy(data.folders, "parentId", order.folders);
    const pages = groupBy(data.pages, "folderId", order.pages);
    const documents = groupBy(data.documents, "folderId", order.documents);
    const count = (id) => (folders.get(id)?.length ?? 0) + (pages.get(id)?.length ?? 0) + (documents.get(id)?.length ?? 0);
    const parentOf = (id) => folderById.get(id)?.parentId ?? null;
    return { folders, pages, documents, count, parentOf };
  }, [data, sort, folderById]);

  // Which folders are expanded in the tree, remembered per project on this device. Until changed: the top-level ones.
  const storeKey = `pms-docs-expanded-${project.id}`;
  const [savedExpanded, setSavedExpanded] = useState(null);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storeKey) ?? "null");
      if (Array.isArray(saved)) setSavedExpanded(new Set(saved));
    } catch {
      /* nothing saved */
    }
  }, [storeKey]);
  const topLevel = useCallback(() => new Set(data.folders.filter((f) => f.parentId == null).map((f) => f.id)), [data.folders]);
  const expanded = useMemo(() => savedExpanded ?? topLevel(), [savedExpanded, topLevel]);

  const changeExpanded = useCallback(
    (change) =>
      setSavedExpanded((prev) => {
        const next = change(new Set(prev ?? topLevel()));
        if (!next) return prev;
        try {
          localStorage.setItem(storeKey, JSON.stringify([...next]));
        } catch {
          /* storage full or blocked: still works for this visit */
        }
        return next;
      }),
    [storeKey, topLevel],
  );
  const toggle = (id) => changeExpanded((set) => (set.has(id) ? set.delete(id) : set.add(id), set));
  /** Opens the tree down to `id` (the folder itself too). */
  const expandTo = useCallback(
    (id) =>
      changeExpanded((set) => {
        const ids = pathOf(id).map((f) => f.id);
        if (ids.every((x) => set.has(x))) return null;
        ids.forEach((x) => set.add(x));
        return set;
      }),
    [changeExpanded, pathOf],
  );

  // The open page's folder shows open in the tree (a page opened from a link arrives before the list).
  const openPageFolder = openPage ? data.pages.find((p) => p.id === openPage.id)?.folderId : null;
  useEffect(() => {
    if (openPageFolder) expandTo(openPageFolder);
  }, [openPageFolder, expandTo]);

  // Search: folders and files by name here, pages by title and text on the server.
  const q = query.trim().toLowerCase();
  const pageResults = usePageSearch(base, query);
  const results = q
    ? {
        folders: data.folders.filter((f) => f.name.toLowerCase().includes(q)),
        pages: pageResults ?? data.pages.filter((p) => p.title.toLowerCase().includes(q)),
        documents: data.documents.filter((d) => [d.filename, d.uploadedByName].some((t) => t?.toLowerCase().includes(q))),
      }
    : null;

  // Pins that still point at something the person can see.
  const listOf = useCallback((kind) => (kind === "folder" ? data.folders : kind === "page" ? data.pages : data.documents), [data]);
  const pins = useMemo(
    () =>
      data.pins
        .map(({ kind, id }) => {
          const item = listOf(kind).find((x) => x.id === id);
          return item ? { kind, item } : null;
        })
        .filter(Boolean),
    [data.pins, listOf],
  );
  const isPinned = (kind, id) => data.pins.some((p) => p.kind === kind && p.id === id);

  /** Sends a change; every endpoint answers with the whole document list. */
  async function send(url, method, body) {
    const { ok, data: next } = await request(url, method, body);
    if (!ok) {
      notify(next?.error ?? "Something went wrong.");
      return false;
    }
    applyDocs(next);
    return true;
  }

  function showPage(id, fresh = false) {
    setOpenPage(id ? { id, fresh } : null);
    setPageInUrl(id);
    if (id) setShowTrash(false);
  }

  function openFolder(id) {
    if (openPage) showPage(null); // the page saves its last edits as it closes
    setShowTrash(false);
    setFolderId(id);
    if (id) expandTo(id);
  }

  function openTrash() {
    if (openPage) showPage(null);
    setQuery("");
    setShowTrash(true);
  }

  /** Creates an empty page in `folderId` and opens it with the title selected. */
  async function newPage(id) {
    if (!id) return notify("Open a folder first: pages are created inside a folder.");
    const { ok, data: next } = await request(`${base}/pages`, "POST", { folderId: id });
    if (!ok) return notify(next?.error ?? "Could not create the page.");
    applyDocs(next);
    setFolderId(id);
    expandTo(id);
    showPage(next.page.id, true);
  }

  // Title and sharing changes made in the editor show up in the lists without reloading them.
  const updatePageMeta = useCallback((meta) => {
    setData((prev) => ({ ...prev, pages: prev.pages.map((p) => (p.id === meta.id ? { ...p, ...meta } : p)) }));
  }, []);

  async function uploadFiles(list, folder) {
    if (!list?.length || uploading) return;
    if (!folder) return notify("Open a folder first: documents can only be uploaded inside a folder.");
    if (list.length > MAX_FILES) return notify(`Upload at most ${MAX_FILES} files at a time.`);

    setUploading(true);
    // Big photos are shrunk first (also lets a photo over 25 MB through once it is smaller).
    const files = await Promise.all([...list].map(shrinkPhoto));
    const big = files.find((f) => f.size > MAX_BYTES);
    if (big) {
      setUploading(false);
      return notify(`"${big.name}" is larger than 25 MB.`);
    }
    const form = new FormData();
    for (const file of files) form.append("files", file);
    form.append("folderId", String(folder.id));
    const { ok, data: next } = await upload(base, form);
    setUploading(false);
    if (!ok) return notify(next?.error ?? "Upload failed.");
    applyDocs(next);
    expandTo(folder.id);
    notify(`${files.length} file${files.length === 1 ? "" : "s"} uploaded to ${folder.name}.`);
  }

  function pickFiles(folder) {
    uploadTarget.current = folder;
    fileInput.current?.click();
  }

  async function deleteFolder(folder) {
    const inside = tree.count(folder.id);
    const ok = await confirmDialog({
      title: `Move "${folder.name}" to the trash?`,
      message: `${inside ? "Everything inside it (sub-folders, pages and files) goes with it. " : ""}${TRASH_NOTE}`,
      confirmText: "Move to trash",
      type: "danger",
    });
    if (!ok) return;
    const pageInside = openPageFolder && pathOf(openPageFolder).some((f) => f.id === folder.id);
    const currentInside = current && pathOf(current.id).some((f) => f.id === folder.id);
    if (await send(`${base}/folders?folderId=${folder.id}`, "DELETE")) {
      if (pageInside) showPage(null);
      if (currentInside) setFolderId(folder.parentId ?? null);
      notify(`"${folder.name}" moved to the trash.`);
    }
  }

  async function deletePage(page) {
    const ok = await confirmDialog({
      title: `Move "${page.title}" to the trash?`,
      message: `It disappears for everyone it is shared with. ${TRASH_NOTE}`,
      confirmText: "Move to trash",
      type: "danger",
    });
    if (!ok) return;
    if (openPage?.id === page.id) showPage(null);
    if (await send(`${base}/pages/${page.id}`, "DELETE")) notify(`"${page.title}" moved to the trash.`);
  }

  async function deleteDoc(doc) {
    // A picture shown in pages leaves a gap there: say so first.
    let used = 0;
    if (isImage(doc)) {
      const res = await request(`${fileUrl(doc)}/usage`);
      used = res.ok ? res.data.pages : 0;
    }
    const usedNote = used ? `This image is shown in ${used} page${used === 1 ? "" : "s"}; there it will say "image unavailable" until it is restored. ` : "";
    const ok = await confirmDialog({ title: `Move "${doc.filename}" to the trash?`, message: `${usedNote}${TRASH_NOTE}`, confirmText: "Move to trash", type: "danger" });
    if (ok && (await send(`${base}/${doc.id}`, "DELETE"))) notify(`"${doc.filename}" moved to the trash.`);
  }

  async function togglePin(kind, item) {
    const pinned = !isPinned(kind, item.id);
    if (await send(`${base}/pins`, "POST", { kind, id: item.id, pinned })) notify(pinned ? "Pinned to the top of the tree." : "Unpinned.");
  }

  /** Renamed in place in the tree. */
  async function rename(kind, item, name) {
    if (kind === "folder") return send(`${base}/folders`, "PATCH", { folderId: item.id, name });
    if (kind === "file") return send(`${base}/${item.id}`, "PATCH", { filename: name });
    // A page open in the editor is renamed there, so its own saves don't clash with this one.
    if (openPage?.id === item.id) return notify("This page is open: change its title at the top of the page.");
    const { ok, data: next } = await request(`${base}/pages/${item.id}`, "PATCH", { revision: item.revision, title: name });
    if (!ok) return notify(next?.error ?? "Could not rename the page.");
    updatePageMeta(next.page);
  }

  /** Moves a folder, page or file into `targetId` (a folder may go to the top level: null). */
  async function move(item, targetId) {
    const ok = await send(`${base}/move`, "POST", { kind: item.kind, id: item.id, folderId: targetId });
    if (ok) {
      if (targetId) expandTo(targetId);
      notify(`Moved to ${targetId ? folderById.get(targetId)?.name ?? "the folder" : "the top level"}.`);
    }
    return ok;
  }

  async function copyPageLink(id) {
    const link = `${window.location.origin}/projects/${project.id}?tab=documents&page=${id}`;
    notify((await copyText(link)) ? "Link copied. Only people with access to this page can open it." : link);
  }

  const fileUrl = useCallback((doc) => `${base}/${doc.id}`, [base]);
  function openFile(doc) {
    if (isImage(doc)) setLightbox({ folderId: doc.folderId, id: doc.id });
    else if (INLINE.has(doc.mime)) window.open(`${fileUrl(doc)}?inline=1`, "_blank", "noopener");
    else window.location.assign(fileUrl(doc));
  }

  // Pictures for pages: uploaded from the editor into "Page images" beside the page (made on first use).
  const dataRef = useRef(data);
  dataRef.current = data;
  const findPageImages = (folders, pageFolderId) =>
    folders.find((f) => f.parentId === pageFolderId && f.name.toLowerCase() === PAGE_IMAGES.toLowerCase()) ?? null;

  async function pageImagesFolder(pageFolderId) {
    const found = findPageImages(dataRef.current.folders, pageFolderId);
    if (found) return found;
    const res = await request(`${base}/folders`, "POST", { name: PAGE_IMAGES, parentId: pageFolderId });
    if (res.ok) {
      applyDocs(res.data);
      return findPageImages(res.data.folders, pageFolderId);
    }
    // Made meanwhile by another upload or another person: load the list again and look once more.
    const again = await request(base);
    if (again.ok) applyDocs(again.data);
    return again.ok ? findPageImages(again.data.folders, pageFolderId) : null;
  }

  /** Uploads pictures for a page; resolves to [{ docId, alt }] for the editor, or null. */
  async function uploadPageImages(list, pageFolderId) {
    const stop = (message) => {
      notify(message);
      return null;
    };
    const picked = [...list].filter((f) => IMAGE_MIMES.has(f.type) || /\.(png|jpe?g|gif|webp)$/i.test(f.name));
    if (!picked.length) return stop("Choose PNG, JPG, GIF or WebP images.");
    if (picked.length > MAX_FILES) return stop(`Upload at most ${MAX_FILES} images at a time.`);
    const files = await Promise.all(namePasted(picked).map(shrinkPhoto));
    const big = files.find((f) => f.size > MAX_BYTES);
    if (big) return stop(`"${big.name}" is larger than 25 MB.`);
    const folder = await pageImagesFolder(pageFolderId);
    if (!folder) return stop("Could not make the \"Page images\" folder for these images.");
    const form = new FormData();
    for (const file of files) form.append("files", file);
    form.append("folderId", String(folder.id));
    const { ok, data: next } = await upload(base, form);
    if (!ok) return stop(next?.error ?? "Upload failed.");
    applyDocs(next);
    return (next.uploaded ?? []).filter((u) => IMAGE_MIMES.has(u.mime)).map((u) => ({ docId: u.id, alt: u.filename.replace(/\.[^.]+$/, "") }));
  }

  const projectImages = useMemo(() => data.documents.filter(isImage), [data.documents]);
  const imageTools = {
    images: projectImages,
    pathName,
    urlOf: fileUrl,
    uploadFolderName: PAGE_IMAGES,
    pageImagesFolderOf: (pageFolderId) => findPageImages(data.folders, pageFolderId),
    upload: uploadPageImages,
  };

  // The lightbox steps through the images of the folder it was opened in, in the order the folder shows them.
  const lightboxImages = useMemo(() => (lightbox ? (tree.documents.get(lightbox.folderId) ?? []).filter(isImage) : []), [lightbox, tree]);
  const closeLightbox = useCallback(() => setLightbox(null), []);

  // Ctrl+V while a folder is open uploads what was copied (a screenshot, or files copied in the file manager).
  const pasteFolder = !showTrash && !openPage ? current : null;
  const pasteUpload = useRef(null);
  pasteUpload.current = (files) => uploadFiles(namePasted(files), pasteFolder);
  const pasteFolderId = pasteFolder?.id ?? null;
  useEffect(() => {
    if (pasteFolderId == null) return;
    const onPaste = (e) => {
      const files = [...(e.clipboardData?.files ?? [])];
      if (!files.length) return;
      // Not while typing somewhere, or while a dialog (rename, move, preview) is open.
      const el = e.target;
      if (el?.closest?.("input, textarea, select, [contenteditable='true'], [role='dialog']") || document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      pasteUpload.current(files);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [pasteFolderId]);

  const canEditFolder = (f) => isAdmin || f.createdBy === currentUser?.id;
  const canDeleteDoc = (d) => isAdmin || d.uploadedBy === currentUser?.id;
  const canEditPage = (p) => p.access === "edit" || p.access === "manage";
  /** Who may rename, move or drag an item (the server checks again). */
  const mayChange = (kind, item) => (kind === "folder" ? canEditFolder(item) : kind === "page" ? canEditPage(item) : canDeleteDoc(item));

  const pinItem = (kind, item) =>
    isPinned(kind, item.id) ? { label: "Unpin", Icon: PinOff, onClick: () => togglePin(kind, item) } : { label: "Pin to top", Icon: Pin, onClick: () => togglePin(kind, item) };
  const moveItem = (kind, item, name, from) => ({ label: "Move to…", Icon: FolderInput, onClick: () => setMoveModal({ kind, id: item.id, name, from: from ?? null }) });

  // ⋮ menus of the tree rows. `place` says which copy of the row is renamed in place (an item can be both pinned and in the tree).
  const menus = {
    folder: (f, place) => [
      { label: "New page here", Icon: FilePlus, onClick: () => newPage(f.id) },
      { label: "New folder here", Icon: FolderPlus, onClick: () => setNameModal({ parentId: f.id }) },
      { label: "Upload files here", Icon: Upload, onClick: () => pickFiles(f) },
      pinItem("folder", f),
      canEditFolder(f) && { label: "Rename", Icon: Pencil, onClick: () => setRenaming(`folder:${f.id}@${place}`) },
      canEditFolder(f) && moveItem("folder", f, f.name, f.parentId),
      canEditFolder(f) && { label: "Move to trash", Icon: Trash2, danger: true, onClick: () => deleteFolder(f) },
    ],
    page: (p, place) => [
      { label: "Open", Icon: FileText, onClick: () => showPage(p.id) },
      pinItem("page", p),
      canEditPage(p) && openPage?.id !== p.id && { label: "Rename", Icon: Pencil, onClick: () => setRenaming(`page:${p.id}@${place}`) },
      canEditPage(p) && moveItem("page", p, p.title, p.folderId),
      { label: "Copy link", Icon: Link2, onClick: () => copyPageLink(p.id) },
      p.access === "manage" && { label: "Move to trash", Icon: Trash2, danger: true, onClick: () => deletePage(p) },
    ],
    file: (d, place) => [
      isImage(d) && { label: "Preview", Icon: Eye, onClick: () => openFile(d) },
      INLINE.has(d.mime) && { label: "Open in new tab", Icon: ExternalLink, onClick: () => window.open(`${fileUrl(d)}?inline=1`, "_blank", "noopener") },
      { label: "Download", Icon: Download, onClick: () => window.location.assign(fileUrl(d)) },
      pinItem("file", d),
      canDeleteDoc(d) && { label: "Rename", Icon: Pencil, onClick: () => setRenaming(`file:${d.id}@${place}`) },
      canDeleteDoc(d) && moveItem("file", d, d.filename, d.folderId),
      canDeleteDoc(d) && { label: "Move to trash", Icon: Trash2, danger: true, onClick: () => deleteDoc(d) },
    ],
  };

  const selected = showTrash
    ? { kind: "trash" }
    : openPage
      ? { kind: "page", id: openPage.id }
      : current
        ? { kind: "folder", id: current.id }
        : { kind: "root" };
  const fullscreenButton = (
    <button
      type="button"
      title={fullscreen ? "Exit full screen" : "Full screen"}
      aria-label={fullscreen ? "Exit full screen" : "Full screen"}
      onClick={() => setFullscreen((v) => !v)}
      className="icon-btn hidden h-9 w-9 sm:grid"
    >
      {fullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
    </button>
  );
  // Both columns share the grid's height (see --doc-h); what does not fit scrolls inside its own column.
  const paneBox = `min-w-0 min-h-0 rounded-2xl border border-line bg-white lg:overflow-y-auto ${fullscreen ? "overflow-y-auto" : ""}`;

  const sortPicker = (
    <label className="ml-auto inline-flex items-center gap-1.5 text-[12.5px] text-muted">
      <ArrowUpDown size={13} />
      <span className="sr-only sm:not-sr-only">Sort by</span>
      <select
        value={sort}
        onChange={(e) => changeSort(e.target.value)}
        className="h-8 rounded-lg border border-line bg-white px-2 text-[12.5px] font-medium text-ink outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
      >
        {Object.entries(SORTS).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );

  /** Lists sub-folders, pages and files (the open folder's, or the overview's). */
  function renderItems(subFolders, pages, docs) {
    return (
      <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
        {subFolders.map((f) => {
          const n = tree.count(f.id);
          return (
            <ItemRow
              key={`f${f.id}`}
              onOpen={() => openFolder(f.id)}
              icon={
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700">
                  <Folder size={18} className="fill-brand-100" />
                </span>
              }
              title={f.name}
              details={`${n} item${n === 1 ? "" : "s"} · by ${f.createdByName ?? "—"}`}
              when={formatWhen(f.createdAt)}
              actions={<ChevronRight size={16} className="mx-2 text-ink/35" />}
            />
          );
        })}
        {pages.map((p) => (
          <ItemRow
            key={`p${p.id}`}
            onOpen={() => showPage(p.id)}
            icon={
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#f2f5f3] text-ink/60">
                <FileText size={18} />
              </span>
            }
            title={p.title || "Untitled page"}
            details={
              <>
                <SharedBadge page={p} />
                {isPinned("page", p.id) && <Pin size={11} className="text-brand-700" aria-label="Pinned" />}
                <span>by {p.createdByName ?? "a former member"}</span>
                {p.access === "view" && <span>· view only</span>}
              </>
            }
            when={formatWhen(p.updatedAt)}
            actions={
              <SmallAction label="Copy link" onClick={() => copyPageLink(p.id)}>
                <Link2 size={15} />
              </SmallAction>
            }
          />
        ))}
        {docs.map((d) => {
          const { Icon, tone, tag } = fileLook(d.filename);
          const icon = (
            <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${tone}`}>
              <Icon size={18} />
            </span>
          );
          return (
            <ItemRow
              key={`d${d.id}`}
              onOpen={() => openFile(d)}
              icon={isImage(d) ? <Thumb src={`${fileUrl(d)}?inline=1`} className="h-9 w-9 shrink-0 rounded-lg border border-line bg-[#f2f5f3]" fallback={icon} /> : icon}
              title={d.filename}
              details={
                <>
                  <span>
                    {tag} · {formatSize(d.size)} ·
                  </span>
                  <Avatar name={d.uploadedByName ?? "?"} id={d.uploadedBy} size={16} />
                  <span>{d.uploadedByName ?? "a former member"}</span>
                </>
              }
              when={formatWhen(d.createdAt)}
              actions={
                <>
                  {isImage(d) ? (
                    <SmallAction label="Preview" onClick={() => openFile(d)}>
                      <Eye size={15} />
                    </SmallAction>
                  ) : (
                    INLINE.has(d.mime) && (
                      <SmallAction label="Open" href={`${fileUrl(d)}?inline=1`} target="_blank">
                        <Eye size={15} />
                      </SmallAction>
                    )
                  )}
                  <SmallAction label="Download" href={fileUrl(d)}>
                    <Download size={15} />
                  </SmallAction>
                  {canDeleteDoc(d) && (
                    <SmallAction label="Move to trash" danger onClick={() => deleteDoc(d)}>
                      <Trash2 size={15} />
                    </SmallAction>
                  )}
                </>
              }
            />
          );
        })}
      </ul>
    );
  }

  /** The same items as tiles: images show as pictures, everything else as a big icon. */
  function renderGrid(subFolders, pages, docs) {
    const tile = (key, onOpen, preview, title, sub, actions) => (
      <li key={key} className="group relative overflow-hidden rounded-xl border border-line bg-white transition hover:border-brand-300 hover:shadow-sm">
        <button type="button" onClick={onOpen} className="block w-full text-left">
          <span className="grid aspect-4/3 place-items-center overflow-hidden bg-[#f4f7f5]">{preview}</span>
          <span className="block px-2.5 py-2">
            <span className="block truncate text-[13px] font-semibold group-hover:text-brand-800">{title}</span>
            <span className="mt-0.5 block truncate text-[11.5px] text-muted">{sub}</span>
          </span>
        </button>
        {actions && (
          <div className="absolute right-1.5 top-1.5 flex gap-0.5 rounded-lg bg-white/95 shadow-sm transition sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100">
            {actions}
          </div>
        )}
      </li>
    );
    return (
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
        {subFolders.map((f) => {
          const n = tree.count(f.id);
          return tile(`f${f.id}`, () => openFolder(f.id), <Folder size={44} className="fill-brand-100 text-brand-600" />, f.name, `${n} item${n === 1 ? "" : "s"}`);
        })}
        {pages.map((p) =>
          tile(`p${p.id}`, () => showPage(p.id), <FileText size={40} className="text-ink/40" />, p.title || "Untitled page", `Page · ${formatWhen(p.updatedAt)}`),
        )}
        {docs.map((d) => {
          const { Icon, tone, tag } = fileLook(d.filename);
          const icon = (
            <span className={`grid h-16 w-16 place-items-center rounded-2xl ${tone}`}>
              <Icon size={32} />
            </span>
          );
          return tile(
            `d${d.id}`,
            () => openFile(d),
            isImage(d) ? <Thumb src={`${fileUrl(d)}?inline=1`} alt={d.filename} className="h-full w-full" fallback={icon} /> : icon,
            d.filename,
            `${tag} · ${formatSize(d.size)}`,
            <>
              <SmallAction label="Download" href={fileUrl(d)}>
                <Download size={15} />
              </SmallAction>
              {canDeleteDoc(d) && (
                <SmallAction label="Move to trash" danger onClick={() => deleteDoc(d)}>
                  <Trash2 size={15} />
                </SmallAction>
              )}
            </>,
          );
        })}
      </ul>
    );
  }

  const viewToggle = (
    <div role="group" aria-label="View" className="inline-flex rounded-lg border border-line bg-white p-0.5">
      {[
        ["list", "List view", List],
        ["grid", "Grid view", LayoutGrid],
      ].map(([value, label, Icon]) => (
        <button
          key={value}
          type="button"
          title={label}
          aria-label={label}
          aria-pressed={view === value}
          onClick={() => changeView(value)}
          className={`grid h-7 w-7 place-items-center rounded-md transition ${view === value ? "bg-brand-100 text-brand-800" : "text-ink/55 hover:bg-black/5"}`}
        >
          <Icon size={15} />
        </button>
      ))}
    </div>
  );

  function renderFolderPane() {
    const crumbs = pathOf(current.id);
    const subFolders = tree.folders.get(current.id) ?? [];
    const pages = tree.pages.get(current.id) ?? [];
    const docs = tree.documents.get(current.id) ?? [];
    const empty = !subFolders.length && !pages.length && !docs.length;
    const pinned = isPinned("folder", current.id);
    return (
      <section
        className={`${paneBox} relative p-4 sm:p-6 ${dragOver ? "ring-2 ring-brand-400 ring-offset-2" : ""}`}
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
          uploadFiles(e.dataTransfer.files, current);
        }}
      >
        <button type="button" onClick={() => setFolderId(current.parentId ?? null)} className="mb-3 inline-flex items-center gap-1 text-[13px] font-semibold text-muted hover:text-brand-700 lg:hidden">
          <ArrowLeft size={14} /> {current.parentId ? folderById.get(current.parentId)?.name ?? "Back" : "All documents"}
        </button>

        {crumbs.length > 1 && (
          <nav aria-label="Folder path" className="mb-2 hidden flex-wrap items-center gap-1 text-[12.5px] text-muted lg:flex">
            {crumbs.slice(0, -1).map((f) => (
              <span key={f.id} className="inline-flex items-center gap-1">
                <button type="button" onClick={() => openFolder(f.id)} className="font-medium hover:text-brand-700 hover:underline">
                  {f.name}
                </button>
                <ChevronRight size={12} />
              </span>
            ))}
          </nav>
        )}

        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="flex items-center gap-2.5 text-[24px] font-bold leading-tight sm:text-[26px]">
              <FolderOpen size={26} className="shrink-0 fill-brand-100 text-brand-700" />
              <span className="min-w-0 wrap-anywhere">{current.name}</span>
            </h2>
            <p className="mt-1.5 text-[13px] text-muted">
              Created by <strong className="font-semibold text-ink/80">{current.createdByName ?? "a former member"}</strong> · {formatWhen(current.createdAt)}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              title={pinned ? "Unpin" : "Pin to top of the tree"}
              aria-label={pinned ? "Unpin" : "Pin to top of the tree"}
              aria-pressed={pinned}
              onClick={() => togglePin("folder", current)}
              className={`icon-btn h-9 w-9 ${pinned ? "!border-brand-300 !bg-brand-50 text-brand-700" : ""}`}
            >
              <Pin size={16} className={pinned ? "fill-brand-200" : ""} />
            </button>
            {canEditFolder(current) && (
              <>
                <button type="button" onClick={() => setNameModal({ folder: current })} className="btn-secondary btn-compact">
                  <Pencil size={15} /> Rename
                </button>
                <button
                  type="button"
                  title="Move to…"
                  aria-label="Move to…"
                  onClick={() => setMoveModal({ kind: "folder", id: current.id, name: current.name, from: current.parentId ?? null })}
                  className="icon-btn h-9 w-9"
                >
                  <FolderInput size={16} />
                </button>
                <button type="button" title="Move to trash" aria-label="Move to trash" onClick={() => deleteFolder(current)} className="icon-btn h-9 w-9 hover:!bg-red-50 hover:text-red-600">
                  <Trash2 size={16} />
                </button>
              </>
            )}
            {fullscreenButton}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => newPage(current.id)} className="btn-primary btn-compact">
            <FilePlus size={16} /> New page here
          </button>
          <button type="button" onClick={() => setNameModal({ parentId: current.id })} className="btn-secondary btn-compact">
            <FolderPlus size={16} /> New folder here
          </button>
          <button type="button" onClick={() => pickFiles(current)} disabled={uploading} className="btn-secondary btn-compact disabled:opacity-60">
            <Upload size={16} /> {uploading ? "Uploading…" : "Upload files"}
          </button>
          {!empty && sortPicker}
          {!empty && viewToggle}
        </div>

        <div className="mt-4">
          {empty ? (
            <div className="rounded-2xl border-2 border-dashed border-line p-10 text-center">
              <FolderOpen size={34} className="mx-auto text-brand-300" />
              <p className="mt-2 font-semibold">This folder is empty.</p>
              <p className="mt-1 text-[13px] text-muted">Write a new page, or upload / drop Word, PDF, Excel, images and other files here. You can also paste a screenshot (Ctrl+V).</p>
            </div>
          ) : view === "grid" ? (
            renderGrid(subFolders, pages, docs)
          ) : (
            renderItems(subFolders, pages, docs)
          )}
        </div>

        {dragOver && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center rounded-[inherit] bg-brand-50/85">
            <p className="flex items-center gap-2 px-4 text-center text-[15px] font-bold text-brand-800">
              <Upload size={18} className="shrink-0" /> Drop to upload to {current.name}
            </p>
          </div>
        )}
      </section>
    );
  }

  function renderOverview() {
    const top = tree.folders.get(null) ?? [];
    const recent = [...data.pages].sort((a, b) => newestFirst(a.updatedAt, b.updatedAt)).slice(0, 6);
    return (
      <section className={`${paneBox} hidden p-4 sm:p-6 lg:block`}>
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="eyebrow">Project documents</p>
            <h2 className="mt-1 text-[24px] font-bold leading-tight wrap-anywhere">{project.name}</h2>
            <p className="mt-1 text-[13px] text-muted">
              {data.folders.length} folder{data.folders.length === 1 ? "" : "s"} · {data.pages.length} page{data.pages.length === 1 ? "" : "s"} · {data.documents.length} file
              {data.documents.length === 1 ? "" : "s"}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={() => setNameModal({ parentId: null })} className="btn-primary btn-compact">
              <FolderPlus size={16} /> New folder
            </button>
            {fullscreenButton}
          </div>
        </div>

        {loading ? (
          <div className="empty-view mt-5">Loading documents…</div>
        ) : top.length === 0 ? (
          <div className="mt-5 rounded-2xl border-2 border-dashed border-line p-10 text-center">
            <FolderOpen size={34} className="mx-auto text-brand-300" />
            <p className="mt-2 font-semibold">No documents yet.</p>
            <p className="mt-1 text-[13px] text-muted">Create a folder (for example one per week, like KW51), then write pages and upload files into it.</p>
            <button type="button" onClick={() => setNameModal({ parentId: null })} className="btn-primary mx-auto mt-3">
              <FolderPlus size={16} /> Create first folder
            </button>
          </div>
        ) : (
          <>
            {recent.length > 0 && (
              <>
                <h3 className="mb-2 mt-6 text-[13px] font-semibold uppercase tracking-[0.12em] text-ink/60">Recently edited</h3>
                {renderItems([], recent, [])}
              </>
            )}
            <div className="mb-2 mt-6 flex items-center gap-2">
              <h3 className="text-[13px] font-semibold uppercase tracking-[0.12em] text-ink/60">Folders</h3>
              {sortPicker}
            </div>
            {renderItems(top, [], [])}
          </>
        )}
      </section>
    );
  }

  const openPageRow = openPage ? data.pages.find((p) => p.id === openPage.id) : null;
  const pageFolderId = openPageRow?.folderId ?? current?.id ?? null;

  return (
    <div className={`doc-workspace ${fullscreen ? "fixed inset-0 z-[55] flex flex-col overflow-hidden bg-[#f6f8f7] p-2 sm:p-4" : ""}`}>
      <div
        ref={grid}
        style={{ "--doc-h": `${gridHeight}px` }}
        className={`doc-grid grid gap-4 lg:grid-rows-[minmax(0,1fr)] ${fullscreen ? "min-h-0 flex-1" : "lg:h-[var(--doc-h)]"}`}
      >
        <DocsTree
          // On phones the tree is its own screen: it gives way to the folder, page or trash chosen in it.
          className={`${selected.kind === "root" ? "" : "hidden lg:flex"} ${fullscreen ? "" : "max-h-[75vh] lg:max-h-none"}`}
          tree={tree}
          expanded={expanded}
          onToggle={toggle}
          onExpand={expandTo}
          selected={selected}
          query={query}
          setQuery={setQuery}
          results={results}
          pathName={pathName}
          pins={pins}
          onOpenFolder={openFolder}
          onOpenPage={(id) => showPage(id)}
          onOpenFile={openFile}
          onOpenTrash={openTrash}
          onNewFolder={(parentId) => setNameModal({ parentId })}
          onDropFiles={uploadFiles}
          menus={menus}
          renaming={renaming}
          setRenaming={setRenaming}
          onRename={rename}
          canRename={(kind, item) => mayChange(kind, item) && !(kind === "page" && openPage?.id === item.id)}
          canDrag={mayChange}
          onMove={move}
        />

        {showTrash ? (
          <TrashPane
            base={base}
            className={paneBox}
            headerExtra={fullscreenButton}
            onBack={() => setShowTrash(false)}
            onDocs={applyDocs}
            notify={notify}
            confirmDialog={confirmDialog}
          />
        ) : openPage ? (
          <PageWorkspace
            key={openPage.id}
            fullscreen={fullscreen}
            setFullscreen={setFullscreen}
            project={project}
            base={base}
            pageId={openPage.id}
            fresh={openPage.fresh}
            folderPath={pageFolderId ? pathOf(pageFolderId) : []}
            onOpenFolder={openFolder}
            onClose={() => {
              if (openPageRow?.folderId) setFolderId(openPageRow.folderId);
              showPage(null);
            }}
            onDocs={applyDocs}
            onPageMeta={updatePageMeta}
            imageTools={imageTools}
            notify={notify}
            confirmDialog={confirmDialog}
          />
        ) : current ? (
          renderFolderPane()
        ) : (
          renderOverview()
        )}
      </div>

      <input
        ref={fileInput}
        type="file"
        multiple
        accept={ACCEPT}
        className="hidden"
        onChange={(e) => {
          const files = e.target.files;
          if (files?.length) uploadFiles(files, uploadTarget.current ?? current);
          e.target.value = "";
        }}
      />

      {nameModal && (
        <FolderNameModal
          title={
            nameModal.folder
              ? "Rename folder"
              : nameModal.parentId != null
                ? `New folder in ${folderById.get(nameModal.parentId)?.name ?? "folder"}`
                : "New folder"
          }
          initial={nameModal.folder?.name ?? ""}
          onCancel={() => setNameModal(null)}
          onSave={async (name) => {
            if (nameModal.folder) return send(`${base}/folders`, "PATCH", { folderId: nameModal.folder.id, name });
            const ok = await send(`${base}/folders`, "POST", { name, parentId: nameModal.parentId ?? null });
            if (ok && nameModal.parentId != null) expandTo(nameModal.parentId);
            return ok;
          }}
        />
      )}

      {lightbox && <ImageLightbox images={lightboxImages} startId={lightbox.id} urlOf={fileUrl} onClose={closeLightbox} />}

      {moveModal && <MoveModal item={moveModal} foldersByParent={tree.folders} onCancel={() => setMoveModal(null)} onMove={(to) => move(moveModal, to)} />}
    </div>
  );
}
