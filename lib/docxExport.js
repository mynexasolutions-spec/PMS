// Turns a document page (TipTap JSON) into a Word .docx file with real headings, lists, tables and links.
import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  HeadingLevel,
  LevelFormat,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";

const HEADINGS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6];
const CODE_FONT = "Consolas";
const LIST_INDENT = 360; // twips per list level

/** The inline content of a block: text runs with their marks, links and line breaks. */
function inline(nodes = []) {
  const out = [];
  for (const node of nodes) {
    if (node.type === "hardBreak") {
      out.push(new TextRun({ text: "", break: 1 }));
      continue;
    }
    if (node.type !== "text") continue;
    const marks = new Map((node.marks ?? []).map((m) => [m.type, m]));
    const run = {
      text: node.text,
      bold: marks.has("bold") || undefined,
      italics: marks.has("italic") || undefined,
      underline: marks.has("underline") || marks.has("link") ? {} : undefined,
      strike: marks.has("strike") || undefined,
      ...(marks.has("code") ? { font: CODE_FONT, shading: { type: ShadingType.CLEAR, fill: "F1F3F5", color: "auto" } } : {}),
      ...(marks.has("link") ? { color: "1D4ED8" } : {}),
    };
    const href = marks.get("link")?.attrs?.href;
    out.push(href && /^(https?:|mailto:|tel:)/i.test(href) ? new ExternalHyperlink({ link: href, children: [new TextRun(run)] }) : new TextRun(run));
  }
  return out;
}

/** Converts block nodes; `para` adds paragraph options (indent, borders) for everything inside a quote or list item. */
function blocks(nodes = [], state, para = {}) {
  const out = [];
  for (const node of nodes) {
    switch (node.type) {
      case "paragraph":
        out.push(new Paragraph({ ...para, children: inline(node.content) }));
        break;
      case "heading":
        out.push(new Paragraph({ ...para, heading: HEADINGS[(node.attrs?.level ?? 1) - 1] ?? HeadingLevel.HEADING_3, children: inline(node.content) }));
        break;
      case "bulletList":
      case "orderedList":
      case "taskList":
        list(node, 0, state, out, para);
        break;
      case "blockquote":
        out.push(
          ...blocks(node.content, state, {
            ...para,
            indent: { left: (para.indent?.left ?? 0) + 567 },
            border: { left: { style: BorderStyle.SINGLE, size: 18, color: "C7CDD4", space: 10 } },
          }),
        );
        break;
      case "codeBlock": {
        const text = (node.content ?? []).map((n) => n.text ?? "").join("");
        for (const line of text.split("\n")) {
          out.push(
            new Paragraph({
              ...para,
              spacing: { before: 0, after: 0 },
              shading: { type: ShadingType.CLEAR, fill: "F1F3F5", color: "auto" },
              children: [new TextRun({ text: line || " ", font: CODE_FONT, size: 19 })],
            }),
          );
        }
        out.push(new Paragraph({ children: [] }));
        break;
      }
      case "horizontalRule":
        out.push(new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "C7CDD4", space: 1 } }, children: [] }));
        break;
      case "table":
        out.push(table(node, state));
        out.push(new Paragraph({ children: [] }));
        break;
      default:
        if (node.content) out.push(...blocks(node.content, state, para));
    }
  }
  return out;
}

/** A (possibly nested) list: the first paragraph of each item carries the bullet / number / checkbox. */
function list(node, level, state, out, para) {
  const kind = node.type;
  const instance = kind === "orderedList" ? ++state.lists : 0;
  const lvl = Math.min(level, 8);
  for (const item of node.content ?? []) {
    let first = true;
    for (const child of item.content ?? []) {
      if (child.type === "bulletList" || child.type === "orderedList" || child.type === "taskList") {
        list(child, level + 1, state, out, para);
        continue;
      }
      if (first && (child.type === "paragraph" || child.type === "heading")) {
        first = false;
        const children = inline(child.content);
        if (kind === "taskList") {
          const done = Boolean(item.attrs?.checked);
          out.push(
            new Paragraph({
              ...para,
              indent: { left: (para.indent?.left ?? 0) + LIST_INDENT * (lvl + 1), hanging: LIST_INDENT },
              children: [new TextRun({ text: done ? "☒ " : "☐ ", font: "Segoe UI Symbol" }), ...children],
            }),
          );
        } else if (kind === "orderedList") {
          out.push(new Paragraph({ ...para, numbering: { reference: "numbered", level: lvl, instance }, children }));
        } else {
          out.push(new Paragraph({ ...para, bullet: { level: lvl }, children }));
        }
        continue;
      }
      // Further paragraphs of the item line up with its text.
      out.push(...blocks([child], state, { ...para, indent: { left: (para.indent?.left ?? 0) + LIST_INDENT * (lvl + 2) } }));
    }
  }
}

function table(node, state) {
  const rows = (node.content ?? []).map(
    (row) =>
      new TableRow({
        children: (row.content ?? []).map((cell) => {
          const header = cell.type === "tableHeader";
          let children = blocks(cell.content, state);
          if (header) {
            // Header cells are bold, like in the editor.
            children = blocks(
              (cell.content ?? []).map((b) => ({ ...b, content: (b.content ?? []).map((t) => (t.type === "text" ? { ...t, marks: [...(t.marks ?? []), { type: "bold" }] } : t)) })),
              state,
            );
          }
          return new TableCell({
            children: children.length ? children : [new Paragraph({ children: [] })],
            columnSpan: cell.attrs?.colspan > 1 ? cell.attrs.colspan : undefined,
            rowSpan: cell.attrs?.rowspan > 1 ? cell.attrs.rowspan : undefined,
            shading: header ? { type: ShadingType.CLEAR, fill: "EEF2F5", color: "auto" } : undefined,
            margins: { top: 60, bottom: 60, left: 100, right: 100 },
          });
        }),
      }),
  );
  return new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows });
}

const NUMBER_FORMATS = [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN];

/** The .docx bytes for a page. */
export async function pageToDocx({ title, content, author }) {
  const state = { lists: 0 };
  const body = blocks(content?.content ?? [], state);
  const doc = new Document({
    creator: author || "Nexa PMS",
    title,
    styles: { default: { document: { run: { font: "Calibri", size: 22 } } } },
    numbering: {
      config: [
        {
          reference: "numbered",
          levels: Array.from({ length: 9 }, (_, level) => ({
            level,
            format: NUMBER_FORMATS[level % 3],
            text: `%${level + 1}.`,
            alignment: AlignmentType.START,
            style: { paragraph: { indent: { left: LIST_INDENT * (level + 2), hanging: LIST_INDENT } } },
          })),
        },
      ],
    },
    sections: [{ children: [new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(title)] }), ...body] }],
  });
  return Packer.toBuffer(doc);
}
