"use client";

import { useMemo, useState } from "react";
import { Check, Download, Paperclip, Plus, Search, X } from "lucide-react";
import Avatar from "@/components/ui/Avatar";
import Dropdown from "@/components/ui/Dropdown";
import { PAYMENT_MODES, PAYMENT_TYPES, formatDay, formatINR, labelOf } from "./format";
import { Bar, PayStatusBadge, StatusBadge } from "./ui";

const STATUS_OPTIONS = [
  { value: "all", label: "All" },
  { value: "pending", label: "Waiting for verification" },
  { value: "verified", label: "Verified" },
  { value: "rejected", label: "Rejected" },
];

// Quoted CSV cell. Text starting with = + - @ is prefixed with ' so Excel never runs it as a formula.
const csvCell = (value) => {
  const text = typeof value === "number" ? String(value) : String(value ?? "").replace(/^([=+@\t\r-])/, "'$1");
  return `"${text.replaceAll('"', '""')}"`;
};

/** What each client still owes, and every payment received, with verification for admins. */
export default function PaymentsTab({ ctx }) {
  const { view, isAdmin, run, newPayment, openPayment, openProject } = ctx;
  const [status, setStatus] = useState(isAdmin && view.payments.some((x) => x.status === "pending") ? "pending" : "all");
  const [project, setProject] = useState("all");
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState(null);

  const projectById = useMemo(() => new Map(view.projects.map((p) => [p.id, p])), [view.projects]);
  const owing = view.projects.filter((p) => p.toCollect > 0).sort((a, b) => b.toCollect - a.toCollect);
  const totalOwing = owing.reduce((sum, p) => sum + p.toCollect, 0);

  const projectOptions = [{ value: "all", label: "All" }, ...view.projects.map((p) => ({ value: String(p.id), label: p.name }))];
  // A project that was deleted while selected falls back to "all".
  const projectValue = projectOptions.some((o) => o.value === project) ? project : "all";

  const q = query.trim().toLowerCase();
  const rows = view.payments.filter(
    (x) =>
      (status === "all" || x.status === status) &&
      (projectValue === "all" || String(x.projectId) === projectValue) &&
      (!q || [x.reference, x.notes, projectById.get(x.projectId)?.name, projectById.get(x.projectId)?.clientName, x.createdByName].some((t) => t?.toLowerCase().includes(q))),
  );
  const total = rows.reduce((sum, x) => sum + x.amount, 0);

  async function review(event, payment, next) {
    event.stopPropagation();
    setBusyId(payment.id);
    await run("/payments", "PATCH", { paymentId: payment.id, status: next });
    setBusyId(null);
  }

  function exportCsv() {
    const header = ["Date", "Project", "Client", "Amount (INR)", "Type", "Mode", "Reference", "Status", "Recorded by", "Verified by", "Notes"];
    const lines = rows.map((x) => {
      const p = projectById.get(x.projectId);
      return [x.paymentDate, p?.name, p?.clientName, x.amount, labelOf(PAYMENT_TYPES, x.type), labelOf(PAYMENT_MODES, x.mode), x.reference, x.status, x.createdByName, x.reviewedByName, x.notes]
        .map(csvCell)
        .join(",");
    });
    const blob = new Blob([`﻿${[header.map(csvCell).join(","), ...lines].join("\r\n")}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${view.folder.name.replace(/[^\w-]+/g, "_")}_payments.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-3">
      <section className="panel p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <div>
            <p className="eyebrow">Pending payments</p>
            <h3 className="text-[17px] font-bold">
              {formatINR(totalOwing)} still to collect from {owing.length} project{owing.length === 1 ? "" : "s"}
            </h3>
          </div>
          <button type="button" onClick={() => newPayment()} className="btn-primary ml-auto">
            <Plus size={16} /> Record payment
          </button>
        </div>
        {owing.length === 0 ? (
          <div className="empty-view mt-3">Nothing pending: every project is fully paid.</div>
        ) : (
          <ul className="mt-3 grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">
            {owing.map((p) => (
              <li key={p.id} className="rounded-xl border border-line p-3">
                <button type="button" onClick={() => openProject(p.id)} className="block w-full text-left">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{p.name}</p>
                      <p className="truncate text-[12px] text-muted">{[p.clientName, isAdmin ? p.onboardedByName : null].filter(Boolean).join(" · ") || "—"}</p>
                    </div>
                    <PayStatusBadge project={p} />
                  </div>
                  <div className="mb-1 mt-2.5 flex justify-between text-[12px]">
                    <span className="text-muted">
                      {formatINR(p.paidTotal)} of {formatINR(p.dealValue)}
                    </span>
                    <span className="font-bold text-blue-700">{formatINR(p.toCollect)} due</span>
                  </div>
                  <Bar value={p.paidTotal} max={p.dealValue} />
                </button>
                <div className="mt-2.5 flex items-center justify-between gap-2 text-[12px] text-muted">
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

      <section className="panel overflow-hidden">
        <div className="flex flex-wrap items-center gap-2.5 border-b border-line p-3 sm:p-4">
          <p className="mr-1 text-[15px] font-bold">Payment history</p>
          <label className="relative min-w-[180px] flex-1 sm:max-w-[260px]">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search reference, client…"
              className="h-[44px] w-full rounded-xl border border-line bg-white pl-9 pr-3 text-[14px] outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
            />
          </label>
          <Dropdown label="Status" value={status} options={STATUS_OPTIONS} onChange={setStatus} />
          <Dropdown label="Project" value={projectValue} options={projectOptions} onChange={setProject} />
          <button type="button" onClick={exportCsv} disabled={!rows.length} className="btn-secondary ml-auto" title="Download the filtered list as CSV">
            <Download size={16} /> CSV
          </button>
        </div>
        <div className="flex items-center justify-between bg-[#fafcfb] px-4 py-2.5 text-[13px] text-muted">
          <span>
            {rows.length} payment{rows.length === 1 ? "" : "s"}
          </span>
          <span>
            Total <strong className="text-ink">{formatINR(total, true)}</strong>
          </span>
        </div>
        {rows.length === 0 ? (
          <div className="p-4">
            <div className="empty-view">No payments match these filters.</div>
          </div>
        ) : (
          <div className="custom-scrollbar overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-[13.5px]">
              <thead className="border-y border-line bg-[#f6faf7] text-[11.5px] font-semibold uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5">Project</th>
                  <th className="px-4 py-2.5">Type</th>
                  <th className="px-4 py-2.5">Mode · Ref</th>
                  <th className="px-4 py-2.5">Recorded by</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                  <th className="px-4 py-2.5">Status</th>
                  {isAdmin && <th className="px-4 py-2.5 text-right">Verify</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((x) => {
                  const p = projectById.get(x.projectId);
                  return (
                    <tr key={x.id} onClick={() => openPayment(x)} className="cursor-pointer transition hover:bg-[#f6faf7]">
                      <td className="whitespace-nowrap px-4 py-3 text-muted">{formatDay(x.paymentDate)}</td>
                      <td className="max-w-[220px] px-4 py-3">
                        <p className="truncate font-semibold">{p?.name}</p>
                        {p?.clientName && <p className="truncate text-[12px] text-muted">{p.clientName}</p>}
                      </td>
                      <td className="px-4 py-3">{labelOf(PAYMENT_TYPES, x.type)}</td>
                      <td className="max-w-[200px] px-4 py-3">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate">
                            {labelOf(PAYMENT_MODES, x.mode)}
                            {x.reference ? ` · ${x.reference}` : ""}
                          </span>
                          {x.proofName && <Paperclip size={13} className="shrink-0 text-muted" />}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className="flex items-center gap-1.5">
                          <Avatar name={x.createdByName ?? "?"} id={x.createdBy} size={22} />
                          <span className="max-w-[110px] truncate">{x.createdByName}</span>
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-bold text-emerald-700">{formatINR(x.amount, true)}</td>
                      <td className="px-4 py-3">
                        <StatusBadge status={x.status} />
                      </td>
                      {isAdmin && (
                        <td className="px-4 py-3 text-right">
                          {x.status === "pending" && (
                            <span className="inline-flex gap-1.5">
                              <button
                                type="button"
                                title="Verify"
                                disabled={busyId === x.id}
                                onClick={(event) => review(event, x, "verified")}
                                className="grid h-8 w-8 place-items-center rounded-lg bg-emerald-600 text-white transition hover:bg-emerald-700 disabled:opacity-50"
                              >
                                <Check size={15} />
                              </button>
                              <button
                                type="button"
                                title="Reject"
                                disabled={busyId === x.id}
                                onClick={(event) => review(event, x, "rejected")}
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
