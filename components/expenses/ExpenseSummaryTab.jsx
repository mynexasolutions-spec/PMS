"use client";

import { useMemo } from "react";
import { useApp } from "@/components/AppProvider";
import Avatar from "@/components/ui/Avatar";
import { formatINR } from "./format";
import { Bar, PayStatusBadge } from "./ui";

const monthLabel = new Intl.DateTimeFormat("en-IN", { month: "short", year: "2-digit" });

/** Where the money came from and went: collections, spend by category, month by month, by project and (for admins) by member. */
export default function ExpenseSummaryTab({ ctx }) {
  const { view, isAdmin, openProject } = ctx;
  const { todayDate } = useApp();
  const approved = useMemo(() => view.expenses.filter((e) => e.status === "approved"), [view.expenses]);
  // Refunded money of a cancelled deal never stayed with us, so it isn't counted as collected.
  const counted = useMemo(() => {
    const refunded = new Set(view.projects.filter((p) => p.cancelOutcome === "refunded").map((p) => p.id));
    return view.payments.filter((x) => x.status === "verified" && !refunded.has(x.projectId));
  }, [view.payments, view.projects]);

  const sum = (key) => view.projects.reduce((total, p) => total + p[key], 0);
  const received = sum("received");
  const toCollect = sum("toCollect");
  const spent = sum("spent");
  const bookedProfit = sum("bookedProfit");
  const thisMonth = (todayDate ?? "").slice(0, 7);
  const collectedThisMonth = counted.filter((x) => x.paymentDate.startsWith(thisMonth)).reduce((total, x) => total + x.amount, 0);

  const byCategory = useMemo(() => {
    const totals = new Map();
    for (const e of approved) totals.set(e.categoryId ?? null, (totals.get(e.categoryId ?? null) ?? 0) + e.amount);
    return [...totals.entries()]
      .map(([id, amount]) => {
        const category = view.categories.find((c) => c.id === id);
        return { id, name: category?.name ?? "Uncategorised", color: category?.color ?? "#94a3b8", amount };
      })
      .sort((a, b) => b.amount - a.amount);
  }, [approved, view.categories]);

  const byMonth = useMemo(() => {
    const months = new Map();
    const row = (key) => months.get(key) ?? { in: 0, out: 0 };
    for (const x of counted) months.set(x.paymentDate.slice(0, 7), { ...row(x.paymentDate.slice(0, 7)), in: row(x.paymentDate.slice(0, 7)).in + x.amount });
    for (const e of approved) months.set(e.expenseDate.slice(0, 7), { ...row(e.expenseDate.slice(0, 7)), out: row(e.expenseDate.slice(0, 7)).out + e.amount });
    return [...months.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-12);
  }, [counted, approved]);

  const byMember = useMemo(() => {
    const rows = new Map();
    for (const p of view.projects) {
      const row = rows.get(p.onboardedBy) ?? { id: p.onboardedBy, name: p.onboardedByName ?? "—", projects: 0, amount: 0, received: 0, toCollect: 0, spent: 0 };
      row.projects += 1;
      row.amount += p.cancelledAt ? 0 : p.dealValue;
      row.received += p.received;
      row.toCollect += p.toCollect;
      row.spent += p.spent;
      rows.set(p.onboardedBy, row);
    }
    return [...rows.values()].sort((a, b) => b.amount - a.amount);
  }, [view.projects]);

  const totalSpent = byCategory.reduce((total, c) => total + c.amount, 0);
  const maxMonth = Math.max(0, ...byMonth.flatMap(([, m]) => [m.in, m.out]));
  const projects = [...view.projects].sort((a, b) => b.toCollect - a.toCollect || b.dealValue - a.dealValue);

  return (
    <div className="grid gap-3 xl:grid-cols-2">
      <section className="panel p-4 sm:p-5 xl:col-span-2">
        <p className="eyebrow">Collections</p>
        <div className="mt-3 grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-6">
          <Stat label="Received" value={formatINR(received)} tone="text-emerald-700" />
          <Stat label="Collected this month" value={formatINR(collectedThisMonth)} tone="text-emerald-700" />
          <Stat label="Still to collect" value={formatINR(toCollect)} tone="text-blue-700" />
          <Stat label="Spent (approved)" value={formatINR(spent)} />
          <Stat label="Profit in hand" hint="Received − spent" value={formatINR(received - spent)} tone={received - spent < 0 ? "text-red-600" : "text-brand-800"} />
          <Stat label="Profit when fully paid" hint="Project amounts − spent" value={formatINR(bookedProfit)} tone={bookedProfit < 0 ? "text-red-600" : "text-brand-800"} />
        </div>
      </section>

      <section className="panel p-4 sm:p-5">
        <p className="eyebrow">By month</p>
        <h3 className="flex flex-wrap items-center gap-3 text-[17px] font-bold">
          Received vs spent
          <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-muted">
            <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" /> Received
            <span className="ml-2 h-2.5 w-2.5 rounded-sm bg-amber-500" /> Spent
          </span>
        </h3>
        {byMonth.length === 0 ? (
          <div className="empty-view mt-3">Nothing to chart yet.</div>
        ) : (
          <div className="mt-4 flex h-[190px] items-end gap-2">
            {byMonth.map(([month, m]) => (
              <div key={month} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5" title={`${month}: received ${formatINR(m.in)}, spent ${formatINR(m.out)}`}>
                <div className="flex w-full max-w-[52px] items-end justify-center gap-1">
                  {[
                    [m.in, "bg-emerald-500"],
                    [m.out, "bg-amber-500"],
                  ].map(([amount, color], i) => (
                    <div key={i} className={`w-1/2 rounded-t-md ${color}`} style={{ height: `${maxMonth ? Math.max(3, (amount / maxMonth) * 150) : 3}px` }} />
                  ))}
                </div>
                <span className="text-[11px] text-muted">{monthLabel.format(new Date(`${month}-01T00:00:00`))}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="panel p-4 sm:p-5">
        <p className="eyebrow">Spend by category</p>
        <h3 className="text-[17px] font-bold">Approved spend · {formatINR(totalSpent)}</h3>
        {byCategory.length === 0 ? (
          <div className="empty-view mt-3">No approved expenses yet.</div>
        ) : (
          <ul className="mt-3 space-y-3">
            {byCategory.map((c) => (
              <li key={c.id ?? "none"}>
                <div className="mb-1 flex items-center gap-2 text-[13.5px]">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: c.color }} />
                  <span className="truncate font-medium">{c.name}</span>
                  <span className="ml-auto shrink-0 font-semibold">{formatINR(c.amount)}</span>
                  <span className="w-10 shrink-0 text-right text-[12px] text-muted">{totalSpent ? Math.round((c.amount / totalSpent) * 100) : 0}%</span>
                </div>
                <Bar value={c.amount} max={totalSpent} color={c.color} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel overflow-hidden xl:col-span-2">
        <div className="p-4 pb-3 sm:p-5 sm:pb-3">
          <p className="eyebrow">By project</p>
          <h3 className="text-[17px] font-bold">Amount, collections, spend and profit</h3>
        </div>
        {projects.length === 0 ? (
          <div className="px-4 pb-4">
            <div className="empty-view">No projects yet.</div>
          </div>
        ) : (
          <div className="custom-scrollbar overflow-x-auto">
            <table className="w-full min-w-[960px] text-left text-[13.5px]">
              <thead className="border-y border-line bg-[#f6faf7] text-[11.5px] font-semibold uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-4 py-2.5">Project</th>
                  {isAdmin && <th className="px-4 py-2.5">Onboarded by</th>}
                  <th className="px-4 py-2.5">Payment</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                  <th className="px-4 py-2.5 text-right">Received</th>
                  <th className="px-4 py-2.5 text-right">To collect</th>
                  <th className="px-4 py-2.5 text-right">Spent</th>
                  <th className="px-4 py-2.5 text-right">In hand</th>
                  <th className="px-4 py-2.5 text-right">When fully paid</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {projects.map((p) => (
                  <tr key={p.id} onClick={() => openProject(p.id)} className="cursor-pointer transition hover:bg-[#f6faf7]">
                    <td className="max-w-[220px] px-4 py-3">
                      <p className="truncate font-semibold">{p.name}</p>
                      {p.clientName && <p className="truncate text-[12px] text-muted">{p.clientName}</p>}
                    </td>
                    {isAdmin && <td className="max-w-[160px] truncate px-4 py-3">{p.onboardedByName}</td>}
                    <td className="px-4 py-3">
                      <PayStatusBadge project={p} />
                    </td>
                    <td className="px-4 py-3 text-right">{formatINR(p.dealValue)}</td>
                    <td className="px-4 py-3 text-right text-emerald-700">{formatINR(p.received)}</td>
                    <td className="px-4 py-3 text-right font-semibold text-blue-700">{p.toCollect ? formatINR(p.toCollect) : "—"}</td>
                    <td className={`px-4 py-3 text-right ${p.budget && p.spent > p.budget ? "font-semibold text-red-600" : ""}`}>{formatINR(p.spent)}</td>
                    <td className={`px-4 py-3 text-right font-bold ${p.cashProfit < 0 ? "text-red-600" : "text-brand-800"}`}>{formatINR(p.cashProfit)}</td>
                    <td className={`px-4 py-3 text-right ${p.bookedProfit < 0 ? "text-red-600" : "text-muted"}`}>{formatINR(p.bookedProfit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {isAdmin && byMember.length > 0 && (
        <section className="panel p-4 sm:p-5 xl:col-span-2">
          <p className="eyebrow">By member</p>
          <h3 className="text-[17px] font-bold">Who brought in what, and what's still due</h3>
          <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {byMember.map((m) => (
              <div key={m.id ?? "none"} className="flex items-center gap-3 rounded-xl border border-line p-3">
                <Avatar name={m.name} id={m.id} size={38} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{m.name}</p>
                  <p className="text-[12.5px] text-muted">
                    {m.projects} project{m.projects === 1 ? "" : "s"} · {formatINR(m.amount)}
                  </p>
                  <p className="text-[12.5px] text-muted">
                    Received <span className="font-semibold text-emerald-700">{formatINR(m.received)}</span> · Due{" "}
                    <span className="font-semibold text-blue-700">{formatINR(m.toCollect)}</span>
                  </p>
                  <p className="text-[12.5px] text-muted">
                    Spent {formatINR(m.spent)} · In hand{" "}
                    <span className={m.received - m.spent < 0 ? "font-semibold text-red-600" : "font-semibold text-brand-800"}>{formatINR(m.received - m.spent)}</span>
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function Stat({ label, value, hint, tone = "text-ink" }) {
  return (
    <div className="rounded-xl bg-[#f6faf7] px-3 py-2.5 ring-1 ring-line/70" title={hint}>
      <p className={`truncate text-[17px] font-extrabold ${tone}`}>{value}</p>
      <p className="truncate text-[11px] font-semibold uppercase tracking-wider text-muted">{label}</p>
    </div>
  );
}
