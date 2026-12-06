"use client";

import { useRef, useState } from "react";
import { CalendarClock, Check, CircleDashed, GripVertical, IndianRupee, ListChecks, Plus, StickyNote, Trash2 } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import Modal from "@/components/ui/Modal";
import { formatDay, formatINR } from "./format";

export const ACTIVITY_STATUS = {
  todo: { label: "To do", className: "bg-slate-100 text-slate-700 ring-slate-200" },
  doing: { label: "Doing", className: "bg-amber-50 text-amber-800 ring-amber-200" },
  done: { label: "Done", className: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
};
const NEXT_STATUS = { todo: "doing", doing: "done", done: "todo" };

/** A project's activities, in order. */
export const activitiesOf = (view, projectId) => view.activities.filter((a) => a.projectId === projectId);

const isLate = (activity, today) => activity.status !== "done" && activity.dueDate && today && activity.dueDate < today;

/**
 * Changes an activity's status. Finishing one with a payment milestone that has not been recorded yet
 * offers to record that payment (prefilled). Returns whether the change was saved.
 */
export async function setActivityStatus(ctx, confirmDialog, project, activity, status) {
  const saved = await ctx.run("/activities", "PATCH", { activityId: activity.id, status });
  if (!saved) return false;
  if (status === "done" && activity.milestoneAmount > 0 && !activity.milestonePaymentId && !project.cancelledAt) {
    const record = await confirmDialog({
      title: `Record the ${formatINR(activity.milestoneAmount)} milestone?`,
      message: `"${activity.title}" is done. Record the ${formatINR(activity.milestoneAmount)} payment the client owes for it?`,
      confirmText: "Record payment",
      cancelText: "Later",
    });
    if (record) ctx.newPayment(project.id, { amount: activity.milestoneAmount, notes: `Milestone: ${activity.title}`, type: "installment", activityId: activity.id });
  }
  return true;
}

/** "3/7" with a thin bar: a project's activity progress. */
export function ActivityProgress({ done, total }) {
  const percent = total ? Math.round((done / total) * 100) : 0;
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      <span className="h-1.5 min-w-[40px] flex-1 overflow-hidden rounded-full bg-[#e6ece8]">
        <span className="block h-full rounded-full bg-brand-500 transition-all" style={{ width: `${percent}%` }} />
      </span>
      <span className="shrink-0 text-[11.5px] font-bold text-ink/70">
        {done}/{total}
      </span>
    </span>
  );
}

/**
 * The activity sub-cards of one project with an "Add activity" box. Used inside the Kanban card (dense) and in the
 * project window. Click the round status button to move To do → Doing → Done; click the sub-card to edit it;
 * drag the grip to reorder.
 */
