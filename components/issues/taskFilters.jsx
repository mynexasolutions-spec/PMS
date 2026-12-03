"use client";

import { useEffect, useRef, useState } from "react";
import { Calendar, Check, ChevronDown } from "lucide-react";

export const EMPTY_FILTERS = { assignee: [], priority: [], due: "", dueFrom: "", dueTo: "", category: "", blocked: false };

export const DUE_OPTIONS = [
  { value: "overdue", label: "Overdue" },
  { value: "today", label: "Due today" },
  { value: "week", label: "This week" },
  { value: "next7", label: "Next 7 days" },
  { value: "nodate", label: "No due date" },
];

export const PRIORITY_OPTIONS = [
  { value: "high", label: "High", dot: "bg-rose-500" },
  { value: "medium", label: "Medium", dot: "bg-amber-500" },
  { value: "low", label: "Low", dot: "bg-emerald-500" },
];

const ymd = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Today, the end of this week (Sunday) and today + 7, as YYYY-MM-DD strings in local time. */
export function dateMarks() {
  const now = new Date();
  const weekEnd = new Date(now);
  weekEnd.setDate(now.getDate() + ((7 - now.getDay()) % 7));
  const next7 = new Date(now);
  next7.setDate(now.getDate() + 7);
  return { today: ymd(now), weekEnd: ymd(weekEnd), next7: ymd(next7) };
}

export const isBlockedTask = (t) => t.status === "blocked" || Boolean(t.blockerReason);

export function matchesDue(t, due, marks, range = {}) {
  if (!due) return true;
  const d = t.dueAt ? t.dueAt.slice(0, 10) : "";
  switch (due) {
    case "custom":
      // Either end may be left open: only "from" = on or after, only "to" = on or before.
      if (!d) return false;
      if (range.from && d < range.from) return false;
      if (range.to && d > range.to) return false;
      return true;
    case "overdue":
      return Boolean(d) && d < marks.today && t.status !== "done";
    case "today":
      return d === marks.today;
    case "week":
      return Boolean(d) && d >= marks.today && d <= marks.weekEnd;
    case "next7":
      return Boolean(d) && d >= marks.today && d <= marks.next7;
    case "nodate":
      return !d;
    default:
      return true;
  }
}

export function matchesFilters(t, f, marks) {
  if (f.assignee.length) {
    const key = t.assigneeId == null ? "none" : t.assigneeId;
    if (!f.assignee.includes(key)) return false;
  }
  if (f.priority.length && !f.priority.includes(t.priority)) return false;
  if (f.category && t.category !== f.category) return false;
  if (f.blocked && !isBlockedTask(t)) return false;
  return matchesDue(t, f.due, marks, { from: f.dueFrom, to: f.dueTo });
}

export const countActiveFilters = (f) =>
  (f.assignee.length ? 1 : 0) + (f.priority.length ? 1 : 0) + (f.due ? 1 : 0) + (f.category ? 1 : 0) + (f.blocked ? 1 : 0);

/** Reads filters from the page URL (?assignee=1,none&priority=high&due=overdue&category=X&blocked=1). */
export function readFiltersFromUrl() {
  if (typeof window === "undefined") return EMPTY_FILTERS;
  const p = new URLSearchParams(window.location.search);
  const list = (key) => (p.get(key) ? p.get(key).split(",").filter(Boolean) : []);
  return {
    assignee: list("assignee").map((v) => (v === "none" ? "none" : Number(v))).filter((v) => v === "none" || Number.isInteger(v)),
    priority: list("priority").filter((v) => PRIORITY_OPTIONS.some((o) => o.value === v)),
    due: p.get("due") === "custom" || DUE_OPTIONS.some((o) => o.value === p.get("due")) ? p.get("due") : "",
    dueFrom: /^\d{4}-\d{2}-\d{2}$/.test(p.get("from") || "") ? p.get("from") : "",
    dueTo: /^\d{4}-\d{2}-\d{2}$/.test(p.get("to") || "") ? p.get("to") : "",
    category: p.get("category") || "",
    blocked: p.get("blocked") === "1",
  };
}

