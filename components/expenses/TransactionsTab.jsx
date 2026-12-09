"use client";

import { useMemo, useRef, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Camera, Check, ChevronDown, Download, HandCoins, Hourglass, Paperclip, Plus, Receipt, Scale, Search, X } from "lucide-react";
import Avatar from "@/components/ui/Avatar";
import Dropdown from "@/components/ui/Dropdown";
import { useCloseOnOutsideClick } from "@/components/ui/useCloseOnOutsideClick";
import { PAYMENT_MODES, PAYMENT_TYPES, formatDay, formatINR, labelOf } from "./format";
import { Bar, CategoryChip, PayStatusBadge, StatusBadge } from "./ui";

const KIND_OPTIONS = [
  { value: "all", label: "All" },
  { value: "in", label: "Money in (payments)" },
  { value: "out", label: "Money out (expenses)" },
];

// Payments are "verified", expenses "approved": one filter value covers both.
const STATUS_OPTIONS = [
  { value: "all", label: "All" },
  { value: "pending", label: "Waiting for review" },
  { value: "done", label: "Verified / Approved" },
  { value: "rejected", label: "Rejected" },
];

// Rolling windows ending today. Entries dated in the future (e.g. a planned expense) stay visible.
const PERIODS = [
  { value: "week", label: "Weekly", hint: "Last 7 days" },
  { value: "month", label: "Monthly", hint: "Last 30 days" },
  { value: "quarter", label: "3 Months", hint: "Last 3 months" },
  { value: "all", label: "All time", hint: "Everything" },
];

/** The first YYYY-MM-DD date inside the period, or null for all time. */
function periodStart(period) {
  if (period === "all") return null;
  const d = new Date();
  if (period === "week") d.setDate(d.getDate() - 6);
  else if (period === "month") d.setDate(d.getDate() - 29);
  else d.setMonth(d.getMonth() - 3);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Quoted CSV cell. Text starting with = + - @ is prefixed with ' so Excel never runs it as a formula.
const csvCell = (value) => {
  const text = typeof value === "number" ? String(value) : String(value ?? "").replace(/^([=+@\t\r-])/, "'$1");
  return `"${text.replaceAll('"', '""')}"`;
};

/** Payments (money in) and expenses (money out) as one list of rows. */
function toRows(view) {
  const payments = view.payments.map((x) => ({
    key: `in-${x.id}`,
    kind: "in",
    id: x.id,
    date: x.paymentDate,
    projectId: x.projectId,
    status: x.status,
    done: x.status === "verified",
    amount: x.amount,
    byId: x.createdBy,
    byName: x.createdByName,
    hasFile: Boolean(x.proofName),
    search: [x.reference, x.notes, x.receivedByName, labelOf(PAYMENT_TYPES, x.type), labelOf(PAYMENT_MODES, x.mode)],
    raw: x,
  }));
  const expenses = view.expenses.map((e) => ({
    key: `out-${e.id}`,
    kind: "out",
    id: e.id,
    date: e.expenseDate,
    projectId: e.projectId,
    status: e.status,
    done: e.status === "approved",
    amount: e.amount,
    byId: e.createdBy,
    byName: e.createdByName,
    hasFile: Boolean(e.receiptName),
    search: [e.title, e.notes],
    raw: e,
  }));
  return [...payments, ...expenses].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "") || b.id - a.id);
}

