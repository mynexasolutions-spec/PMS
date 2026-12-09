"use client";

import { useState } from "react";
import { Banknote, Check, Download, Paperclip, RotateCcw, Trash2, X } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import Modal from "@/components/ui/Modal";
import { PAYMENT_MODES, PAYMENT_TYPES, formatDay, formatINR, labelOf } from "./format";
import { StatusBadge } from "./ui";

/**
 * Record money received from a client, or open a recorded payment. A member's entry waits for a folder admin
 * to verify it; once reviewed only an admin can change it. Admins verify or reject from here.
 */
/** defaults: { amount, notes, type, activityId } to prefill a new payment (an activity milestone). */
export default function PaymentFormModal({ ctx, payment = null, projectId = null, defaults = null, onClose }) {
  const { view, isAdmin, currentUser, run, runForm } = ctx;
  const { confirmDialog, todayDate } = useApp();
  const editable = !payment || isAdmin || (payment.createdBy === currentUser.id && payment.status === "pending");
  // New payments only go to deals that are not cancelled.
  const projects = view.projects.filter((p) => !p.cancelledAt || p.id === payment?.projectId);

  const [form, setForm] = useState(() => {
    const initialProject = view.projects.find((p) => p.id === (payment?.projectId ?? projectId)) ?? projects[0];
    return {
      projectId: String(initialProject?.id ?? ""),
      amount: payment ? String(payment.amount) : defaults?.amount ? String(defaults.amount) : initialProject?.toCollect ? String(initialProject.toCollect) : "",
      paymentDate: payment?.paymentDate ?? todayDate,
      type: payment?.type ?? defaults?.type ?? (initialProject && initialProject.paymentCount === 0 ? "token" : "installment"),
      mode: payment?.mode ?? "upi",
      reference: payment?.reference ?? "",
      notes: payment?.notes ?? defaults?.notes ?? "",
      receivedBy: payment ? String(payment.receivedBy ?? "") : String(currentUser.id),
    };
  });
  const [file, setFile] = useState(null);
  const [removeProof, setRemoveProof] = useState(false);
  const [reviewNote, setReviewNote] = useState(payment?.reviewNote ?? "");
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm((current) => ({ ...current, [key]: e.target.value }));

  const project = view.projects.find((p) => p.id === Number(form.projectId));
  const members = view.members.filter((m) => m.status === "accepted");
  // Payments may not add up to more than the project's total amount (rejected ones don't count). The server checks too.
  const alreadyLogged = project ? view.payments.filter((x) => x.projectId === project.id && x.status !== "rejected" && x.id !== payment?.id).reduce((sum, x) => sum + x.amount, 0) : 0;
  const leftToLog = project?.dealValue > 0 ? Math.max(0, project.dealValue - alreadyLogged) : null;
  const overTotal = leftToLog !== null && payment?.status !== "rejected" && Number(form.amount) > leftToLog + 0.005;
  const proofUrl = payment?.proofName ? `/api/expense-folders/${view.folder.id}/expenses/receipt?paymentId=${payment.id}` : null;

  async function submit(event) {
    event.preventDefault();
    const data = new FormData();
    Object.entries(form).forEach(([key, value]) => data.append(key, value));
    if (payment) data.append("paymentId", String(payment.id));
    else if (defaults?.activityId && Number(form.projectId) === defaults.projectId) data.append("activityId", String(defaults.activityId));
    if (file) data.append("proof", file);
    if (removeProof && !file) data.append("removeProof", "1");
    setBusy(true);
    const ok = await runForm(data, "payments");
    setBusy(false);
    if (ok) onClose();
  }

  async function review(status) {
    setBusy(true);
    const ok = await run("/payments", "PATCH", { paymentId: payment.id, status, note: reviewNote });
    setBusy(false);
    if (ok) onClose();
  }

  async function remove() {
    const ok = await confirmDialog({ title: "Delete this payment?", message: `${formatINR(payment.amount, true)} received on ${formatDay(payment.paymentDate)} will be deleted.`, variant: "danger" });
    if (ok && (await run(`/payments?paymentId=${payment.id}`, "DELETE"))) onClose();
  }

  if (!projects.length) {
    return (
      <Modal title="Record payment" icon={<Banknote size={24} />} onClose={onClose} size="narrow" panelClassName="wide-type">
        <div className="empty-view">Add a project first: every payment belongs to a project.</div>
      </Modal>
    );
  }

  const footer = editable ? (
    <div className="flex flex-wrap items-center gap-2">
      {payment ? (
        <button type="button" onClick={remove} className="btn-secondary btn-compact text-red-600 hover:bg-red-50">
          <Trash2 size={15} /> Delete
        </button>
      ) : (
        <span className="text-[12.5px] text-muted">{isAdmin ? "Your entries are verified right away." : "An admin verifies it before it counts."}</span>
      )}
      <div className="ml-auto flex gap-2">
        <button type="button" onClick={onClose} className="btn-secondary btn-compact">
          Cancel
        </button>
        <button type="submit" form="payment-form" disabled={busy || overTotal} className="btn-primary btn-compact">
          {busy ? "Saving…" : payment ? "Save changes" : isAdmin ? "Record payment" : "Submit for verification"}
        </button>
      </div>
    </div>
  ) : null;

  return (
    <Modal
      compact
      title={payment ? `${formatINR(payment.amount, true)} received` : "Record payment received"}
      subtitle={
        payment ? (
          <span className="inline-flex flex-wrap items-center gap-2">
            <StatusBadge status={payment.status} /> Recorded by {payment.createdByName ?? "—"} · Received by {payment.receivedByName ?? "—"}
          </span>
        ) : null
      }
      icon={<Banknote size={22} />}
      onClose={onClose}
      size="wide"
      footer={footer}
      panelClassName="wide-type min-[1536px]:max-w-[800px] min-[1920px]:max-w-[900px] min-[2560px]:max-w-[1060px]"
    >
      {payment && payment.status !== "pending" && (
        <p className={`mb-3 rounded-lg px-3 py-2 text-[13px] ring-1 ${payment.status === "verified" ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-red-50 text-red-800 ring-red-200"}`}>
          {payment.status === "verified" ? "Verified" : "Rejected"} by {payment.reviewedByName ?? "an admin"}
          {payment.reviewedAt ? ` on ${formatDay(payment.reviewedAt)}` : ""}
          {payment.reviewNote ? `: “${payment.reviewNote}”` : "."}
        </p>
      )}

      {editable ? (
        <form id="payment-form" onSubmit={submit} className="@container space-y-3">
          <div className="grid grid-cols-2 gap-3 @min-[560px]:grid-cols-4">
            <label className="field col-span-2">
              Project
              <select required value={form.projectId} onChange={set("projectId")}>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Amount (₹)
              <input required autoFocus={!payment} type="number" min="0.01" step="0.01" inputMode="decimal" value={form.amount} onChange={set("amount")} aria-invalid={overTotal} className={overTotal ? "border-red-400! focus:ring-red-200!" : ""} />
            </label>
            <label className="field">
              Date received
              <input required type="date" value={form.paymentDate} onChange={set("paymentDate")} />
            </label>
          </div>
          <label className="field">
            Received by
            <select value={form.receivedBy} onChange={set("receivedBy")}>
              <option value="">Not set</option>
              {members.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.name}
                  {m.userId === currentUser.id ? " (you)" : ""}
                </option>
              ))}
            </select>
          </label>
          {overTotal && (
            <p role="alert" className="-mt-1 rounded-lg bg-red-50 px-3 py-2 text-[12.5px] font-medium text-red-700 ring-1 ring-red-200">
              {leftToLog > 0
                ? `Amount is more than the project's total (${formatINR(project.dealValue)}). Only ${formatINR(leftToLog)} is left to collect.`
                : `The project's total amount (${formatINR(project.dealValue)}) has already been received in full.`}
            </p>
          )}
          {project && !payment && (
            <p className="-mt-1 text-[12.5px] text-muted">
              Project amount {formatINR(project.dealValue)} · received {formatINR(project.paidTotal)} · <strong className="text-ink">to collect {formatINR(project.toCollect)}</strong>
            </p>
          )}
          <div className="grid grid-cols-2 gap-3 @min-[560px]:grid-cols-4">
            <label className="field">
              Type
              <select value={form.type} onChange={set("type")}>
                {PAYMENT_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Mode
              <select value={form.mode} onChange={set("mode")}>
                {PAYMENT_MODES.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field col-span-2">
              Reference <span className="text-muted">(UTR / txn ID / cheque no.)</span>
              <input maxLength={80} value={form.reference} onChange={set("reference")} />
            </label>
          </div>
          <div className="grid gap-3 @min-[520px]:grid-cols-2">
            <label className="field">
              Notes <span className="text-muted">(optional)</span>
              <textarea rows={2} maxLength={1000} value={form.notes} onChange={set("notes")} className="max-h-40 min-h-[4.25rem] [field-sizing:content]" />
            </label>
            <div className="field content-start">
              Proof <span className="text-muted">(screenshot / PDF, up to 5 MB)</span>
              {proofUrl && !removeProof && !file && (
                <div className="flex items-center gap-2 rounded-lg border border-line bg-[#f6faf7] px-3 py-2 text-[13.5px]">
                  <Paperclip size={15} className="shrink-0 text-muted" />
                  <a href={proofUrl} className="min-w-0 flex-1 truncate font-medium text-brand-800 hover:underline">
                    {payment.proofName}
                  </a>
                  <button type="button" onClick={() => setRemoveProof(true)} className="dots-btn" aria-label="Remove proof">
                    <X size={15} />
                  </button>
                </div>
              )}
              <input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-[13.5px] file:mr-3 file:rounded-lg file:border file:border-line file:bg-white file:px-3 file:py-1.5 file:text-[13px] file:font-medium" />
            </div>
          </div>

          {isAdmin && payment && (
            <div className="space-y-2.5 rounded-xl border border-line bg-[#fafcfb] p-3">
              <p className="text-[13px] font-semibold text-ink/80">Verification</p>
              <div className="flex flex-wrap gap-2">
                <input
                  maxLength={300}
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                  placeholder="Note for the person who recorded it (optional)"
                  className="h-9 min-w-[200px] flex-1 rounded-lg border border-line bg-white px-3 text-[14px] outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
                />
                {payment.status !== "verified" && (
                  <button type="button" disabled={busy} onClick={() => review("verified")} className="btn-compact inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 font-semibold text-white hover:bg-emerald-700 disabled:opacity-60">
                    <Check size={15} /> Verify
                  </button>
                )}
                {payment.status !== "rejected" && (
                  <button type="button" disabled={busy} onClick={() => review("rejected")} className="btn-secondary btn-compact text-red-600 hover:bg-red-50">
                    <X size={15} /> Reject
                  </button>
                )}
                {payment.status !== "pending" && (
                  <button type="button" disabled={busy} onClick={() => review("pending")} className="btn-secondary btn-compact">
                    <RotateCcw size={15} /> Back to pending
                  </button>
                )}
              </div>
            </div>
          )}
        </form>
      ) : (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-[14px]">
          <Detail label="Project" value={view.projects.find((p) => p.id === payment.projectId)?.name} />
          <Detail label="Amount" value={formatINR(payment.amount, true)} />
          <Detail label="Date received" value={formatDay(payment.paymentDate)} />
          <Detail label="Type · Mode" value={`${labelOf(PAYMENT_TYPES, payment.type)} · ${labelOf(PAYMENT_MODES, payment.mode)}`} />
          {payment.reference && <Detail wide label="Reference" value={payment.reference} />}
          {payment.notes && <Detail wide label="Notes" value={payment.notes} />}
          {proofUrl && (
            <Detail
              wide
              label="Proof"
              value={
                <a href={proofUrl} className="inline-flex items-center gap-1.5 font-medium text-brand-800 hover:underline">
                  <Download size={14} /> {payment.proofName}
                </a>
              }
            />
          )}
        </dl>
      )}
    </Modal>
  );
}

function Detail({ label, value, wide = false }) {
  return (
    <div className={wide ? "col-span-2" : ""}>
      <dt className="text-[12px] font-semibold uppercase tracking-wide text-muted">{label}</dt>
      <dd className="mt-0.5 whitespace-pre-wrap break-words">{value || "—"}</dd>
    </div>
  );
}
