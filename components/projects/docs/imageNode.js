// The editor's picture block. It stores only `docId`, the uploaded file of the project it shows (lib/docPages.js refuses
// anything else); its address is built from `base`, the project's documents route, which lets only members see it.
import { Node, mergeAttributes } from "@tiptap/core";

export const DocImage = Node.create({
  name: "image",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,

  addOptions() {
    return { base: "" };
  },

  addAttributes() {
    return {
      docId: {
        default: null,
        parseHTML: (el) => {
          const id = Number(el.getAttribute("data-doc-id"));
          return Number.isInteger(id) && id > 0 ? id : null;
        },
        renderHTML: (attrs) => ({ "data-doc-id": attrs.docId }),
      },
      alt: {
        default: null,
        parseHTML: (el) => el.getAttribute("alt") || null,
        renderHTML: (attrs) => (attrs.alt ? { alt: attrs.alt } : {}),
      },
    };
  },

  // Only pictures copied from a page come back as pictures; any other <img> pasted in is dropped.
  parseHTML() {
    return [{ tag: "img[data-doc-id]" }];
  },

  renderHTML({ node, HTMLAttributes }) {
    return ["img", mergeAttributes(HTMLAttributes, { src: `${this.options.base}/${node.attrs.docId}?inline=1` })];
  },

  addNodeView() {
    const base = this.options.base;
    return ({ node }) => {
      const dom = document.createElement("figure");
      dom.className = "doc-image";
      const show = (n) => {
        dom.replaceChildren();
        const img = document.createElement("img");
        img.src = `${base}/${n.attrs.docId}?inline=1`;
        img.alt = n.attrs.alt ?? "";
        img.draggable = false;
        img.loading = "lazy";
        // Deleted, in the trash or otherwise gone: say so instead of a broken picture.
        img.onerror = () => {
          const missing = document.createElement("div");
          missing.className = "doc-image-missing";
          missing.textContent = `${n.attrs.alt ? `"${n.attrs.alt}": ` : ""}image unavailable (deleted or moved to the trash)`;
          dom.replaceChildren(missing);
        };
        dom.appendChild(img);
      };
      show(node);
      let current = node;
      return {
        dom,
        update: (next) => {
          if (next.type !== current.type) return false;
          if (next.attrs.docId !== current.attrs.docId || next.attrs.alt !== current.attrs.alt) show(next);
          current = next;
          return true;
        },
      };
    };
  },

  addCommands() {
    return {
      /** Inserts pictures (each { docId, alt }) at `pos`, or where the cursor is. */
      insertDocImages:
        (images, pos) =>
        ({ commands }) => {
          const nodes = images.map((img) => ({ type: this.name, attrs: { docId: img.docId, alt: img.alt ?? null } }));
          return pos == null ? commands.insertContent(nodes) : commands.insertContentAt(pos, nodes);
        },
    };
  },
});
