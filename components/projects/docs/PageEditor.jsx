"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { TableKit } from "@tiptap/extension-table";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Placeholder } from "@tiptap/extensions";
import { DocImage } from "./imageNode";
import {
  Bold,
  Code,
  Columns3,
  Heading1,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Pilcrow,
  Quote,
  Redo2,
  Rows3,
  SquareCode,
  Strikethrough,
  Table,
  Trash2,
  Underline,
  Undo2,
} from "lucide-react";

// Kept in step with the node and mark list the server accepts (lib/docPages.js).
const baseExtensions = [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    link: { openOnClick: false, autolink: true, defaultProtocol: "https" },
  }),
  // Columns resize by dragging their right border; widths are saved on the cells (colwidth).
  TableKit.configure({ table: { resizable: true, handleWidth: 6, cellMinWidth: 80 } }),
  TaskList,
  TaskItem.configure({ nested: true }),
  Placeholder.configure({ placeholder: "Type / for commands" }),
];

/** Image files among pasted or dropped files. */
const imageFilesOf = (list) => [...(list ?? [])].filter((f) => /^image\/(png|jpeg|gif|webp)$/.test(f.type));

// The "/" menu: each entry replaces the typed "/query" with a block.
const COMMANDS = [
  { id: "text", label: "Text", hint: "Plain paragraph", Icon: Pilcrow, run: (c) => c.setParagraph() },
  { id: "h1", label: "Heading 1", hint: "Big section heading", Icon: Heading1, run: (c) => c.setHeading({ level: 1 }) },
  { id: "h2", label: "Heading 2", hint: "Medium heading", Icon: Heading2, run: (c) => c.setHeading({ level: 2 }) },
  { id: "h3", label: "Heading 3", hint: "Small heading", Icon: Heading3, run: (c) => c.setHeading({ level: 3 }) },
  { id: "bullet", label: "Bulleted list", hint: "Simple list", Icon: List, run: (c) => c.toggleBulletList() },
  { id: "number", label: "Numbered list", hint: "List with numbers", Icon: ListOrdered, run: (c) => c.toggleOrderedList() },
  { id: "todo", label: "Checklist", hint: "Tasks with checkboxes", Icon: ListChecks, run: (c) => c.toggleTaskList() },
  { id: "quote", label: "Quote", hint: "Highlighted quote", Icon: Quote, run: (c) => c.toggleBlockquote() },
  { id: "code", label: "Code block", hint: "Monospaced code", Icon: SquareCode, run: (c) => c.toggleCodeBlock() },
  { id: "divider", label: "Divider", hint: "Horizontal line", Icon: Minus, run: (c) => c.setHorizontalRule() },
  { id: "table", label: "Table", hint: "3 × 3 table", Icon: Table, run: (c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }) },
  // Opens the image picker (only where the editor can insert images).
  { id: "image", label: "Image", hint: "Upload or pick a picture", Icon: ImagePlus, run: (c) => c, image: true },
];

/** The "/query" just before the cursor, if the slash menu should be open there. */
function slashAt(editor, withImages) {
  const { selection } = editor.state;
  if (!selection.empty) return null;
  const { $from } = selection;
  if ($from.parent.type.name === "codeBlock") return null;
  const before = $from.parent.textBetween(0, $from.parentOffset, undefined, "￼");
  const match = /(?:^|\s)\/([a-z0-9 ]{0,20})$/i.exec(before);
  if (!match) return null;
  const query = match[1];
  const from = $from.pos - query.length - 1;
  const items = COMMANDS.filter((cmd) => (withImages || !cmd.image) && cmd.label.toLowerCase().includes(query.trim().toLowerCase()));
  if (!items.length) return null;
  const coords = editor.view.coordsAtPos($from.pos);
  return { from, to: $from.pos, items, top: coords.bottom + 6, left: coords.left };
}

/** Clears the dragged column widths of the table around the cursor, so its columns share the page width evenly. */
function equalizeColumns(editor) {
  return editor
    .chain()
    .focus()
    .command(({ tr, state }) => {
      const { $from } = state.selection;
      for (let depth = $from.depth; depth > 0; depth--) {
        const table = $from.node(depth);
        if (table.type.name !== "table") continue;
        const start = $from.start(depth);
        table.descendants((cell, pos) => {
          if (cell.type.name !== "tableCell" && cell.type.name !== "tableHeader") return true;
          if (cell.attrs.colwidth) tr.setNodeMarkup(start + pos, undefined, { ...cell.attrs, colwidth: null });
          return false;
        });
        return true;
      }
      return false;
    })
    .run();
}