export function ActivityList({ ctx, project, dense = false, onEditingChange }) {
  const { confirmDialog, todayDate } = useApp();
  const activities = activitiesOf(ctx.view, project.id);
  const [title, setTitle] = useState("");
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);
  const [dragId, setDragId] = useState(null);
  const [overId, setOverId] = useState(null);
  const inputRef = useRef(null);

  async function add(event) {
    event.preventDefault();
    const text = title.trim();
    if (!text || adding) return;
    setAdding(true);
    const ok = await ctx.run("/activities", "POST", { projectId: project.id, title: text });
    setAdding(false);
    if (ok) {
      setTitle("");
      inputRef.current?.focus({ preventScroll: true });
    }
  }

  function drop(beforeId) {
    if (dragId == null || dragId === beforeId) return reset();
    const ids = activities.map((a) => a.id).filter((id) => id !== dragId);
    const index = beforeId == null ? ids.length : ids.indexOf(beforeId);
    ids.splice(index < 0 ? ids.length : index, 0, dragId);
    reset();
    ctx.run("/activities", "PATCH", { projectId: project.id, order: ids });
  }
  function reset() {
    setDragId(null);
    setOverId(null);
  }

  // Inside a Kanban card nothing here may open the card or start dragging the card.
  const stop = (e) => e.stopPropagation();

  return (
    <div onClick={stop} className={dense ? "space-y-1.5" : "space-y-2"}>
      {activities.length === 0 && !dense && <div className="empty-view">No activities yet. Add the work this project needs, e.g. Design, Development, Launch.</div>}

      <ul className={dense ? "space-y-1.5" : "space-y-2"} onDragOver={(e) => dragId != null && e.preventDefault()} onDrop={(e) => (e.stopPropagation(), e.preventDefault(), drop(null))}>
        {activities.map((activity) => {
          const late = isLate(activity, todayDate);
          const status = ACTIVITY_STATUS[activity.status];
          return (
            <li
              key={activity.id}
              draggable
              onDragStart={(e) => {
                e.stopPropagation();
                // A text drag inside the edit window (a portal) bubbles here through React: ignore it.
                if (e.target !== e.currentTarget) return;
                e.dataTransfer.effectAllowed = "move";
                setDragId(activity.id);
              }}
              onDragEnd={(e) => (e.stopPropagation(), reset())}
              onDragOver={(e) => {
                if (dragId == null) return;
                e.preventDefault();
                e.stopPropagation();
                setOverId(activity.id);
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                drop(activity.id);
              }}
              onClick={() => setEditing(activity)}
              className={`group/act relative flex cursor-pointer items-start gap-2 rounded-lg border bg-white transition hover:border-brand-300 hover:shadow-sm ${
                dense ? "px-2 py-1.5" : "px-3 py-2.5"
              } ${overId === activity.id && dragId !== activity.id ? "border-brand-400 ring-2 ring-brand-200" : late ? "border-red-200" : "border-line"} ${
                dragId === activity.id ? "opacity-50" : ""
              }`}
            >
              <span className="absolute -left-0.5 top-1/2 hidden -translate-y-1/2 cursor-grab text-ink/30 group-hover/act:block" aria-hidden="true">
                <GripVertical size={12} />
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setActivityStatus(ctx, confirmDialog, project, activity, NEXT_STATUS[activity.status]);
                }}
                title={`${status.label}: click for ${ACTIVITY_STATUS[NEXT_STATUS[activity.status]].label}`}
                aria-label={`${activity.title}: ${status.label}. Change status`}
                className={`mt-px grid shrink-0 place-items-center rounded-full border-2 transition ${dense ? "h-[18px] w-[18px]" : "h-5 w-5"} ${
                  activity.status === "done"
                    ? "border-emerald-500 bg-emerald-500 text-white"
                    : activity.status === "doing"
                      ? "border-amber-500 bg-amber-50 text-amber-600"
                      : "border-slate-300 bg-white text-transparent hover:border-brand-500"
                }`}
              >
                {activity.status === "done" ? <Check size={11} strokeWidth={3} /> : activity.status === "doing" ? <CircleDashed size={11} strokeWidth={3} /> : null}
              </button>
              <div className="min-w-0 flex-1">
                <p className={`break-words font-semibold leading-snug ${dense ? "text-[12.5px]" : "text-[14px]"} ${activity.status === "done" ? "text-ink/45 line-through" : "text-ink"}`}>
                  {activity.title}
                </p>
                {(activity.dueDate || activity.milestoneAmount > 0 || activity.notes || !dense) && (
                  <div className={`mt-1 flex flex-wrap items-center gap-1.5 ${dense ? "text-[11px]" : "text-[12px]"}`}>
                    {!dense && <span className={`rounded-full px-1.5 py-px font-semibold ring-1 ${status.className}`}>{status.label}</span>}
                    {activity.dueDate && (
                      <span className={`inline-flex items-center gap-0.5 ${late ? "font-semibold text-red-600" : "text-muted"}`}>
                        <CalendarClock size={11} /> {formatDay(activity.dueDate)}
                        {late ? " · late" : ""}
                      </span>
                    )}
                    {activity.milestoneAmount > 0 && (
                      <span
                        title={activity.milestonePaymentId ? "Milestone payment recorded" : "Payment due when this is done"}
                        className={`inline-flex items-center gap-0.5 rounded px-1 font-semibold ${activity.milestonePaymentId ? "bg-emerald-50 text-emerald-700" : "bg-blue-50 text-blue-700"}`}
                      >
                        <IndianRupee size={10} /> {formatINR(activity.milestoneAmount).replace("₹", "")}
                        {activity.milestonePaymentId ? " ✓" : ""}
                      </span>
                    )}
                    {activity.notes && <StickyNote size={11} className="text-muted" aria-label="Has a note" />}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      <form onSubmit={add} className="flex items-center gap-1.5">
        <input
          ref={inputRef}
          value={title}
          maxLength={120}
          onChange={(e) => setTitle(e.target.value)}
          onFocus={() => onEditingChange?.(true)}
          onBlur={() => onEditingChange?.(false)}
          onKeyDown={(e) => e.key === "Escape" && (setTitle(""), e.currentTarget.blur())}
          placeholder="Add activity…"
          className={`min-w-0 flex-1 rounded-lg border border-dashed border-line bg-white/70 px-2.5 outline-none transition placeholder:text-muted focus:border-solid focus:border-brand-400 focus:bg-white focus:ring-2 focus:ring-brand-100 ${
            dense ? "h-8 text-[12.5px]" : "h-10 text-[14px]"
          }`}
        />
        {title.trim() && (
          <button type="submit" disabled={adding} className={`grid shrink-0 place-items-center rounded-lg bg-brand-700 text-white transition hover:bg-brand-800 disabled:opacity-50 ${dense ? "h-8 w-8" : "h-10 w-10"}`} aria-label="Add activity">
            <Plus size={16} />
          </button>
        )}
      </form>

      {editing && <ActivityModal ctx={ctx} project={project} activity={activities.find((a) => a.id === editing.id) ?? editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

/** Edit one activity: name, status, due date, payment milestone and note. */
function ActivityModal({ ctx, project, activity, onClose }) {
  const { confirmDialog } = useApp();
  const [form, setForm] = useState({
    title: activity.title,
    status: activity.status,
    dueDate: activity.dueDate ?? "",
    milestoneAmount: activity.milestoneAmount ? String(activity.milestoneAmount) : "",
    notes: activity.notes ?? "",
  });
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    const { status, ...fields } = form;
    let ok = await ctx.run("/activities", "PATCH", { activityId: activity.id, ...fields });
    // The status goes last, so finishing it can offer the milestone payment with the amount just saved.
    if (ok && status !== activity.status) {
      ok = await setActivityStatus(ctx, confirmDialog, project, { ...activity, milestoneAmount: Number(form.milestoneAmount) || 0 }, status);
    }
    setBusy(false);
    if (ok) onClose();
  }

  async function remove() {
    const ok = await confirmDialog({ title: `Delete "${activity.title}"?`, message: "This activity will be removed from the project.", confirmText: "Delete", variant: "danger" });
    if (ok && (await ctx.run(`/activities?activityId=${activity.id}`, "DELETE"))) onClose();
  }

  return (
    <Modal
      compact
      title="Activity"
      subtitle={project.name}
      icon={<ListChecks size={22} />}
      onClose={onClose}
      size="narrow"
      panelClassName="wide-type"
      footer={
        <div className="flex items-center gap-2">
          <button type="button" onClick={remove} className="btn-secondary btn-compact text-red-600 hover:bg-red-50">
            <Trash2 size={15} /> Delete
          </button>
          <div className="ml-auto flex gap-2">
            <button type="button" onClick={onClose} className="btn-secondary btn-compact">
              Cancel
            </button>
            <button type="submit" form="activity-form" disabled={busy || !form.title.trim()} className="btn-primary btn-compact">
              {busy ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      }
    >
      <form id="activity-form" onSubmit={save} className="space-y-3">
        <label className="field">
          Activity
          <input required autoFocus maxLength={120} value={form.title} onChange={set("title")} placeholder="e.g. Homepage design" />
        </label>
        <div className="field">
          Status
          <div role="radiogroup" className="grid grid-cols-3 gap-1 rounded-xl bg-[#f2f6f3] p-1">
            {Object.entries(ACTIVITY_STATUS).map(([value, { label }]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={form.status === value}
                onClick={() => setForm((f) => ({ ...f, status: value }))}
                className={`rounded-lg py-1.5 text-[13.5px] font-semibold transition ${form.status === value ? "bg-white text-ink shadow-xs" : "text-ink/60 hover:text-ink"}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="field">
            Due date
            <input type="date" value={form.dueDate} onChange={set("dueDate")} />
          </label>
          <label className="field">
            Payment milestone (₹)
            <input type="number" min="0" step="0.01" inputMode="decimal" value={form.milestoneAmount} onChange={set("milestoneAmount")} placeholder="Optional" />
          </label>
        </div>
        {Number(form.milestoneAmount) > 0 && (
          <p className={`rounded-lg px-3 py-2 text-[12.5px] ring-1 ${activity.milestonePaymentId ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-blue-50 text-blue-800 ring-blue-200"}`}>
            {activity.milestonePaymentId
              ? "The milestone payment for this activity has been recorded."
              : "When this activity is marked Done, you'll be asked to record this payment."}
          </p>
        )}
        <label className="field">
          Note <span className="text-muted">(optional)</span>
          <textarea rows={2} maxLength={1000} value={form.notes} onChange={set("notes")} className="max-h-40 min-h-[4.25rem] [field-sizing:content]" />
        </label>
      </form>
    </Modal>
  );
}
