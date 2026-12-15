import { File, FileArchive, FileImage, FileSpreadsheet, FileText, Presentation } from "lucide-react";

/** Dates from SQLite are UTC "YYYY-MM-DD HH:MM:SS"; shown like "10 Dec 2026, 10:13". */
export function formatWhen(value) {
  if (!value) return "";
  const d = new Date(value.includes("T") ? value : `${value.replace(" ", "T")}Z`);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(d);
}

/** Uploaded files of these types open in the browser; the rest download. */
export const INLINE = new Set(["application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp"]);

/** Icon, colours and a short type name for an uploaded file. */
export function fileLook(filename) {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  if (["doc", "docx"].includes(ext)) return { Icon: FileText, tone: "bg-blue-50 text-blue-600", tag: "Word" };
  if (ext === "pdf") return { Icon: FileText, tone: "bg-red-50 text-red-600", tag: "PDF" };
  if (["xls", "xlsx", "csv"].includes(ext)) return { Icon: FileSpreadsheet, tone: "bg-emerald-50 text-emerald-600", tag: ext === "csv" ? "CSV" : "Excel" };
  if (["ppt", "pptx"].includes(ext)) return { Icon: Presentation, tone: "bg-orange-50 text-orange-600", tag: "PowerPoint" };
  if (["png", "jpg", "jpeg", "gif", "webp"].includes(ext)) return { Icon: FileImage, tone: "bg-purple-50 text-purple-600", tag: "Image" };
  if (ext === "zip") return { Icon: FileArchive, tone: "bg-amber-50 text-amber-700", tag: "ZIP" };
  return { Icon: File, tone: "bg-slate-100 text-slate-600", tag: ext.toUpperCase() || "File" };
}

export function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