function ToolButton({ label, active, disabled, onClick, children }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      // Keep the selection in the editor when a toolbar button is clicked.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`doc-tool grid h-8 w-8 shrink-0 place-items-center rounded-md transition disabled:opacity-35 ${
        active ? "bg-brand-100 text-brand-800" : "text-ink/70 hover:bg-black/5 hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}

const Sep = () => <span className="mx-1 h-5 w-px shrink-0 bg-line" />;

function Toolbar({ editor, onPickImage, uploading }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      block: e.isActive("heading", { level: 1 }) ? "h1" : e.isActive("heading", { level: 2 }) ? "h2" : e.isActive("heading", { level: 3 }) ? "h3" : "p",
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
      strike: e.isActive("strike"),
      code: e.isActive("code"),
      bullet: e.isActive("bulletList"),
      ordered: e.isActive("orderedList"),
      task: e.isActive("taskList"),
      quote: e.isActive("blockquote"),
      codeBlock: e.isActive("codeBlock"),
      link: e.isActive("link"),
      table: e.isActive("table"),
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
    }),
  });
  const chain = () => editor.chain().focus();

  function setLink() {
    const previous = editor.getAttributes("link").href ?? "";
    const url = window.prompt("Link address (leave empty to remove the link)", previous);
    if (url === null) return;
    const href = url.trim();
    if (!href) return chain().extendMarkRange("link").unsetLink().run();
    const safe = /^(https?:|mailto:|tel:|\/|#)/i.test(href) ? href : `https://${href}`;
    if (editor.state.selection.empty && !s.link) {
      chain().insertContent({ type: "text", text: href, marks: [{ type: "link", attrs: { href: safe } }] }).run();
    } else {
      chain().extendMarkRange("link").setLink({ href: safe }).run();
    }
  }

  return (
    <div className="sticky top-0 z-10 border-b border-line bg-white/95 backdrop-blur">
      <div className="flex flex-wrap items-center gap-x-0.5 gap-y-1 py-1.5">
        <select
          aria-label="Text style"
          value={s.block}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "p") chain().setParagraph().run();
            else chain().setHeading({ level: Number(v[1]) }).run();
          }}
          className="doc-tool-select mr-1 h-8 shrink-0 rounded-md border border-line bg-white px-2 text-[13px] outline-none focus:border-brand-500"
        >
          <option value="p">Text</option>
          <option value="h1">Heading 1</option>
          <option value="h2">Heading 2</option>
          <option value="h3">Heading 3</option>
        </select>
        <ToolButton label="Bold (Ctrl+B)" active={s.bold} onClick={() => chain().toggleBold().run()}>
          <Bold size={16} />
        </ToolButton>
        <ToolButton label="Italic (Ctrl+I)" active={s.italic} onClick={() => chain().toggleItalic().run()}>
          <Italic size={16} />
        </ToolButton>
        <ToolButton label="Underline (Ctrl+U)" active={s.underline} onClick={() => chain().toggleUnderline().run()}>
          <Underline size={16} />
        </ToolButton>
        <ToolButton label="Strikethrough" active={s.strike} onClick={() => chain().toggleStrike().run()}>
          <Strikethrough size={16} />
        </ToolButton>
        <ToolButton label="Inline code" active={s.code} onClick={() => chain().toggleCode().run()}>
          <Code size={16} />
        </ToolButton>
        <Sep />
        <ToolButton label="Bulleted list" active={s.bullet} onClick={() => chain().toggleBulletList().run()}>
          <List size={16} />
        </ToolButton>
        <ToolButton label="Numbered list" active={s.ordered} onClick={() => chain().toggleOrderedList().run()}>
          <ListOrdered size={16} />
        </ToolButton>
        <ToolButton label="Checklist" active={s.task} onClick={() => chain().toggleTaskList().run()}>
          <ListChecks size={16} />
        </ToolButton>
        <Sep />
        <ToolButton label="Quote" active={s.quote} onClick={() => chain().toggleBlockquote().run()}>
          <Quote size={16} />
        </ToolButton>
        <ToolButton label="Code block" active={s.codeBlock} onClick={() => chain().toggleCodeBlock().run()}>
          <SquareCode size={16} />
        </ToolButton>
        <ToolButton label="Divider" onClick={() => chain().setHorizontalRule().run()}>
          <Minus size={16} />
        </ToolButton>
        <ToolButton label="Link" active={s.link} onClick={setLink}>
          <Link size={16} />
        </ToolButton>
        <ToolButton label="Insert table" active={s.table} disabled={s.table} onClick={() => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}>
          <Table size={16} />
        </ToolButton>
        {onPickImage && (
          <ToolButton label="Insert image (or paste / drop one)" onClick={onPickImage}>
            <ImagePlus size={16} />
          </ToolButton>
        )}
        <Sep />
        <ToolButton label="Undo (Ctrl+Z)" disabled={!s.canUndo} onClick={() => chain().undo().run()}>
          <Undo2 size={16} />
        </ToolButton>
        <ToolButton label="Redo (Ctrl+Y)" disabled={!s.canRedo} onClick={() => chain().redo().run()}>
          <Redo2 size={16} />
        </ToolButton>
        {uploading > 0 && (
          <span role="status" className="ml-auto rounded-full bg-brand-50 px-2.5 py-1 text-[12px] font-semibold text-brand-800">
            Uploading {uploading} image{uploading === 1 ? "" : "s"}…
          </span>
        )}
      </div>

      {/* Table tools, while the cursor is inside a table. */}
      {s.table && (
        <div className="flex flex-wrap items-center gap-1 border-t border-line/70 py-1.5 text-[12.5px]">
          <span className="mr-1 font-semibold text-muted">Table:</span>
          {[
            ["Row above", () => chain().addRowBefore().run(), Rows3],
            ["Row below", () => chain().addRowAfter().run(), Rows3],
            ["Column left", () => chain().addColumnBefore().run(), Columns3],
            ["Column right", () => chain().addColumnAfter().run(), Columns3],
            ["Delete row", () => chain().deleteRow().run(), Rows3],
            ["Delete column", () => chain().deleteColumn().run(), Columns3],
            ["Header row", () => chain().toggleHeaderRow().run(), Table],
            ["Equal widths", () => equalizeColumns(editor), Columns3],
          ].map(([label, run, Icon]) => (
            <button
              key={label}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={run}
              className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 text-ink/80 transition hover:bg-black/5"
            >
              <Icon size={13} /> {label}
            </button>
          ))}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => chain().deleteTable().run()}
            className="inline-flex items-center gap-1 rounded-md border border-red-200 px-2 py-1 text-red-600 transition hover:bg-red-50"
          >
            <Trash2 size={13} /> Delete table
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Rich-text editor for a document page. `content` is only read on mount: remount (change the key) to load other content.
 * `onChange(json)` runs after each edit; `onReady(editor)` once the editor exists.
 * Images: `imageBase` is the project's documents route (pictures load from it). With `onUploadImages(files)` (resolves to
 * [{ docId, alt }] or null) pasted and dropped pictures are uploaded; with `onPickImage()` the toolbar and "/" menu offer
 * the image picker.
 */
