"use client";

import { useMemo, useRef, useState } from "react";
import { Camera, Check, Download, Paperclip, Plus, Search, X } from "lucide-react";
import Avatar from "@/components/ui/Avatar";
import Dropdown from "@/components/ui/Dropdown";
import { formatDay, formatINR } from "./format";
import { CategoryChip, StatusBadge } from "./ui";

const STATUS_OPTIONS = [
  { value: "all", label: "All" },
  { value: "pending", label: "Pending" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
];

// Quoted CSV cell. Text starting with = + - @ is prefixed with ' so Excel never runs it as a formula.
const csvCell = (value) => {
  const text = typeof value === "number" ? String(value) : String(value ?? "").replace(/^([=+@\t\r-])/, "'$1");
  return `"${text.replaceAll('"', '""')}"`;
};

/** Every expense the user may see, with filters. Admins approve or reject pending ones right from the list. */
export default function ExpensesTab({ ctx }) {
  const { view, isAdmin, run, newExpense, openExpense } = ctx;
  const scanInput = useRef(null);
  const [status, setStatus] = useState(isAdmin && view.expenses.some((e) => e.status === "pending") ? "pending" : "all");
  const [project, setProject] = useState("all");
  const [category, setCategory] = useState("all");
  const [member, setMember] = useState("all");
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState(null);

  const projectById = useMemo(() => new Map(view.projects.map((p) => [p.id, p])), [view.projects]);
  const categoryById = useMemo(() => new Map(view.categories.map((c) => [c.id, c])), [view.categories]);

  const submitters = [...new Map(view.expenses.map((e) => [e.createdBy, e.createdByName])).entries()].filter(([id]) => id != null);
  const projectOptions = [{ value: "all", label: "All" }, ...view.projects.map((p) => ({ value: String(p.id), label: p.name }))];
  const categoryOptions = [{ value: "all", label: "All" }, ...view.categories.map((c) => ({ value: String(c.id), label: c.name })), { value: "none", label: "Uncategorised" }];
  const memberOptions = [{ value: "all", label: "Everyone" }, ...submitters.map(([id, name]) => ({ value: String(id), label: name ?? "—" }))];
  // A choice that no longer exists (project or category deleted) falls back to "all".
  const valid = (options, value) => (options.some((o) => o.value === value) ? value : "all");
  const projectValue = valid(projectOptions, project);
  const categoryValue = valid(categoryOptions, category);
  const memberValue = valid(memberOptions, member);

  const q = query.trim().toLowerCase();
  const rows = view.expenses.filter(
    (e) =>
      (status === "all" || e.status === status) &&
      (projectValue === "all" || String(e.projectId) === projectValue) &&
      (categoryValue === "all" || String(e.categoryId ?? "none") === categoryValue) &&
      (!isAdmin || memberValue === "all" || String(e.createdBy) === memberValue) &&
      (!q || [e.title, e.notes, projectById.get(e.projectId)?.name, e.createdByName].some((text) => text?.toLowerCase().includes(q))),
  );
  const total = rows.reduce((sum, e) => sum + e.amount, 0);

  async function review(event, expense, nextStatus) {
    event.stopPropagation();
    setBusyId(expense.id);
    await run("/expenses", "PATCH", { expenseId: expense.id, status: nextStatus });
    setBusyId(null);
  }

  function exportCsv() {
    const header = ["Date", "Project", "Client", "Title", "Category", "Amount (INR)", "Status", "Submitted by", "Reviewed by", "Notes"];
    const lines = rows.map((e) => {
      const p = projectById.get(e.projectId);
      return [e.expenseDate, p?.name, p?.clientName, e.title, categoryById.get(e.categoryId)?.name, e.amount, e.status, e.createdByName, e.reviewedByName, e.notes]
        .map(csvCell)
        .join(",");
    });
    const blob = new Blob([`﻿${[header.map(csvCell).join(","), ...lines].join("\r\n")}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${view.folder.name.replace(/[^\w-]+/g, "_")}_expenses.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="panel overflow-hidden">
      <div className="flex flex-wrap items-center gap-2.5 border-b border-line p-3 sm:p-4">
        <label className="relative min-w-[180px] flex-1 sm:max-w-[260px]">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search expenses…"
            className="h-[44px] w-full rounded-xl border border-line bg-white pl-9 pr-3 text-[14px] outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
          />
        </label>
        <Dropdown label="Status" value={status} options={STATUS_OPTIONS} onChange={setStatus} />
        <Dropdown label="Project" value={projectValue} options={projectOptions} onChange={setProject} />
        <Dropdown label="Category" value={categoryValue} options={categoryOptions} onChange={setCategory} />
        {isAdmin && <Dropdown label="By" value={memberValue} options={memberOptions} onChange={setMember} />}
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={exportCsv} disabled={!rows.length} className="btn-secondary" title="Download the filtered list as CSV">
            <Download size={16} /> CSV
          </button>
          <button type="button" onClick={() => scanInput.current?.click()} className="btn-secondary" title="Add an expense from a bill photo (AI)">
            <Camera size={16} /> Scan bill
          </button>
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
          <button type="button" onClick={() => newExpense()} className="btn-primary">
            <Plus size={16} /> Add expense
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between bg-[#fafcfb] px-4 py-2.5 text-[13px] text-muted">
        <span>
          {rows.length} expense{rows.length === 1 ? "" : "s"}
        </span>
        <span>
          Total <strong className="text-ink">{formatINR(total, true)}</strong>
        </span>
      </div>

      {rows.length === 0 ? (
        <div className="p-4">
          <div className="empty-view">No expenses match these filters.</div>
        </div>
      ) : (
        <div className="custom-scrollbar overflow-x-auto">
          <table className="w-full min-w-[820px] text-left text-[13.5px]">
            <thead className="border-y border-line bg-[#f6faf7] text-[11.5px] font-semibold uppercase tracking-wider text-muted">
              <tr>
                <th className="px-4 py-2.5">Date</th>
                <th className="px-4 py-2.5">Expense</th>
                <th className="px-4 py-2.5">Project</th>
                <th className="px-4 py-2.5">Category</th>
                <th className="px-4 py-2.5">By</th>
                <th className="px-4 py-2.5 text-right">Amount</th>
                <th className="px-4 py-2.5">Status</th>
                {isAdmin && <th className="px-4 py-2.5 text-right">Review</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((e) => (
                <tr key={e.id} onClick={() => openExpense(e)} className="cursor-pointer transition hover:bg-[#f6faf7]">
                  <td className="whitespace-nowrap px-4 py-3 text-muted">{formatDay(e.expenseDate)}</td>
                  <td className="max-w-[240px] px-4 py-3">
                    <span className="flex items-center gap-1.5 font-semibold">
                      <span className="truncate">{e.title}</span>
                      {e.receiptName && <Paperclip size={13} className="shrink-0 text-muted" />}
                    </span>
                  </td>
                  <td className="max-w-[180px] truncate px-4 py-3">{projectById.get(e.projectId)?.name}</td>
                  <td className="max-w-[170px] px-4 py-3">
                    <CategoryChip category={categoryById.get(e.categoryId)} />
                  </td>
                  <td className="px-4 py-3">
                    <span className="flex items-center gap-1.5">
                      <Avatar name={e.createdByName ?? "?"} id={e.createdBy} size={22} />
                      <span className="max-w-[110px] truncate">{e.createdByName}</span>
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-bold">{formatINR(e.amount, true)}</td>
                  <td className="px-4 py-3">
                    <StatusBadge status={e.status} />
                  </td>
                  {isAdmin && (
                    <td className="px-4 py-3 text-right">
                      {e.status === "pending" && (
                        <span className="inline-flex gap-1.5">
                          <button
                            type="button"
                            title="Approve"
                            disabled={busyId === e.id}
                            onClick={(event) => review(event, e, "approved")}
                            className="grid h-8 w-8 place-items-center rounded-lg bg-emerald-600 text-white transition hover:bg-emerald-700 disabled:opacity-50"
                          >
                            <Check size={15} />
                          </button>
                          <button
                            type="button"
                            title="Reject"
                            disabled={busyId === e.id}
                            onClick={(event) => review(event, e, "rejected")}
                            className="grid h-8 w-8 place-items-center rounded-lg border border-red-200 bg-white text-red-600 transition hover:bg-red-50 disabled:opacity-50"
                          >
                            <X size={15} />
                          </button>
                        </span>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
