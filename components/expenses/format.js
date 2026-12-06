// Shared formatting for Expense Management.
const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const inrExact = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });
const shortDate = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" });

/** ₹1,25,000 (whole rupees) or, with exact, ₹1,25,000.50. */
export const formatINR = (value, exact = false) => (exact ? inrExact : inr).format(Number(value) || 0);

/** "6 Dec 2026" from a YYYY-MM-DD (or SQLite timestamp) string. */
export function formatDay(value) {
  if (!value) return "";
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? "" : shortDate.format(date);
}

export const STATUS_STYLES = {
  pending: { label: "Pending", className: "bg-amber-50 text-amber-800 ring-amber-200" },
  approved: { label: "Approved", className: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  rejected: { label: "Rejected", className: "bg-red-50 text-red-700 ring-red-200" },
  verified: { label: "Verified", className: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
};

export const PAYMENT_TYPES = [
  { value: "token", label: "Token" },
  { value: "advance", label: "Advance" },
  { value: "installment", label: "Installment" },
  { value: "final", label: "Final payment" },
];

export const PAYMENT_MODES = [
  { value: "upi", label: "UPI" },
  { value: "bank", label: "Bank transfer" },
  { value: "cash", label: "Cash" },
  { value: "cheque", label: "Cheque" },
  { value: "other", label: "Other" },
];

export const labelOf = (list, value) => list.find((item) => item.value === value)?.label ?? value;

/** A project's collection state, from the server's paymentStatus. */
export const PAY_STATUS = {
  unpaid: { label: "Unpaid", className: "bg-gray-100 text-ink/70 ring-gray-200" },
  token: { label: "Token received", className: "bg-blue-50 text-blue-700 ring-blue-200" },
  partial: { label: "Partially paid", className: "bg-amber-50 text-amber-800 ring-amber-200" },
  paid: { label: "Fully paid", className: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  cancelled: { label: "Cancelled", className: "bg-red-50 text-red-700 ring-red-200" },
};

export const SWATCHES = ["#64748b", "#2b5fd6", "#0f766e", "#16a34a", "#65a30d", "#d97706", "#c2410c", "#dc2626", "#be185d", "#7c3aed"];