/** Writes filters into the URL without a navigation, keeping every other query param (e.g. ?tab=). */
export function writeFiltersToUrl(f) {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  const p = url.searchParams;
  const put = (key, value) => (value ? p.set(key, value) : p.delete(key));
  put("assignee", f.assignee.join(","));
  put("priority", f.priority.join(","));
  put("due", f.due);
  put("from", f.due === "custom" ? f.dueFrom : "");
  put("to", f.due === "custom" ? f.dueTo : "");
  put("category", f.category);
  put("blocked", f.blocked ? "1" : "");
  const next = url.pathname + (p.toString() ? `?${p.toString()}` : "") + url.hash;
  if (next !== window.location.pathname + window.location.search + window.location.hash) {
    window.history.replaceState(window.history.state, "", next);
  }
}

/**
 * A compact filter dropdown. `multi` gives checkboxes (value is an array); otherwise a single choice
 * (value is a string, "" meaning any).
 */
export function FilterDropdown({ label, icon: Icon, options, value, onChange, multi = false, align = "left", className = "" }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const selected = multi ? value : value ? [value] : [];
  const active = selected.length > 0;
  const summary = !active
    ? label
    : selected.length === 1
    ? `${label}: ${options.find((o) => o.value === selected[0])?.label ?? selected[0]}`
    : `${label}: ${selected.length}`;

  function pick(optionValue) {
    if (multi) {
      onChange(value.includes(optionValue) ? value.filter((v) => v !== optionValue) : [...value, optionValue]);
    } else {
      onChange(value === optionValue ? "" : optionValue);
      setOpen(false);
    }
  }

  return (
    <div ref={ref} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex h-[30px] w-full items-center justify-between gap-1.5 rounded-lg border px-2.5 text-[12.5px] font-semibold shadow-2xs transition ${
          active ? "border-brand-500/60 bg-brand-50 text-brand-900" : "border-line bg-white text-ink hover:border-slate-300"
        }`}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          {Icon && <Icon size={13} className={`shrink-0 ${active ? "text-brand-700" : "text-ink/55"}`} />}
          <span className="truncate max-w-[160px]">{summary}</span>
        </span>
        <ChevronDown size={13} className={`shrink-0 text-ink/50 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div
          className={`absolute top-full z-50 mt-1 min-w-[200px] max-h-[280px] overflow-y-auto custom-scrollbar rounded-xl border border-line bg-white p-1 shadow-xl ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          {options.map((o) => {
            const isOn = selected.includes(o.value);
            return (
              <button
                key={String(o.value)}
                type="button"
                onClick={() => pick(o.value)}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition ${
                  isOn ? "bg-[#e8f6ec] font-bold text-brand-900" : "font-medium text-ink/80 hover:bg-slate-50"
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  {multi && (
                    <span
                      className={`grid h-3.5 w-3.5 shrink-0 place-items-center rounded border ${
                        isOn ? "border-brand-600 bg-brand-600 text-white" : "border-slate-300 bg-white"
                      }`}
                    >
                      {isOn && <Check size={10} strokeWidth={3} />}
                    </span>
                  )}
                  {o.dot && <span className={`h-2 w-2 shrink-0 rounded-full ${o.dot}`} />}
                  <span className="truncate">{o.label}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  {o.count != null && <span className="text-[11px] font-semibold text-ink/50">{o.count}</span>}
                  {!multi && isOn && <Check size={13} className="text-brand-700" />}
                </span>
              </button>
            );
          })}
          {multi && selected.length > 0 && (
            <button
              type="button"
              onClick={() => onChange([])}
              className="mt-1 w-full border-t border-line/70 px-2.5 pt-1.5 pb-1 text-left text-[12px] font-semibold text-muted hover:text-ink"
            >
              Clear selection
            </button>
          )}
        </div>
      )}
    </div>
  );
}

const shortDate = (value) => {
  if (!value) return "";
  const [y, m, d] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(new Date(y, m - 1, d));
};

/** Human label for a custom due range, e.g. "4 Dec – 12 Dec", "From 4 Dec", "Until 12 Dec". */
export function customRangeLabel(from, to) {
  if (from && to) return from === to ? shortDate(from) : `${shortDate(from)} – ${shortDate(to)}`;
  if (from) return `From ${shortDate(from)}`;
  if (to) return `Until ${shortDate(to)}`;
  return "Custom";
}

/**
 * Due date filter: one-click presets plus a custom From / To range picked with date pickers.
 * value = { due, dueFrom, dueTo }; onChange receives the same shape.
 */
export function DueFilterDropdown({ options, value, onChange, className = "" }) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(value.dueFrom || "");
  const [to, setTo] = useState(value.dueTo || "");
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    setFrom(value.dueFrom || "");
    setTo(value.dueTo || "");
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const active = Boolean(value.due);
  const summary = !active
    ? "Due"
    : value.due === "custom"
    ? `Due: ${customRangeLabel(value.dueFrom, value.dueTo)}`
    : `Due: ${options.find((o) => o.value === value.due)?.label ?? value.due}`;

  const rangeInvalid = Boolean(from && to && from > to);

  function pickPreset(preset) {
    onChange(value.due === preset ? { due: "", dueFrom: "", dueTo: "" } : { due: preset, dueFrom: "", dueTo: "" });
    setOpen(false);
  }

  function applyRange() {
    if ((!from && !to) || rangeInvalid) return;
    onChange({ due: "custom", dueFrom: from, dueTo: to });
    setOpen(false);
  }

  const dateInput =
    "h-8 w-full rounded-lg border border-line bg-white px-2 text-[12.5px] font-medium text-ink outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500/30";

  return (
    <div ref={ref} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex h-[30px] w-full items-center justify-between gap-1.5 rounded-lg border px-2.5 text-[12.5px] font-semibold shadow-2xs transition ${
          active ? "border-brand-500/60 bg-brand-50 text-brand-900" : "border-line bg-white text-ink hover:border-slate-300"
        }`}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <Calendar size={13} className={`shrink-0 ${active ? "text-brand-700" : "text-ink/55"}`} />
          <span className="truncate max-w-[180px]">{summary}</span>
        </span>
        <ChevronDown size={13} className={`shrink-0 text-ink/50 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="absolute left-0 top-full z-50 mt-1 w-[250px] rounded-xl border border-line bg-white p-1 shadow-xl">
          {options.map((o) => {
            const isOn = value.due === o.value;
            return (
              <button
                key={o.value}
                type="button"
                onClick={() => pickPreset(o.value)}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition ${
                  isOn ? "bg-[#e8f6ec] font-bold text-brand-900" : "font-medium text-ink/80 hover:bg-slate-50"
                }`}
              >
                <span className="truncate">{o.label}</span>
                <span className="flex shrink-0 items-center gap-1.5">
                  {o.count != null && <span className="text-[11px] font-semibold text-ink/50">{o.count}</span>}
                  {isOn && <Check size={13} className="text-brand-700" />}
                </span>
              </button>
            );
          })}

          <div className={`mt-1 border-t border-line/70 px-2.5 pt-2 pb-1.5 ${value.due === "custom" ? "bg-[#f4faf6] rounded-b-lg" : ""}`}>
            <p className="mb-1.5 text-[11.5px] font-bold uppercase tracking-wide text-muted">Pick dates</p>
            <div className="grid grid-cols-2 gap-1.5">
              <label className="text-[11.5px] font-semibold text-ink/70">
                From
                <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className={`mt-0.5 ${dateInput}`} />
              </label>
              <label className="text-[11.5px] font-semibold text-ink/70">
                To
                <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className={`mt-0.5 ${dateInput}`} />
              </label>
            </div>
            {rangeInvalid && <p className="mt-1 text-[11.5px] font-medium text-rose-600">&quot;From&quot; must be on or before &quot;To&quot;.</p>}
            <div className="mt-2 flex items-center justify-between gap-2">
              {value.due === "custom" ? (
                <button
                  type="button"
                  onClick={() => {
                    onChange({ due: "", dueFrom: "", dueTo: "" });
                    setOpen(false);
                  }}
                  className="text-[12px] font-semibold text-muted hover:text-ink"
                >
                  Clear
                </button>
              ) : (
                <span className="text-[11px] text-ink/50">Leave one side empty for an open range</span>
              )}
              <button
                type="button"
                onClick={applyRange}
                disabled={(!from && !to) || rangeInvalid}
                className="shrink-0 rounded-lg bg-brand-700 px-3 py-1 text-[12px] font-bold text-white hover:bg-brand-800 disabled:opacity-40"
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
