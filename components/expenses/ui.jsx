"use client";

import { Check } from "lucide-react";
import { PAY_STATUS, STATUS_STYLES, SWATCHES } from "./format";

export function ColorSwatches({ value, onChange, size = 26 }) {
  return (
    <div className="flex flex-wrap gap-2">
      {SWATCHES.map((color) => (
        <button
          key={color}
          type="button"
          aria-label={`Colour ${color}`}
          aria-pressed={value === color}
          onClick={() => onChange(color)}
          className="grid place-items-center rounded-full ring-offset-2 transition hover:scale-110 aria-pressed:ring-2 aria-pressed:ring-ink/40"
          style={{ background: color, width: size, height: size }}
        >
          {value === color && <Check size={14} className="text-white" strokeWidth={3} />}
        </button>
      ))}
    </div>
  );
}

export function StatusBadge({ status }) {
  const style = STATUS_STYLES[status] ?? STATUS_STYLES.pending;
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11.5px] font-semibold ring-1 ${style.className}`}>{style.label}</span>;
}

export function CategoryChip({ category }) {
  if (!category) return <span className="text-[12.5px] text-muted">Uncategorised</span>;
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-[#f4f6f5] px-2 py-0.5 text-[12px] font-medium text-ink/80 ring-1 ring-line">
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: category.color }} />
      <span className="truncate">{category.name}</span>
    </span>
  );
}

/** A thin horizontal bar: value as a share of max. */
export function Bar({ value, max, color = "#2e9e4f" }) {
  const percent = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-[#edf2ee]">
      <div className="h-full rounded-full transition-all" style={{ width: `${percent}%`, background: color }} />
    </div>
  );
}

export function PayStatusBadge({ project }) {
  const style = PAY_STATUS[project.paymentStatus] ?? PAY_STATUS.unpaid;
  const label =
    project.paymentStatus === "cancelled" ? `Cancelled · ${project.cancelOutcome === "refunded" ? "refunded" : "token kept"}` : style.label;
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${style.className}`}>{label}</span>;
}
