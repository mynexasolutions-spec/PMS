// Images among a folder's uploaded files: which ones they are, shrinking big photos before upload, naming pasted screenshots.

/** Uploaded files of these types show as pictures (thumbnails, the lightbox). */
export const IMAGE_MIMES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
export const isImage = (doc) => IMAGE_MIMES.has(doc?.mime);

const MAX_SIDE = 2560; // px on the longest side: still sharp on large screens
const SHRINK_OVER = 1.5 * 1024 * 1024; // smaller photos are uploaded as they are

/**
 * A big JPEG / WebP photo re-encoded as a JPEG of at most MAX_SIDE px (phone photos drop from ~8 MB to well under 1 MB).
 * PNG and GIF stay untouched (screenshots and designs keep every pixel, GIFs keep their animation), and so does
 * anything that would not get smaller or cannot be read.
 */
export async function shrinkPhoto(file) {
  const photo = /^image\/(jpeg|webp)$/.test(file.type) || /\.(jpe?g|webp)$/i.test(file.name);
  if (!photo || file.size <= SHRINK_OVER) return file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const g = canvas.getContext("2d");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (!blob || blob.size >= file.size) return file;
    const base = file.name.replace(/\.[^.]+$/, "") || "photo";
    return new File([blob], `${base}.jpg`, { type: "image/jpeg", lastModified: file.lastModified });
  } catch {
    return file;
  }
}

const EXT = { "image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp" };

/** Pasted screenshots all arrive as "image.png": give them a dated name instead, like "Screenshot 2026-12-15 14.05.09.png". */
export function namePasted(files) {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}.${pad(now.getMinutes())}.${pad(now.getSeconds())}`;
  return files.map((file, i) => {
    if (!/^image\.\w+$/i.test(file.name) || !EXT[file.type]) return file;
    const name = `Screenshot ${stamp}${files.length > 1 ? ` (${i + 1})` : ""}${EXT[file.type]}`;
    return new File([file], name, { type: file.type, lastModified: file.lastModified });
  });
}
