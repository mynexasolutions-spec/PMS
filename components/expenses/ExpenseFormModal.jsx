"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, Check, Download, Loader2, Paperclip, Receipt, RotateCcw, Sparkles, Trash2, X } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import Modal from "@/components/ui/Modal";
import { formatDay, formatINR } from "./format";
import { scanReceiptPhoto } from "./receiptScan";
import { CategoryChip, StatusBadge } from "./ui";

/**
 * Add or edit an expense. A member's expense waits for a folder admin; once reviewed only an admin can change it.
 * Admins also approve or reject from here.
 */
export default function ExpenseFormModal({ ctx, expense = null, projectId = null, receiptFile = null, onClose }) {
  const { view, isAdmin, currentUser, run, runForm } = ctx;
  const { confirmDialog, todayDate } = useApp();
  const editable = !expense || isAdmin || (expense.createdBy === currentUser.id && expense.status === "pending");
  const projects = view.projects; // already limited to the member's own projects by the server

  const [form, setForm] = useState(() => ({
    projectId: String(expense?.projectId ?? projectId ?? projects[0]?.id ?? ""),
    title: expense?.title ?? "",
    amount: expense ? String(expense.amount) : "",
    expenseDate: expense?.expenseDate ?? todayDate,
    categoryId: String(expense?.categoryId ?? ""),
    notes: expense?.notes ?? "",
  }));
  const [file, setFile] = useState(null);
  const [removeReceipt, setRemoveReceipt] = useState(false);
  const [reviewNote, setReviewNote] = useState(expense?.reviewNote ?? "");
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm((current) => ({ ...current, [key]: e.target.value }));

  // AI receipt scan: { state: "scanning" | "done" | "error", preview, message, confidence }
  const [scan, setScan] = useState(null);
  const fileInput = useRef(null);
  useEffect(() => () => scan?.preview && URL.revokeObjectURL(scan.preview), [scan?.preview]);

  async function scanPhoto(photo) {
    if (!photo) return;
    const preview = URL.createObjectURL(photo);
    setScan({ state: "scanning", preview });
    const result = await scanReceiptPhoto(view.folder.id, photo);
    if (result.attach) {
      setFile(result.attach);
      setRemoveReceipt(false);
    }
    if (!result.ok) {
      setScan({ state: "error", preview, message: result.error });
      return;
    }
    const f = result.fields;
    setForm((current) => ({
      ...current,
      title: f.title ?? current.title,
      amount: f.amount != null ? String(f.amount) : current.amount,
      expenseDate: f.date ?? current.expenseDate,
      categoryId: f.categoryId != null ? String(f.categoryId) : current.categoryId,
      notes: f.notes ? (current.notes.trim() ? `${current.notes.trim()}\n${f.notes}` : f.notes) : current.notes,
    }));
    const missing = [f.amount == null && "amount", f.date == null && "date"].filter(Boolean);
    setScan({
      state: "done",
      preview,
      confidence: f.confidence,
      message: missing.length ? `Couldn't read the ${missing.join(" or ")}; please fill it in.` : "Check the amount and date before saving.",
    });
  }

  // Opened from the AI assistant's camera button with a photo already chosen.
  const started = useRef(false);
  useEffect(() => {
    if (receiptFile && !started.current) {
      started.current = true;
      scanPhoto(receiptFile);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [receiptFile]);

  const folderId = view.folder.id;
  const receiptUrl = expense?.receiptName ? `/api/expense-folders/${folderId}/expenses/receipt?expenseId=${expense.id}` : null;
  const category = view.categories.find((c) => c.id === expense?.categoryId);

  async function submit(event) {
    event.preventDefault();
    const data = new FormData();
    Object.entries(form).forEach(([key, value]) => data.append(key, value));
    if (expense) data.append("expenseId", String(expense.id));
    if (file) data.append("receipt", file);
    if (removeReceipt && !file) data.append("removeReceipt", "1");
    setBusy(true);
    const ok = await runForm(data);
    setBusy(false);
    if (ok) onClose();
  }

  async function review(status) {
    setBusy(true);
    const ok = await run("/expenses", "PATCH", { expenseId: expense.id, status, note: reviewNote });
    setBusy(false);
    if (ok) onClose();
  }

  async function remove() {
    const ok = await confirmDialog({ title: "Delete this expense?", message: `"${expense.title}" (${formatINR(expense.amount, true)}) will be deleted.`, variant: "danger" });
    if (ok && (await run(`/expenses?expenseId=${expense.id}`, "DELETE"))) onClose();
  }

  if (!projects.length) {
    return (
      <Modal title="Add expense" icon={<Receipt size={24} />} onClose={onClose} size="narrow" panelClassName="wide-type">
        <div className="empty-view">Add a project first: every expense belongs to a project.</div>
      </Modal>
    );
  }

  const hint = !expense ? (isAdmin ? "Your expenses are approved right away." : "An admin reviews it before it counts.") : null;
  const footer = editable ? (
    <div className="flex flex-wrap items-center gap-2">
      {expense ? (
        <button type="button" onClick={remove} className="btn-secondary btn-compact text-red-600 hover:bg-red-50">
          <Trash2 size={15} /> Delete
        </button>
      ) : (
        <span className="text-[12.5px] text-muted">{hint}</span>
      )}
      <div className="ml-auto flex gap-2">
        <button type="button" onClick={onClose} className="btn-secondary btn-compact">
          Cancel
        </button>
        <button type="submit" form="expense-form" disabled={busy} className="btn-primary btn-compact">
          {busy ? "Saving…" : expense ? "Save changes" : isAdmin ? "Add expense" : "Submit for approval"}
        </button>
      </div>
    </div>
  ) : null;

  return (
    <Modal
      compact
      title={expense ? expense.title : "Add expense"}
      subtitle={
        expense ? (
          <span className="inline-flex flex-wrap items-center gap-2">
            <StatusBadge status={expense.status} /> Submitted by {expense.createdByName ?? "—"}
          </span>
        ) : null
      }
      icon={<Receipt size={22} />}
      onClose={onClose}
      size="wide"
      footer={footer}
      panelClassName="wide-type min-[1536px]:max-w-[800px] min-[1920px]:max-w-[900px] min-[2560px]:max-w-[1060px]"
    >
      {expense && expense.status !== "pending" && (
        <p className={`mb-3 rounded-lg px-3 py-2 text-[13px] ring-1 ${expense.status === "approved" ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-red-50 text-red-800 ring-red-200"}`}>
          {expense.status === "approved" ? "Approved" : "Rejected"} by {expense.reviewedByName ?? "an admin"}
          {expense.reviewedAt ? ` on ${formatDay(expense.reviewedAt)}` : ""}
          {expense.reviewNote ? `: “${expense.reviewNote}”` : "."}
        </p>
      )}

      {editable ? (
        <form id="expense-form" onSubmit={submit} className="@container space-y-3">
          <ScanBox scan={scan} onPick={() => fileInput.current?.click()} onClear={() => setScan(null)} />
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              scanPhoto(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <div className="grid gap-3 @min-[520px]:grid-cols-2">
            <label className="field">
              Project
              <select required value={form.projectId} onChange={set("projectId")}>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.clientName ? ` · ${p.clientName}` : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Category
              <select value={form.categoryId} onChange={set("categoryId")}>
                <option value="">Uncategorised</option>
                {view.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3 @min-[560px]:grid-cols-4">
            <label className="field col-span-2">
              What was it for?
              <input required autoFocus={!expense} maxLength={120} value={form.title} onChange={set("title")} placeholder="e.g. Client visit cab fare" />
            </label>
            <label className="field">
              Amount (₹)
              <input required type="number" min="0.01" step="0.01" inputMode="decimal" value={form.amount} onChange={set("amount")} />
            </label>
            <label className="field">
              Date
              <input required type="date" value={form.expenseDate} onChange={set("expenseDate")} />
            </label>
          </div>
          <div className="grid gap-3 @min-[520px]:grid-cols-2">
            <label className="field">
              Notes <span className="text-muted">(optional)</span>
              <textarea rows={2} maxLength={1000} value={form.notes} onChange={set("notes")} className="max-h-40 min-h-[4.25rem] [field-sizing:content]" />
            </label>
            <div className="field content-start">
              Receipt / bill <span className="text-muted">(up to 5 MB)</span>
              {receiptUrl && !removeReceipt && !file && (
                <div className="flex items-center gap-2 rounded-lg border border-line bg-[#f6faf7] px-3 py-2 text-[13.5px]">
                  <Paperclip size={15} className="shrink-0 text-muted" />
                  <a href={receiptUrl} className="min-w-0 flex-1 truncate font-medium text-brand-800 hover:underline">
                    {expense.receiptName}
                  </a>
                  <button type="button" onClick={() => setRemoveReceipt(true)} className="dots-btn" aria-label="Remove receipt">
                    <X size={15} />
                  </button>
                </div>
              )}
              {file && (
                <p className="flex items-center gap-1.5 truncate text-[12.5px] text-brand-800">
                  <Paperclip size={13} className="shrink-0" /> {file.name} will be attached
                </p>
              )}
              <input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-[13.5px] file:mr-3 file:rounded-lg file:border file:border-line file:bg-white file:px-3 file:py-1.5 file:text-[13px] file:font-medium" />
            </div>
          </div>

          {isAdmin && expense && <ReviewBox status={expense.status} note={reviewNote} setNote={setReviewNote} busy={busy} onReview={review} />}
        </form>
      ) : (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-[14px]">
          <Detail label="Project" value={view.projects.find((p) => p.id === expense.projectId)?.name} />
          <Detail label="Amount" value={formatINR(expense.amount, true)} />
          <Detail label="Date" value={formatDay(expense.expenseDate)} />
          <Detail label="Category" value={<CategoryChip category={category} />} />
          {expense.notes && <Detail wide label="Notes" value={expense.notes} />}
          {receiptUrl && (
            <Detail
              wide
              label="Receipt"
              value={
                <a href={receiptUrl} className="inline-flex items-center gap-1.5 font-medium text-brand-800 hover:underline">
                  <Download size={14} /> {expense.receiptName}
                </a>
              }
            />
          )}
        </dl>
      )}
    </Modal>
  );
}

/** "Scan a bill with AI": pick or take a photo and the form fills itself. */
function ScanBox({ scan, onPick, onClear }) {
  if (!scan) {
    return (
      <button
        type="button"
        onClick={onPick}
        className="group flex w-full items-center gap-3 rounded-xl border border-dashed border-brand-300 bg-gradient-to-r from-[#f1faf4] to-white px-3.5 py-3 text-left transition hover:border-brand-500 hover:from-[#e6f6eb]"
      >
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-sm">
          <Camera size={19} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 text-[14px] font-semibold text-ink">
            Scan a bill with AI <Sparkles size={14} className="text-brand-600" />
          </span>
          <span className="block text-[12.5px] text-muted">Take or choose a photo; amount, date, category and details fill in by themselves.</span>
        </span>
      </button>
    );
  }
  const tone =
    scan.state === "error"
      ? "border-red-200 bg-red-50 text-red-800"
      : scan.state === "done" && scan.confidence === "low"
        ? "border-amber-200 bg-amber-50 text-amber-900"
        : "border-brand-200 bg-[#f1faf4] text-brand-900";
  return (
    <div className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 ${tone}`}>
      {scan.preview && <img src={scan.preview} alt="Receipt" className="h-14 w-11 shrink-0 rounded-md object-cover ring-1 ring-black/10" />}
      <div className="min-w-0 flex-1 text-[13px]">
        {scan.state === "scanning" ? (
          <p className="flex items-center gap-2 font-semibold">
            <Loader2 size={15} className="animate-spin" /> Reading the receipt…
          </p>
        ) : scan.state === "error" ? (
          <p className="font-semibold">{scan.message}</p>
        ) : (
          <>
            <p className="flex items-center gap-1.5 font-semibold">
              <Sparkles size={14} /> Filled from the receipt{scan.confidence === "low" ? " (hard to read)" : ""}
            </p>
            <p className="text-[12.5px] opacity-80">{scan.message} The photo is attached as the receipt.</p>
          </>
        )}
      </div>
      {scan.state !== "scanning" && (
        <div className="flex shrink-0 gap-1">
          <button type="button" onClick={onPick} className="btn-secondary btn-compact" title="Scan another photo">
            <Camera size={15} /> <span className="hidden sm:inline">Rescan</span>
          </button>
          <button type="button" onClick={onClear} className="dots-btn" aria-label="Hide">
            <X size={15} />
          </button>
        </div>
      )}
    </div>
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

function ReviewBox({ status, note, setNote, busy, onReview }) {
  return (
    <div className="space-y-2.5 rounded-xl border border-line bg-[#fafcfb] p-3">
      <p className="text-[13px] font-semibold text-ink/80">Review</p>
      <div className="flex flex-wrap gap-2">
        <input
          maxLength={300}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Note for the submitter (optional)"
          className="h-9 min-w-[200px] flex-1 rounded-lg border border-line bg-white px-3 text-[14px] outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
        />
        {status !== "approved" && (
          <button type="button" disabled={busy} onClick={() => onReview("approved")} className="btn-compact inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 font-semibold text-white hover:bg-emerald-700 disabled:opacity-60">
            <Check size={15} /> Approve
          </button>
        )}
        {status !== "rejected" && (
          <button type="button" disabled={busy} onClick={() => onReview("rejected")} className="btn-secondary btn-compact text-red-600 hover:bg-red-50">
            <X size={15} /> Reject
          </button>
        )}
        {status !== "pending" && (
          <button type="button" disabled={busy} onClick={() => onReview("pending")} className="btn-secondary btn-compact">
            <RotateCcw size={15} /> Back to pending
          </button>
        )}
      </div>
    </div>
  );
}
