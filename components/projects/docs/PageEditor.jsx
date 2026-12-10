"use client";

import { useEffect, useRef, useState } from "react";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { TableKit } from "@tiptap/extension-table";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Placeholder } from "@tiptap/extensions";
import {
  Bold,
  Code,
  Columns3,
  Heading1,
  Heading2,
  Heading3,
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
const extensions = [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    link: { openOnClick: false, autolink: true, defaultProtocol: "https" },
  }),
  TableKit.configure({ table: { resizable: false } }),
  TaskList,
  TaskItem.configure({ nested: true }),
  Placeholder.configure({ placeholder: "Type / for commands" }),
];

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
];

/** The "/query" just before the cursor, if the slash menu should be open there. */
function slashAt(editor) {
  const { selection } = editor.state;
  if (!selection.empty) return null;
  const { $from } = selection;
  if ($from.parent.type.name === "codeBlock") return null;
  const before = $from.parent.textBetween(0, $from.parentOffset, undefined, "￼");
  const match = /(?:^|\s)\/([a-z0-9 ]{0,20})$/i.exec(before);
  if (!match) return null;
  const query = match[1];
  const from = $from.pos - query.length - 1;
  const items = COMMANDS.filter((cmd) => cmd.label.toLowerCase().includes(query.trim().toLowerCase()));
  if (!items.length) return null;
  const coords = editor.view.coordsAtPos($from.pos);
  return { from, to: $from.pos, items, top: coords.bottom + 6, left: coords.left };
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

function Toolbar({ editor }) {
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
        <Sep />
        <ToolButton label="Undo (Ctrl+Z)" disabled={!s.canUndo} onClick={() => chain().undo().run()}>
          <Undo2 size={16} />
        </ToolButton>
        <ToolButton label="Redo (Ctrl+Y)" disabled={!s.canRedo} onClick={() => chain().redo().run()}>
          <Redo2 size={16} />
        </ToolButton>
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
 */
export default function PageEditor({ content, editable = true, onChange, onReady, autofocus = false }) {
  const [slash, setSlash] = useState(null);
  const slashRef = useRef(null);
  const dismissedAt = useRef(null);
  const editorRef = useRef(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  slashRef.current = slash;

  const refreshSlash = (editor) => setSlash((prev) => {
    const next = editor.isEditable ? slashAt(editor) : null;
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
  }

  const editor = useEditor({
    extensions,
    content,
    editable,
    autofocus: autofocus ? "start" : false,
    immediatelyRender: false,
    editorProps: {
      attributes: { class: "doc-prose", spellcheck: "true" },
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
      {editable && <Toolbar editor={editor} />}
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