function SummaryTile({ label, value, icon: Icon, tone }) {
  return (
    <div className="flex items-center gap-2.5 rounded-xl border border-line bg-white px-3 py-2.5">
      <div className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${tone}`}>
        <Icon size={16} />
      </div>
      <div className="min-w-0">
        <p className="wrap-anywhere text-[15px] font-extrabold leading-tight">{value}</p>
        <p className="text-[11.5px] font-medium text-muted">{label}</p>
      </div>
    </div>
  );
}

/** Admins pick what to record; members can only record a payment (expenses are admin-only). */
function RecordButton({ isAdmin, newPayment, newExpense }) {
  const [open, setOpen] = useState(false);
  const scanInput = useRef(null);
  useCloseOnOutsideClick(open, () => setOpen(false));

  if (!isAdmin) {
    return (
      <button type="button" onClick={() => newPayment()} className="btn-primary">
        <Plus size={16} /> Record payment
      </button>
    );
  }
  return (
    <div className="relative">
      <button type="button" aria-expanded={open} onClick={(e) => (e.stopPropagation(), setOpen((v) => !v))} className="btn-primary">
        <Plus size={16} /> Record <ChevronDown size={15} />
      </button>
      {open && (
        <div className="menu-popover min-w-[230px]">
          <button type="button" onClick={() => (setOpen(false), newPayment())}>
            <HandCoins size={17} /> Payment received
          </button>
          <button type="button" onClick={() => (setOpen(false), newExpense())}>
            <Receipt size={17} /> Expense
          </button>
          <hr />
          <button type="button" onClick={() => (setOpen(false), scanInput.current?.click())}>
            <Camera size={17} /> Scan bill (AI)
          </button>
        </div>
      )}
      <input
        ref={scanInput}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const photo = e.target.files?.[0];
          e.target.value = "";
          if (photo) newExpense(null, photo);
        }}
      />
    </div>
  );
}

/** Projects that still owe money, folded away when not needed. */
function OwingPanel({ view, isAdmin, newPayment, openProject }) {
  const owing = view.projects.filter((p) => p.toCollect > 0).sort((a, b) => b.toCollect - a.toCollect);
  const totalOwing = owing.reduce((sum, p) => sum + p.toCollect, 0);
  const [open, setOpen] = useState(owing.length > 0);

  return (
    <section className="panel p-4 sm:p-5">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full items-center gap-2 text-left">
        <div className="min-w-0 flex-1">
          <p className="eyebrow">Still to collect</p>
          <h3 className="text-[16px] font-bold sm:text-[17px]">
            {owing.length === 0 ? "Every project is fully paid" : `${formatINR(totalOwing)} from ${owing.length} project${owing.length === 1 ? "" : "s"}`}
          </h3>
        </div>
        {owing.length > 0 && <ChevronDown size={19} className={`shrink-0 text-muted transition ${open ? "rotate-180" : ""}`} />}
      </button>
      {open && owing.length > 0 && (
        <ul className="mt-3 grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">
          {owing.map((p) => (
            <li key={p.id} className="rounded-xl border border-l-4 border-red-200 border-l-red-500 p-3">
              <button type="button" onClick={() => openProject(p.id)} className="block w-full text-left">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="wrap-anywhere font-semibold">{p.name}</p>
                    {isAdmin && <p className="wrap-anywhere text-[12px] text-muted">{p.onboardedBy == null ? "Unassigned" : p.onboardedByName ?? "—"}</p>}
                  </div>
                  <PayStatusBadge project={p} />
                </div>
                <div className="mb-1 mt-2.5 flex flex-wrap justify-between gap-x-2 text-[12px]">
                  <span className="text-muted">
                    <span className="whitespace-nowrap">{formatINR(p.paidTotal)}</span> of <span className="whitespace-nowrap">{formatINR(p.dealValue)}</span>
                  </span>
                  <span className="whitespace-nowrap font-bold text-red-600">{formatINR(p.toCollect)} due</span>
                </div>
                <Bar value={p.paidTotal} max={p.dealValue} />
              </button>
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px] text-muted">
                <span>{p.paymentPendingCount > 0 ? `${formatINR(p.paymentPendingAmount)} awaiting verification` : p.deadline ? `Deadline ${formatDay(p.deadline)}` : ""}</span>
                <button type="button" onClick={() => newPayment(p.id)} className="btn-secondary btn-compact h-8 px-2.5 text-[12.5px]">
                  <Plus size={14} /> Payment
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Payments received and expenses spent in one list. Admins verify / approve pending entries right from it.
 * `initialKind` ("in" / "out") pre-filters it, e.g. when an old ?tab=payments link is opened.
 */
export default function TransactionsTab({ ctx, initialKind = "all" }) {
  const { view, isAdmin, run, newPayment, newExpense, openPayment, openExpense, openProject } = ctx;
  const allRows = useMemo(() => toRows(view), [view]);
  const [kind, setKind] = useState(KIND_OPTIONS.some((o) => o.value === initialKind) ? initialKind : "all");
  const [status, setStatus] = useState(isAdmin && allRows.some((r) => r.status === "pending") ? "pending" : "all");
  const [project, setProject] = useState("all");
  const [category, setCategory] = useState("all");
  const [member, setMember] = useState("all");
  const [query, setQuery] = useState("");
  const [period, setPeriod] = useState("all");
  const [busyKey, setBusyKey] = useState(null);

  const projectById = useMemo(() => new Map(view.projects.map((p) => [p.id, p])), [view.projects]);
  const categoryById = useMemo(() => new Map(view.categories.map((c) => [c.id, c])), [view.categories]);

  const submitters = [...new Map(allRows.map((r) => [r.byId, r.byName])).entries()].filter(([id]) => id != null);
  const projectOptions = [{ value: "all", label: "All" }, ...view.projects.map((p) => ({ value: String(p.id), label: p.name }))];
  const categoryOptions = [{ value: "all", label: "All" }, ...view.categories.map((c) => ({ value: String(c.id), label: c.name })), { value: "none", label: "Uncategorised" }];
  const memberOptions = [{ value: "all", label: "Everyone" }, ...submitters.map(([id, name]) => ({ value: String(id), label: name ?? "—" }))];
  // A choice that no longer exists (project, category or member gone) falls back to "all".
  const valid = (options, value) => (options.some((o) => o.value === value) ? value : "all");
  const projectValue = valid(projectOptions, project);
  // Categories belong to expenses only, so that filter applies only while just expenses are shown.
  const categoryValue = kind === "out" ? valid(categoryOptions, category) : "all";
  const memberValue = valid(memberOptions, member);

  const q = query.trim().toLowerCase();
  const from = periodStart(period);
  const rows = allRows.filter(
    (r) =>
      (!from || (r.date ?? "") >= from) &&
      (kind === "all" || r.kind === kind) &&
      (status === "all" || (status === "done" ? r.done : r.status === status)) &&
      (projectValue === "all" || String(r.projectId) === projectValue) &&
      (categoryValue === "all" || String(r.raw.categoryId ?? "none") === categoryValue) &&
      (!isAdmin || memberValue === "all" || String(r.byId) === memberValue) &&
      (!q || [...r.search, projectById.get(r.projectId)?.name, r.byName].some((t) => t?.toLowerCase().includes(q))),
  );

  const moneyIn = rows.reduce((sum, r) => sum + (r.kind === "in" && r.done ? r.amount : 0), 0);
  const moneyOut = rows.reduce((sum, r) => sum + (r.kind === "out" && r.done ? r.amount : 0), 0);
  const pendingCount = rows.filter((r) => r.status === "pending").length;

  async function review(event, row, approve) {
    event.stopPropagation();
    setBusyKey(row.key);
    if (row.kind === "in") await run("/payments", "PATCH", { paymentId: row.id, status: approve ? "verified" : "rejected" });
    else await run("/expenses", "PATCH", { expenseId: row.id, status: approve ? "approved" : "rejected" });
    setBusyKey(null);
  }

  function exportCsv() {
    const header = ["Date", "In / Out", "Project", "Details", "Category / Type", "Mode", "Reference", "Amount (INR)", "Status", "Recorded by", "Received by", "Reviewed by", "Notes"];
    const lines = rows.map((r) => {
      const x = r.raw;
      const cells =
        r.kind === "in"
          ? [x.paymentDate, "In", projectById.get(x.projectId)?.name, "Payment received", labelOf(PAYMENT_TYPES, x.type), labelOf(PAYMENT_MODES, x.mode), x.reference, x.amount, x.status, x.createdByName, x.receivedByName, x.reviewedByName, x.notes]
          : [x.expenseDate, "Out", projectById.get(x.projectId)?.name, x.title, categoryById.get(x.categoryId)?.name, "", "", -x.amount, x.status, x.createdByName, "", x.reviewedByName, x.notes];
      return cells.map(csvCell).join(",");
    });
    const blob = new Blob([`﻿${[header.map(csvCell).join(","), ...lines].join("\r\n")}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${view.folder.name.replace(/[^\w-]+/g, "_")}_transactions.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-3">
      <OwingPanel view={view} isAdmin={isAdmin} newPayment={newPayment} openProject={openProject} />

      <section className="panel overflow-hidden">
        <div className="flex flex-wrap items-center gap-2.5 border-b border-line p-3 sm:p-4">
          <label className="relative min-w-[180px] flex-1 sm:max-w-[260px]">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search title, reference, project…"
              className="h-[44px] w-full rounded-xl border border-line bg-white pl-9 pr-3 text-[14px] outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
            />
          </label>
          <Dropdown label="Type" value={kind} options={KIND_OPTIONS} onChange={setKind} />
          <Dropdown label="Status" value={status} options={STATUS_OPTIONS} onChange={setStatus} />
          <Dropdown label="Project" value={projectValue} options={projectOptions} onChange={setProject} />
          {kind === "out" && <Dropdown label="Category" value={categoryValue} options={categoryOptions} onChange={setCategory} />}
          {isAdmin && <Dropdown label="By" value={memberValue} options={memberOptions} onChange={setMember} />}
          <div className="ml-auto flex gap-2">
            <button type="button" onClick={exportCsv} disabled={!rows.length} className="btn-secondary" title="Download the filtered list as CSV">
              <Download size={16} /> CSV
            </button>
            <RecordButton isAdmin={isAdmin} newPayment={newPayment} newExpense={newExpense} />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 bg-[#fafcfb] px-3 pt-3 sm:px-4 sm:pt-4">
          <div role="tablist" aria-label="Period" className="inline-flex flex-wrap gap-1 rounded-xl border border-line bg-white p-1">
            {PERIODS.map((o) => (
              <button
                key={o.value}
                type="button"
                role="tab"
                aria-selected={period === o.value}
                title={o.hint}
                onClick={() => setPeriod(o.value)}
                className={`rounded-lg px-3 py-1.5 text-[13px] font-semibold transition ${
                  period === o.value ? "bg-[#cdeed4] text-ink" : "text-ink/65 hover:bg-[#f2f8f4] hover:text-ink"
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>
          <span className="text-[12.5px] text-muted">
            {PERIODS.find((o) => o.value === period)?.hint}
            {from ? ` · since ${formatDay(from)}` : ""} · {rows.length} transaction{rows.length === 1 ? "" : "s"}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2 bg-[#fafcfb] p-3 sm:p-4 lg:grid-cols-4">
          <SummaryTile label="Money in (verified)" value={formatINR(moneyIn, true)} icon={ArrowDownLeft} tone="bg-emerald-50 text-emerald-600" />
          <SummaryTile label="Money out (approved)" value={formatINR(moneyOut, true)} icon={ArrowUpRight} tone="bg-red-50 text-red-600" />
          <SummaryTile
            label="Net"
            value={formatINR(moneyIn - moneyOut, true)}
            icon={Scale}
            tone={moneyIn - moneyOut < 0 ? "bg-red-50 text-red-600" : "bg-blue-50 text-blue-600"}
          />
          <SummaryTile label="Waiting for review" value={String(pendingCount)} icon={Hourglass} tone="bg-amber-50 text-amber-600" />
        </div>

        {rows.length === 0 ? (
          <div className="p-4">
            <div className="empty-view">
              {period !== "all" && allRows.length > 0 ? "Nothing in this period. Try a longer one or All time." : "No transactions match these filters."}
            </div>
          </div>
        ) : (
          <div className="custom-scrollbar overflow-x-auto">
            <table className="w-full min-w-[920px] text-left text-[13.5px]">
              <thead className="border-y border-line bg-[#f6faf7] text-[11.5px] font-semibold uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5">Type</th>
                  <th className="px-4 py-2.5">Project</th>
                  <th className="px-4 py-2.5">Details</th>
                  <th className="px-4 py-2.5">By</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                  <th className="px-4 py-2.5">Status</th>
                  {isAdmin && <th className="px-4 py-2.5 text-right">Review</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => {
                  const x = r.raw;
                  const isIn = r.kind === "in";
                  return (
                    <tr key={r.key} onClick={() => (isIn ? openPayment(x) : openExpense(x))} className="cursor-pointer align-top transition hover:bg-[#f6faf7]">
                      <td className="whitespace-nowrap px-4 py-3 text-muted">{formatDay(r.date)}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11.5px] font-bold ring-1 ${
                            isIn ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : "bg-red-50 text-red-700 ring-red-200"
                          }`}
                        >
                          {isIn ? <ArrowDownLeft size={12} /> : <ArrowUpRight size={12} />}
                          {isIn ? "In" : "Out"}
                        </span>
                      </td>
                      <td className="max-w-[200px] px-4 py-3 font-semibold wrap-anywhere">{projectById.get(r.projectId)?.name ?? "—"}</td>
                      <td className="max-w-[300px] px-4 py-3">
                        <span className="flex items-start gap-1.5">
                          <span className="min-w-0 font-semibold wrap-anywhere">{isIn ? `${labelOf(PAYMENT_TYPES, x.type)} payment` : x.title}</span>
                          {r.hasFile && <Paperclip size={13} className="mt-1 shrink-0 text-muted" />}
                        </span>
                        {isIn ? (
                          <p className="mt-0.5 text-[12px] text-muted wrap-anywhere">
                            {labelOf(PAYMENT_MODES, x.mode)}
                            {x.reference ? ` · ${x.reference}` : ""}
                            {x.receivedByName ? ` · received by ${x.receivedByName}` : ""}
                          </p>
                        ) : (
                          <div className="mt-1">
                            <CategoryChip category={categoryById.get(x.categoryId)} />
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className="flex items-center gap-1.5">
                          <Avatar name={r.byName ?? "?"} id={r.byId} size={22} />
                          <span className="max-w-[130px] wrap-anywhere">{r.byName ?? "—"}</span>
                        </span>
                      </td>
                      <td className={`whitespace-nowrap px-4 py-3 text-right font-bold ${isIn ? "text-emerald-700" : "text-red-600"}`}>
                        {isIn ? "+" : "−"}
                        {formatINR(r.amount, true)}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={r.status} />
                      </td>
                      {isAdmin && (
                        <td className="px-4 py-3 text-right">
                          {r.status === "pending" && (
                            <span className="inline-flex gap-1.5">
                              <button
                                type="button"
                                title={isIn ? "Verify" : "Approve"}
                                disabled={busyKey === r.key}
                                onClick={(event) => review(event, r, true)}
                                className="grid h-8 w-8 place-items-center rounded-lg bg-emerald-600 text-white transition hover:bg-emerald-700 disabled:opacity-50"
                              >
                                <Check size={15} />
                              </button>
                              <button
                                type="button"
                                title="Reject"
                                disabled={busyKey === r.key}
                                onClick={(event) => review(event, r, false)}
                                className="grid h-8 w-8 place-items-center rounded-lg border border-red-200 bg-white text-red-600 transition hover:bg-red-50 disabled:opacity-50"
                              >
                                <X size={15} />
                              </button>
                            </span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