export default function PageEditor({ content, editable = true, onChange, onReady, autofocus = false, imageBase = "", onUploadImages, onPickImage }) {
  const [uploading, setUploading] = useState(0);
  const uploadRef = useRef(onUploadImages);
  uploadRef.current = onUploadImages;
  const pickRef = useRef(onPickImage);
  pickRef.current = onPickImage;
  const extensions = useMemo(() => [...baseExtensions, DocImage.configure({ base: imageBase })], [imageBase]);
  const [slash, setSlash] = useState(null);
  const slashRef = useRef(null);
  const dismissedAt = useRef(null);
  const editorRef = useRef(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  slashRef.current = slash;

  const refreshSlash = (editor) => setSlash((prev) => {
    const next = editor.isEditable ? slashAt(editor, Boolean(pickRef.current)) : null;
    // Esc closes the menu for that "/" only: typing a new one opens it again.
    if (!next) dismissedAt.current = null;
    if (!next || next.from === dismissedAt.current) return null;
    // Keep the highlighted entry while the list is unchanged.
    const index = prev && prev.items.length === next.items.length ? Math.min(prev.index, next.items.length - 1) : 0;
    return { ...next, index };
  });

  function runCommand(editor, cmd) {
    const s = slashRef.current;
    if (!s) return;
    cmd.run(editor.chain().focus().deleteRange({ from: s.from, to: s.to })).run();
    setSlash(null);
    if (cmd.image) pickRef.current?.();
  }

  /** Uploads pasted / dropped pictures, then places them at `pos` (or the cursor). */
  async function uploadAndInsert(files, pos) {
    setUploading((n) => n + files.length);
    const images = await uploadRef.current(files).catch(() => null);
    setUploading((n) => n - files.length);
    const editor = editorRef.current;
    if (!images?.length || !editor || editor.isDestroyed) return;
    const at = pos == null ? null : Math.min(pos, editor.state.doc.content.size);
    editor.chain().focus().insertDocImages(images, at).run();
  }

  const editor = useEditor({
    extensions,
    content,
    editable,
    autofocus: autofocus ? "start" : false,
    immediatelyRender: false,
    editorProps: {
      attributes: { class: "doc-prose", spellcheck: "true" },
      handlePaste: (view, event) => {
        const files = imageFilesOf(event.clipboardData?.files);
        if (!files.length || !uploadRef.current || !view.editable) return false;
        event.preventDefault();
        uploadAndInsert(files, null);
        return true;
      },
      handleDrop: (view, event, _slice, moved) => {
        if (moved || !uploadRef.current || !view.editable) return false;
        const files = imageFilesOf(event.dataTransfer?.files);
        if (!files.length) return false;
        event.preventDefault();
        const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ?? null;
        uploadAndInsert(files, pos);
        return true;
      },
      handleKeyDown: (view, event) => {
        const s = slashRef.current;
        if (!s) return false;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          const step = event.key === "ArrowDown" ? 1 : -1;
          setSlash({ ...s, index: (s.index + step + s.items.length) % s.items.length });
          return true;
        }
        if (event.key === "Enter" || event.key === "Tab") {
          runCommand(editorRef.current, s.items[s.index]);
          return true;
        }
        if (event.key === "Escape") {
          dismissedAt.current = s.from;
          setSlash(null);
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor: e }) => {
      onChangeRef.current?.(e.getJSON());
      refreshSlash(e);
    },
    onSelectionUpdate: ({ editor: e }) => refreshSlash(e),
    onBlur: () => setSlash(null),
  });
  editorRef.current = editor;

  useEffect(() => {
    if (editor) onReady?.(editor);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  useEffect(() => {
    if (editor && editor.isEditable !== editable) editor.setEditable(editable);
  }, [editor, editable]);

  if (!editor) return <div className="min-h-[300px]" />;

  return (
    <div className="doc-editor">
      {editable && <Toolbar editor={editor} onPickImage={onPickImage} uploading={uploading} />}
      <EditorContent editor={editor} className="min-h-[360px] pt-4" />

      {slash && (
        <div
          role="listbox"
          aria-label="Insert block"
          className="fixed z-[60] max-h-[300px] w-[250px] overflow-y-auto rounded-xl border border-line bg-white p-1.5 shadow-[0_18px_40px_-12px_rgba(16,60,35,0.35)]"
          style={{ top: Math.min(slash.top, window.innerHeight - 310), left: Math.min(slash.left, window.innerWidth - 260) }}
        >
          {slash.items.map((cmd, i) => (
            <button
              key={cmd.id}
              type="button"
              role="option"
              aria-selected={i === slash.index}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setSlash({ ...slash, index: i })}
              onClick={() => runCommand(editor, cmd)}
              className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition ${i === slash.index ? "bg-[#eef6f0]" : ""}`}
            >
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md border border-line bg-white text-ink/70">
                <cmd.Icon size={16} />
              </span>
              <span className="min-w-0">
                <span className="block text-[13.5px] font-semibold leading-tight">{cmd.label}</span>
                <span className="block text-[11.5px] text-muted">{cmd.hint}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
