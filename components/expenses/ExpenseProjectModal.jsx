"use client";

import { useState } from "react";
import { Ban, Briefcase, Paperclip, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import Modal from "@/components/ui/Modal";
import { PAYMENT_MODES, PAYMENT_TYPES, formatDay, formatINR, labelOf } from "./format";
import { ActivityList, ActivityProgress, activitiesOf } from "./ExpenseActivities";
import { Bar, CategoryChip, PayStatusBadge, StatusBadge } from "./ui";

/** Add a project someone onboarded (optionally with the token received), or open one: details, money, payments and expenses. */
export default function ExpenseProjectModal({ ctx, projectId = null, columnId = null, defaults = null, onClose }) {
  const { view, isAdmin, currentUser, run, newExpense, openExpense, newPayment, openPayment } = ctx;
  const { todayDate } = useApp();
  const project = projectId ? view.projects.find((p) => p.id === projectId) : null;
  const members = view.members.filter((m) => m.status === "accepted");

  const [form, setForm] = useState(() => ({
    name: project?.name ?? "",
    clientName: project?.clientName ?? "",
    details: project?.details ?? "",
    dealValue: project?.dealValue ? String(project.dealValue) : "",
    budget: project?.budget ? String(project.budget) : "",
    startDate: project?.startDate ?? defaults?.startDate ?? "",
    deadline: project?.deadline ?? "",
    columnId: String(project?.columnId ?? columnId ?? view.columns[0]?.id ?? ""),
    onboardedBy: project ? String(project.onboardedBy ?? "") : String(currentUser.id),
  }));
  // Mode and reference are not asked at onboarding: the token is recorded as "other" and can be edited later.
  const [token, setToken] = useState({ tokenAmount: "", tokenDate: todayDate ?? "", tokenMode: "other", tokenReceivedBy: String(currentUser.id) });
  const [hasToken, setHasToken] = useState(false);
  const [stageBeforeToken, setStageBeforeToken] = useState(null);
  // A project whose client paid a token is onboarded: ticking the box moves it to that stage, unticking puts it back.
  const onboardedColumn = view.columns.find((c) => c.name.trim().toLowerCase() === "onboarded");
  function toggleToken(checked) {
    setHasToken(checked);
    if (!onboardedColumn) return;
    if (checked) {
      setStageBeforeToken(form.columnId);
      setForm((current) => ({ ...current, columnId: String(onboardedColumn.id) }));
    } else if (stageBeforeToken !== null) {
      setForm((current) => ({ ...current, columnId: stageBeforeToken }));
      setStageBeforeToken(null);
    }
  }
  const [panel, setPanel] = useState(() => (project && activitiesOf(view, project.id).length ? "activities" : "payments"));
  const [saving, setSaving] = useState(false);
  const set = (key) => (e) => setForm((current) => ({ ...current, [key]: e.target.value }));
  const setTok = (key) => (e) => setToken((current) => ({ ...current, [key]: e.target.value }));

  // Money checks (the server checks too): a token can't exceed the total amount, and the total can't drop below what is already logged.
  const total = Number(form.dealValue) || 0;
  const tokenOverTotal = !project && hasToken && total > 0 && Number(token.tokenAmount) > total;
  const logged = project ? view.payments.filter((x) => x.projectId === project.id && x.status !== "rejected").reduce((sum, x) => sum + x.amount, 0) : 0;
  const totalBelowLogged = Boolean(project) && total > 0 && logged > total + 0.005;

  if (projectId && !project) return null; // deleted meanwhile

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    const body = { ...form, columnId: Number(form.columnId) };
    if (isAdmin) body.onboardedBy = form.onboardedBy ? Number(form.onboardedBy) : null;
    else delete body.onboardedBy;
    const ok = project
      ? await run("/projects", "PATCH", { projectId: project.id, ...body })
      : await run("/projects", "POST", { ...body, ...(hasToken && token.tokenAmount ? token : {}) });
    setSaving(false);
    if (ok && !project) onClose();
  }

  const expenses = project ? view.expenses.filter((e) => e.projectId === project.id) : [];
  const payments = project ? view.payments.filter((x) => x.projectId === project.id) : [];
  const categoryById = new Map(view.categories.map((c) => [c.id, c]));

  const footer = (
    <div className="flex flex-wrap items-center gap-2">
      {project && isAdmin && <DangerActions project={project} run={run} onDeleted={onClose} />}
      <div className="ml-auto flex gap-2">
        <button type="button" onClick={onClose} className="btn-secondary btn-compact">
          {project ? "Close" : "Cancel"}
        </button>
        <button type="submit" form="expense-project-form" disabled={saving || !form.name.trim() || tokenOverTotal || totalBelowLogged} className="btn-primary btn-compact">
          {saving ? "Saving…" : project ? "Save changes" : "Add project"}
        </button>
      </div>
    </div>
  );

  return (
    <Modal
      compact
      title={project ? project.name : "New project"}
      subtitle={
        project ? (
          <span className="inline-flex flex-wrap items-center gap-2">
            Onboarded by {project.onboardedBy == null ? "Unassigned" : (project.onboardedByName ?? "—")} <PayStatusBadge project={project} />
          </span>
        ) : null
      }
      icon={<Briefcase size={22} />}
      onClose={onClose}
      size="extraWide"
      footer={footer}
      panelClassName="wide-type min-[1536px]:max-w-[1000px] min-[1920px]:max-w-[1120px] min-[2560px]:max-w-[1320px]"
    >
      <div className={project ? "grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]" : ""}>
        {/* A size container: fields sit 2–4 to a row when there is room (new project), fewer in the narrower edit column. */}
        <form id="expense-project-form" onSubmit={submit} className="@container space-y-3">
          <label className="field">
            Project name
            <input required autoFocus={!project} maxLength={80} value={form.name} onChange={set("name")} placeholder="e.g. Website revamp" />
          </label>
          <div className="grid grid-cols-2 gap-3 @min-[640px]:grid-cols-3">
            <label className="field col-span-2 @min-[640px]:col-span-1">
              Total amount (₹)
              <input type="number" min="0" step="0.01" inputMode="decimal" value={form.dealValue} onChange={set("dealValue")} placeholder="Total client pays" />
            </label>
            <label className="field">
              Start date
              <input type="date" value={form.startDate} onChange={set("startDate")} />
            </label>
            <label className="field">
              Deadline
              <input type="date" min={form.startDate || undefined} value={form.deadline} onChange={set("deadline")} />
            </label>
          </div>
          {totalBelowLogged && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-[12.5px] font-medium text-red-700 ring-1 ring-red-200">
              Total amount can&apos;t be less than the {formatINR(logged)} already received for this project.
            </p>
          )}
          <div className={`grid gap-3 ${isAdmin ? "grid-cols-2" : ""}`}>
            <label className="field">
              Stage
              <select value={form.columnId} onChange={set("columnId")}>
                {view.columns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            {isAdmin && (
              <label className="field">
                Onboarded by
                <select value={form.onboardedBy} onChange={set("onboardedBy")}>
                  <option value="">Unassigned</option>
                  {members.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.name}
                      {m.userId === currentUser.id ? " (you)" : ""}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          {!project && (
            <div className="rounded-xl border border-line bg-[#fafcfb] px-3 py-2.5">
              <label className="flex cursor-pointer items-center gap-2.5 text-[14px] font-medium text-ink/85">
                <input type="checkbox" checked={hasToken} onChange={(e) => toggleToken(e.target.checked)} className="h-4 w-4 accent-[#1b7a40]" />
                Client paid a token?
                {hasToken && !isAdmin && <span className="text-[12px] font-normal text-muted">(an admin verifies it)</span>}
              </label>
              {hasToken && (
                <div className="mt-2.5 grid grid-cols-2 gap-3 @min-[640px]:grid-cols-3">
                  <label className="field">
                    Token (₹)
                    <input type="number" required min="0.01" step="0.01" inputMode="decimal" value={token.tokenAmount} onChange={setTok("tokenAmount")} aria-invalid={tokenOverTotal} className={tokenOverTotal ? "border-red-400! focus:ring-red-200!" : ""} />
                  </label>
                  <label className="field">
                    Date received
                    <input type="date" required value={token.tokenDate} onChange={setTok("tokenDate")} />
                  </label>
                  <label className="field col-span-2 @min-[640px]:col-span-1">
                    Received by
                    <select value={token.tokenReceivedBy} onChange={setTok("tokenReceivedBy")}>
                      <option value="">Not set</option>
                      {members.map((m) => (
                        <option key={m.userId} value={m.userId}>
                          {m.name}
                          {m.userId === currentUser.id ? " (you)" : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
              {tokenOverTotal && (
                <p role="alert" className="mt-2 text-[12.5px] font-medium text-red-700">
                  Token can&apos;t be more than the total amount ({formatINR(total)}).
                </p>
              )}
            </div>
          )}

          <label className="field">
            Project details
            <textarea
              rows={2}
              maxLength={4000}
              value={form.details}
              onChange={set("details")}
              placeholder="Scope, contacts, terms, anything useful…"
              className="max-h-48 min-h-[4.25rem] [field-sizing:content]"
            />
          </label>
        </form>

        {project && (
          <div className="space-y-3">
            {project.cancelledAt && (
              <p className="rounded-lg bg-red-50 px-3 py-2 text-[12.5px] font-medium text-red-800 ring-1 ring-red-200">
                Deal cancelled on {formatDay(project.cancelledAt)}.{" "}
                {project.cancelOutcome === "refunded"
                  ? "The money received was refunded, so it isn't counted."
                  : `The ${formatINR(project.paidTotal)} received was kept and still counts.`}
              </p>
            )}
            <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
              <Figure label="Total amount" value={formatINR(project.dealValue)} />
              <Figure label="Received" value={formatINR(project.received)} tone="text-emerald-700" />
              <Figure label="To collect" value={formatINR(project.toCollect)} tone="text-blue-700" />
              <Figure label="Spent" value={formatINR(project.spent)} />
            </div>
            {!project.cancelledAt && project.dealValue > 0 && (
              <div>
                <div className="mb-1 flex justify-between text-[12px] text-muted">
                  <span>Collected</span>
                  <span>{Math.min(100, Math.round((project.paidTotal / project.dealValue) * 100))}%</span>
                </div>
                <Bar value={project.paidTotal} max={project.dealValue} />
              </div>
            )}
            <div className="grid grid-cols-2 gap-2 text-center">
              <Figure label="Profit in hand (received − spent)" value={formatINR(project.cashProfit)} tone={project.cashProfit < 0 ? "text-red-600" : "text-brand-800"} />
              <Figure label="Profit when fully paid" value={formatINR(project.bookedProfit)} tone={project.bookedProfit < 0 ? "text-red-600" : "text-brand-800"} />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div role="tablist" className="flex gap-1 rounded-xl bg-[#f2f6f3] p-1">
                {[
                  ["activities", `Activities (${project.activityCount})`],
                  ["payments", `Payments (${payments.length})`],
                  ["expenses", `Expenses (${expenses.length})`],
                ].map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={panel === id}
                    onClick={() => setPanel(id)}
                    className={`rounded-lg px-3 py-1.5 text-[13px] font-semibold transition ${panel === id ? "bg-white text-ink shadow-xs" : "text-ink/60 hover:text-ink"}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {panel === "activities" ? (
                project.activityCount > 0 && (
                  <span className="ml-auto flex w-[140px] items-center">
                    <ActivityProgress done={project.activityDone} total={project.activityCount} />
                  </span>
                )
              ) : panel === "payments" ? (
                !project.cancelledAt && (
                  <button type="button" onClick={() => newPayment(project.id)} className="btn-primary btn-compact ml-auto">
                    <Plus size={15} /> Record payment
                  </button>
                )
              ) : (
                isAdmin && (
                  <button type="button" onClick={() => newExpense(project.id)} className="btn-primary btn-compact ml-auto">
                    <Plus size={15} /> Add expense
                  </button>
                )
              )}
            </div>

            {panel === "activities" ? (
              <div className="custom-scrollbar max-h-[340px] overflow-y-auto pr-0.5">
                <ActivityList ctx={ctx} project={project} />
              </div>
            ) : panel === "payments" ? (
              <>
                {project.paymentPendingCount > 0 && (
                  <p className="rounded-lg bg-amber-50 px-3 py-2 text-[12.5px] font-medium text-amber-800 ring-1 ring-amber-200">
                    {formatINR(project.paymentPendingAmount)} waiting for verification (not counted yet).
                  </p>
                )}
                {payments.length === 0 ? (
                  <div className="empty-view">No payments received yet.</div>
                ) : (
                  <ul className="custom-scrollbar max-h-[300px] divide-y divide-line overflow-y-auto rounded-xl border border-line">
                    {payments.map((x) => (
                      <li key={x.id}>
                        <button type="button" onClick={() => openPayment(x)} className="flex w-full items-start gap-3 px-3 py-2.5 text-left transition hover:bg-[#f6faf7]">
                          <div className="min-w-0 flex-1">
                            <p className="flex items-center gap-1.5 truncate text-[14px] font-semibold">
                              {labelOf(PAYMENT_TYPES, x.type)}
                              {x.proofName && <Paperclip size={13} className="shrink-0 text-muted" />}
                            </p>
                            <p className="mt-0.5 truncate text-[12px] text-muted">
                              {formatDay(x.paymentDate)} · {labelOf(PAYMENT_MODES, x.mode)}
                              {x.receivedByName ? ` · to ${x.receivedByName}` : ""}
                              {x.reference ? ` · ${x.reference}` : ""}
                            </p>
                          </div>
                          <div className="shrink-0 text-right">
                            <p className="text-[14px] font-bold text-emerald-700">{formatINR(x.amount, true)}</p>
                            <div className="mt-1">
                              <StatusBadge status={x.status} />
                            </div>
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <>
                {project.pendingCount > 0 && (
                  <p className="rounded-lg bg-amber-50 px-3 py-2 text-[12.5px] font-medium text-amber-800 ring-1 ring-amber-200">
                    {formatINR(project.pendingAmount)} in {project.pendingCount} expense{project.pendingCount === 1 ? "" : "s"} waiting for approval (not counted yet).
                  </p>
                )}
                {expenses.length === 0 ? (
                  <div className="empty-view">No expenses yet.</div>
                ) : (
                  <ul className="custom-scrollbar max-h-[300px] divide-y divide-line overflow-y-auto rounded-xl border border-line">
                    {expenses.map((expense) => (
                      <li key={expense.id}>
                        <button type="button" onClick={() => openExpense(expense)} className="flex w-full items-start gap-3 px-3 py-2.5 text-left transition hover:bg-[#f6faf7]">
                          <div className="min-w-0 flex-1">
                            <p className="flex items-center gap-1.5 truncate text-[14px] font-semibold">
                              {expense.title}
                              {expense.receiptName && <Paperclip size={13} className="shrink-0 text-muted" />}
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-muted">
                              <span>{formatDay(expense.expenseDate)}</span>
                              <CategoryChip category={categoryById.get(expense.categoryId)} />
                            </div>
                          </div>
                          <div className="shrink-0 text-right">
                            <p className="text-[14px] font-bold">{formatINR(expense.amount, true)}</p>
                            <div className="mt-1">
                              <StatusBadge status={expense.status} />
                            </div>
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

/** Admins: cancel the deal (keeping or refunding the token), reopen it, or delete the project. */
function DangerActions({ project, run, onDeleted }) {
  const { confirmDialog } = useApp();
  const [choosing, setChoosing] = useState(false);

  async function remove() {
    const ok = await confirmDialog({
      title: `Delete "${project.name}"?`,
      message: "The project with all its payments, expenses and files will be deleted. This can't be undone.",
      confirmText: "Delete project",
      variant: "danger",
    });
    if (ok && (await run(`/projects?projectId=${project.id}`, "DELETE"))) onDeleted();
  }

  async function cancel(outcome) {
    setChoosing(false);
    await run("/projects", "PATCH", { projectId: project.id, cancel: outcome });
  }

  if (choosing) {
    return (
      <div className="w-full space-y-2 rounded-xl border border-red-200 bg-red-50/60 p-3">
        <p className="text-[13px] font-semibold text-red-800">Cancel this deal. What happened to the {formatINR(project.paidTotal)} received?</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => cancel("forfeited")} className="btn-secondary btn-compact">
            Kept it (token forfeited)
          </button>
          <button type="button" onClick={() => cancel("refunded")} className="btn-secondary btn-compact">
            Refunded to client
          </button>
          <button type="button" onClick={() => setChoosing(false)} className="btn-secondary btn-compact text-muted">
            Back
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      {project.cancelledAt ? (
        <button type="button" onClick={() => run("/projects", "PATCH", { projectId: project.id, reopen: true })} className="btn-secondary btn-compact">
          <RotateCcw size={15} /> Reopen deal
        </button>
      ) : (
        <button type="button" onClick={() => setChoosing(true)} className="btn-secondary btn-compact text-red-600 hover:bg-red-50">
          <Ban size={15} /> Cancel deal
        </button>
      )}
      <button type="button" onClick={remove} className="btn-secondary btn-compact text-red-600 hover:bg-red-50" title="Delete project">
        <Trash2 size={15} />
      </button>
    </>
  );
}

function Figure({ label, value, tone = "text-ink" }) {
  return (
    <div className="rounded-xl bg-[#f6faf7] px-2 py-2.5 ring-1 ring-line/70">
      <p className={`truncate text-[15px] font-extrabold ${tone}`}>{value}</p>
      <p className="truncate text-[10.5px] font-semibold uppercase tracking-wider text-muted">{label}</p>
    </div>
  );
}
