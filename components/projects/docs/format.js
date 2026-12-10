/** Dates from SQLite are UTC "YYYY-MM-DD HH:MM:SS"; shown like "10 Dec 2026, 10:13". */
export function formatWhen(value) {
  if (!value) return "";
  const d = new Date(value.includes("T") ? value : `${value.replace(" ", "T")}Z`);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(d);
}
