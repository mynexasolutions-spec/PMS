// Client side of the AI receipt scanner: shrinks the photo, sends it to the folder's receipt-scan route.
import { upload } from "@/lib/api";

const MAX_SIDE = 1600;
const ATTACHABLE = /\.(jpe?g|png|webp|gif)$/i;
const ATTACH_MAX = 5 * 1024 * 1024;

/** A JPEG no larger than MAX_SIDE on its longest side (receipts stay readable; uploads stay small). */
async function shrink(file) {
  const bitmap = await createImageBitmap(file);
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
  if (!blob) throw new Error("encode");
  const base = file.name.replace(/\.[^.]+$/, "") || "receipt";
  return new File([blob], `${base}.jpg`, { type: "image/jpeg" });
}

/**
 * Reads a receipt photo. Returns { ok, fields, attach, error }:
 * fields from the server ({ title, amount, date, categoryId, notes, vendor, confidence }) and
 * attach, the file to keep as the expense's receipt (the original when the server would accept it).
 */
export async function scanReceiptPhoto(folderId, file) {
  if (!file?.type?.startsWith("image/") && !/\.(jpe?g|png|webp|heic|heif)$/i.test(file?.name ?? "")) {
    return { ok: false, error: "Choose a photo (JPG or PNG). PDFs can be attached, but not scanned." };
  }
  let small;
  try {
    small = await shrink(file);
  } catch {
    return { ok: false, error: "This photo format can't be read here. Take or choose a JPG/PNG photo." };
  }
  const attach = ATTACHABLE.test(file.name) && file.size <= ATTACH_MAX ? file : small;
  const form = new FormData();
  form.append("image", small);
  const { ok, data } = await upload(`/api/expense-folders/${folderId}/receipt-scan`, form);
  if (!ok) return { ok: false, attach, error: data?.error ?? "Couldn't read the receipt. Try again." };
  return { ok: true, fields: data, attach };
}
