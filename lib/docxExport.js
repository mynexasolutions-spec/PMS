// Turns a document page (TipTap JSON) into a Word .docx file with real headings, lists, tables and links.
import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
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
      case "image":
        out.push(image(node, state, para));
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

const DOCX_IMAGE_TYPES = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif" };
const MAX_IMAGE_PX = 600; // about the text width of the page

/** The pixel size of a PNG, GIF or JPEG, read from its header (null if unknown). */
export function imageSize(buf) {
  if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  if (buf.length > 10 && buf.toString("ascii", 0, 3) === "GIF") return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    // Walk the JPEG segments to the frame header (SOF0–SOF15, except DHT / JPG / DAC).
    let at = 2;
    while (at + 9 < buf.length) {
      if (buf[at] !== 0xff) return null;
      const marker = buf[at + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { width: buf.readUInt16BE(at + 7), height: buf.readUInt16BE(at + 5) };
      }
      at += 2 + buf.readUInt16BE(at + 2);
    }
  }
  return null;
}

/** An uploaded picture shown in the page, shrunk to the page width; a short note where it can't be shown. */
function image(node, state, para) {
  const file = state.images.get(node.attrs?.docId);
  const type = file && DOCX_IMAGE_TYPES[file.mime];
  const size = type && imageSize(file.data);
  if (!size?.width || !size?.height) {
    const why = file ? "this image format can't be shown in Word" : "image unavailable";
    return new Paragraph({ ...para, children: [new TextRun({ text: `[${node.attrs?.alt || "Image"}: ${why}]`, italics: true, color: "6B7280" })] });
  }
  const scale = Math.min(1, MAX_IMAGE_PX / size.width);
  return new Paragraph({
    ...para,
    children: [
      new ImageRun({
        type,
        data: file.data,
        transformation: { width: Math.round(size.width * scale), height: Math.round(size.height * scale) },
        altText: node.attrs?.alt ? { name: node.attrs.alt, description: node.attrs.alt, title: node.attrs.alt } : undefined,
      }),
    ],
  });
}

/** The docIds of every image in the page. */
function imageIds(node, ids = new Set()) {
  if (node?.type === "image" && Number.isInteger(node.attrs?.docId)) ids.add(node.attrs.docId);
  for (const child of node?.content ?? []) imageIds(child, ids);
  return ids;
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
  const widths = columnWidths(node);
  if (!widths) return new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows });
  // Every column was sized in the editor: keep those proportions, shrunk to fit the page if needed.
  const total = widths.reduce((sum, w) => sum + w, 0);
  const scale = Math.min(PX_TO_TWIPS, PAGE_TWIPS / total);
  const twips = widths.map((w) => Math.round(w * scale));
  return new Table({
    width: { size: twips.reduce((sum, w) => sum + w, 0), type: WidthType.DXA },
    columnWidths: twips,
    layout: TableLayoutType.FIXED,
    rows,
  });
}

const PX_TO_TWIPS = 15; // 1 CSS px = 15 twips
const PAGE_TWIPS = 9026; // text width of the default A4 page with 1" margins

/** The pixel width of each column, from the first row's cells, or null if any column was never resized. */
function columnWidths(node) {
  const widths = [];
  for (const cell of node.content?.[0]?.content ?? []) {
    const span = cell.attrs?.colspan > 1 ? cell.attrs.colspan : 1;
    const set = Array.isArray(cell.attrs?.colwidth) ? cell.attrs.colwidth : [];
    for (let i = 0; i < span; i++) {
      const w = Number(set[i]);
      if (!(w > 0)) return null;
      widths.push(w);
    }
  }
  return widths.length ? widths : null;
}

const NUMBER_FORMATS = [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN];

/**
 * The .docx bytes for a page. `loadImage(docId)` gives an image's { data, mime } (or null if it is gone), so the
 * route decides which files the page may show.
 */
export async function pageToDocx({ title, content, author, loadImage = async () => null }) {
  const images = new Map();
  for (const id of imageIds(content)) {
    const file = await loadImage(id).catch(() => null);
    if (file) images.set(id, file);
  }
  const state = { lists: 0, images };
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
