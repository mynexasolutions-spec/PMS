"use client";

import { useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, CalendarClock, CalendarDays, ChevronDown, Ellipsis, Hourglass, ListChecks, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import Avatar from "@/components/ui/Avatar";
import Dropdown from "@/components/ui/Dropdown";
import { useCloseOnOutsideClick } from "@/components/ui/useCloseOnOutsideClick";
import { ActivityList, ActivityProgress } from "./ExpenseActivities";
import { formatDay, formatINR } from "./format";
import { Bar, ColorSwatches, PayStatusBadge } from "./ui";

const PAYMENT_FILTERS = [
  { value: "all", label: "All" },
  { value: "due", label: "Payment pending" },
  { value: "unpaid", label: "Unpaid" },
  { value: "token", label: "Token received" },
  { value: "partial", label: "Partially paid" },
  { value: "paid", label: "Fully paid" },
  { value: "cancelled", label: "Cancelled" },
];

/**
 * "Onboarded by" filter choices: the folder's members plus anyone who still has projects here
 * (a removed member's projects stay filterable).
 */
export function onboarderOptions(view) {
  const people = new Map(view.members.filter((m) => m.status === "accepted").map((m) => [m.userId, m.name]));
  for (const p of view.projects) if (p.onboardedBy != null && !people.has(p.onboardedBy)) people.set(p.onboardedBy, p.onboardedByName ?? "Former member");
  return [{ value: "all", label: "Everyone" }, ...[...people].map(([id, name]) => ({ value: String(id), label: name }))];
}

/** The folder's board: one column per stage (set up by admins), one card per onboarded project. */
export default function ExpenseKanban({ ctx }) {
  const { view, isAdmin, run, newProject } = ctx;
  const [query, setQuery] = useState("");
  const [member, setMember] = useState("all");
  const [payment, setPayment] = useState("all");
  const [dragId, setDragId] = useState(null);
  const [addingColumn, setAddingColumn] = useState(false);

  const memberOptions = useMemo(() => onboarderOptions(view), [view]);
  // A choice that no longer exists (member removed, project gone) falls back to everyone.
  const memberValue = memberOptions.some((o) => o.value === member) ? member : "all";

  const q = query.trim().toLowerCase();
  const visible = view.projects.filter(
    (p) =>
      (memberValue === "all" || String(p.onboardedBy) === memberValue) &&
      (payment === "all" || (payment === "due" ? p.toCollect > 0 : p.paymentStatus === payment)) &&
      (!q || [p.name, p.clientName, p.details, p.onboardedByName].some((text) => text?.toLowerCase().includes(q))),
  );

  // Cards whose column was deleted (should not happen) fall into the first column.
  const firstColumnId = view.columns[0]?.id;
  const inColumn = (list, columnId) =>
    list.filter((p) => (view.columns.some((c) => c.id === p.columnId) ? p.columnId : firstColumnId) === columnId).sort((a, b) => a.position - b.position || a.id - b.id);
  const byColumn = (columnId) => inColumn(visible, columnId);

  function drop(columnId, beforeProjectId = null) {
    if (dragId == null) return;
    // Dropped back onto itself: nothing moves.
    if (beforeProjectId === dragId) return setDragId(null);
    // The index counts every card in the column, not only the ones the current filter shows.
    const list = inColumn(view.projects, columnId).filter((p) => p.id !== dragId);
    const index = beforeProjectId == null ? list.length : Math.max(0, list.findIndex((p) => p.id === beforeProjectId));
    setDragId(null);
    run("/projects", "PATCH", { projectId: dragId, move: { columnId, index } });
  }

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <label className="relative min-w-[200px] flex-1 sm:max-w-[320px]">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search projects, clients…"
            className="h-[44px] w-full rounded-xl border border-line bg-white pl-9 pr-3 text-[14px] outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
          />
        </label>
        {isAdmin && <Dropdown label="Onboarded by" value={memberValue} options={memberOptions} onChange={setMember} />}
        <Dropdown label="Payment" value={payment} options={PAYMENT_FILTERS} onChange={setPayment} />
        <div className="ml-auto flex gap-2">
          {isAdmin && (
            <button type="button" onClick={() => setAddingColumn(true)} className="btn-secondary">
              <Plus size={16} /> Column
            </button>
          )}
          <button type="button" onClick={() => newProject()} className="btn-primary">
            <Plus size={16} /> Add project
          </button>
        </div>
      </div>

      <div className="kanban-board custom-scrollbar flex gap-3 overflow-x-auto pb-2">
        {view.columns.map((column, index) => (
          <Column
            key={column.id}
            ctx={ctx}
            column={column}
            projects={byColumn(column.id)}
            isFirst={index === 0}
            isLast={index === view.columns.length - 1}
            dragging={dragId != null}
            onDragStart={setDragId}
            onDragEnd={() => setDragId(null)}
            onDrop={drop}
          />
        ))}
        {addingColumn && <NewColumn onCancel={() => setAddingColumn(false)} onSave={async (body) => (await run("/columns", "POST", body)) && setAddingColumn(false)} />}
      </div>
    </section>
  );
}

function Column({ ctx, column, projects, isFirst, isLast, dragging, onDragStart, onDragEnd, onDrop }) {
  const { view, isAdmin, run, newProject, openProject } = ctx;
  const { confirmDialog, todayDate } = useApp();
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState(false);
  const [over, setOver] = useState(false);
  useCloseOnOutsideClick(menu, () => setMenu(false));

  const total = projects.reduce((sum, p) => sum + (p.cancelledAt ? 0 : p.dealValue), 0);

  function move(step) {
    const ids = view.columns.map((c) => c.id);
    const from = ids.indexOf(column.id);
    ids.splice(from, 1);
    ids.splice(from + step, 0, column.id);
    run("/columns", "PATCH", { order: ids });
  }

  async function deleteProject(project) {
    const ok = await confirmDialog({
      title: `Delete "${project.name}"?`,
      message: project.expenseCount
        ? `Its ${project.expenseCount} expense${project.expenseCount === 1 ? "" : "s"} and receipts will be deleted too. This can't be undone.`
        : "This can't be undone.",
      confirmText: "Delete project",
      variant: "danger",
    });
    if (ok) run(`/projects?projectId=${project.id}`, "DELETE");
  }

  async function remove() {
    setMenu(false);
    const count = view.projects.filter((p) => p.columnId === column.id).length;
    const target = view.columns.find((c) => c.id !== column.id);
    const ok = await confirmDialog({
      title: `Delete "${column.name}"?`,
      message: count ? `Its ${count} project${count === 1 ? "" : "s"} will move to "${target?.name}".` : "This column is empty.",
      confirmText: "Delete column",
      variant: "danger",
    });
    if (ok) run(`/columns?columnId=${column.id}`, "DELETE");
  }

  return (
    <div
      onDragOver={(e) => {
        if (!dragging) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        onDrop(column.id);
      }}
      className={`flex w-[280px] shrink-0 flex-col rounded-2xl border bg-[#f6faf7] transition sm:w-[300px] lg:w-auto lg:min-w-[228px] lg:flex-1 lg:basis-0 ${
        over ? "border-brand-400 bg-[#eaf6ee]" : "border-line"
      }`}
    >
      <div className="h-[4px] rounded-t-2xl" style={{ background: column.color }} />
      {editing ? (
        <div className="p-3">
          <ColumnForm initial={column} onCancel={() => setEditing(false)} onSave={async (body) => (await run("/columns", "PATCH", { columnId: column.id, ...body })) && setEditing(false)} />
        </div>
      ) : (
        <div className="flex items-center gap-2 px-3.5 pb-2 pt-3">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: column.color }} />
          <h3 className="truncate text-[14.5px] font-bold">{column.name}</h3>
          <span className="grid h-[20px] min-w-[20px] place-items-center rounded-full bg-white px-1.5 text-[11.5px] font-semibold text-ink/70 ring-1 ring-line">{projects.length}</span>
          <span className="ml-auto truncate text-[12px] font-semibold text-muted">{formatINR(total)}</span>
          {isAdmin && (
            <div className="relative">
              <button type="button" className="dots-btn" aria-expanded={menu} aria-label="Column options" onClick={(e) => (e.stopPropagation(), setMenu((v) => !v))}>
                <Ellipsis size={17} />
              </button>
              {menu && (
                <div className="menu-popover">
                  <button type="button" onClick={() => (setMenu(false), setEditing(true))}>
                    <Pencil size={16} /> Rename / colour
                  </button>
                  {!isFirst && (
                    <button type="button" onClick={() => (setMenu(false), move(-1))}>
                      <ArrowLeft size={16} /> Move left
                    </button>
                  )}
                  {!isLast && (
                    <button type="button" onClick={() => (setMenu(false), move(1))}>
                      <ArrowRight size={16} /> Move right
                    </button>
                  )}
                  {view.columns.length > 1 && (
                    <>
                      <hr />
                      <button type="button" className="danger" onClick={remove}>
                        <Trash2 size={16} /> Delete column
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div className="flex min-h-[120px] flex-1 flex-col gap-2.5 px-2.5 pb-2.5">
        {projects.map((project) => (
          <Card
            key={project.id}
            ctx={ctx}
            project={project}
            showOwner={isAdmin}
            today={todayDate}
            onOpen={() => openProject(project.id)}
            onDateChange={(field, value) => run("/projects", "PATCH", { projectId: project.id, [field]: value })}
            onDelete={isAdmin ? () => deleteProject(project) : null}
            onDragStart={() => onDragStart(project.id)}
            onDragEnd={onDragEnd}
            onDropBefore={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setOver(false);
              onDrop(column.id, project.id);
            }}
          />
        ))}
        <button
          type="button"
          onClick={() => newProject(column.id)}
          className="mt-auto inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-dashed border-line text-[13px] font-medium text-ink/60 transition hover:border-brand-300 hover:bg-white hover:text-brand-800"
        >
          <Plus size={15} /> Add project
        </button>
      </div>
    </div>
  );
}

/** How a deadline reads on the card: overdue in red, the next 3 days in amber. */
function deadlineTone(deadline, today) {
  if (!deadline || !today) return { className: "", note: "" };
  const days = Math.round((new Date(`${deadline}T00:00:00`) - new Date(`${today}T00:00:00`)) / 86_400_000);
  if (days < 0) return { className: "border-red-200 bg-red-50 text-red-700", note: `${-days}d overdue` };
  if (days === 0) return { className: "border-amber-200 bg-amber-50 text-amber-800", note: "today" };
  if (days <= 3) return { className: "border-amber-200 bg-amber-50 text-amber-800", note: `${days}d left` };
  return { className: "", note: "" };
}

/** A small date chip on a card. Clicking opens the browser's date picker; the card itself does not open. */
function DateChip({ icon: Icon, label, value, min, max, tone = "", note = "", onChange }) {
  const input = useRef(null);
  function open(event) {
    event.stopPropagation();
    try {
      input.current?.showPicker();
    } catch {
      input.current?.focus();
    }
  }
  return (
    <span className="relative min-w-0" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={open}
        title={`${label}: click to change`}
        className={`inline-flex max-w-full items-center gap-1 rounded-md border px-1.5 py-1 text-[11.5px] font-medium transition hover:border-brand-300 hover:bg-[#f2f8f4] ${
          tone || "border-line bg-white text-ink/75"
        }`}
      >
        <Icon size={12} className="shrink-0" />
        <span className="truncate">{value ? formatDay(value) : `Set ${label.toLowerCase()}`}</span>
        {note && <span className="shrink-0 font-bold">· {note}</span>}
      </button>
      <input
        ref={input}
        type="date"
        tabIndex={-1}
        aria-label={label}
        value={value ?? ""}
        min={min || undefined}
        max={max || undefined}
        onChange={(e) => e.target.value !== (value ?? "") && onChange(e.target.value)}
        className="pointer-events-none absolute bottom-0 left-0 h-0 w-0 opacity-0"
      />
    </span>
  );
}

function Card({ ctx, project, showOwner, today, onOpen, onDateChange, onDelete, onDragStart, onDragEnd, onDropBefore }) {
  const [activitiesOpen, setActivitiesOpen] = useState(false);
  // While typing a new activity the card must not be draggable (text selection would start a card drag).
  const [typing, setTyping] = useState(false);
  // A cancelled deal has no deadline pressure.
  const due = project.cancelledAt ? { className: "", note: "" } : deadlineTone(project.deadline, today);
  const overBudget = project.budget > 0 && project.spent > project.budget;
  const showsReceived = !project.cancelledAt && project.dealValue > 0;
  return (
    <article
      draggable={!typing}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDropBefore}
      onClick={onOpen}
      className={`@container cursor-pointer rounded-xl border border-line p-3 shadow-[0_1px_3px_rgba(16,60,35,0.06)] transition hover:border-brand-300 hover:shadow-md active:cursor-grabbing ${
        project.cancelledAt ? "bg-[#fbf7f7] opacity-80" : "bg-white"
      }`}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h4 className="truncate text-[14.5px] font-bold">{project.name}</h4>
          {project.clientName && <p className="truncate text-[12.5px] text-muted">{project.clientName}</p>}
        </div>
        {project.pendingCount + project.paymentPendingCount > 0 && (
          <span
            title={`${project.paymentPendingCount} payment(s) and ${project.pendingCount} expense(s) awaiting review`}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-50 px-1.5 py-0.5 text-[11px] font-bold text-amber-800 ring-1 ring-amber-200"
          >
            <Hourglass size={11} /> {project.pendingCount + project.paymentPendingCount}
          </span>
        )}
      </div>

      {project.details?.trim() && (
        <p
          title={project.details}
          className="mt-1.5 line-clamp-3 whitespace-pre-line break-words rounded-lg bg-[#f6faf7] px-2 py-1.5 text-[12px] leading-snug text-ink/75 ring-1 ring-line/60"
        >
          {project.details.trim()}
        </p>
      )}

      <div className="mt-2">
        <PayStatusBadge project={project} />
      </div>

      {showsReceived && (
        <div className="mt-2.5">
          <div className="mb-1 flex justify-between gap-2 text-[11.5px]">
            <span className="truncate text-muted">
              Received <strong className="text-ink">{formatINR(project.paidTotal)}</strong> / {formatINR(project.dealValue)}
            </span>
            {project.toCollect > 0 && <span className="shrink-0 font-bold text-blue-700">{formatINR(project.toCollect)} due</span>}
          </div>
          <Bar value={project.paidTotal} max={project.dealValue} color="#2b5fd6" />
        </div>
      )}

      {/* On a narrow card the amount already shows in the "Received … / amount" line, so its box gives way. */}
      <div className={`mt-2.5 grid gap-1.5 text-[11px] ${showsReceived ? "grid-cols-2 @min-[250px]:grid-cols-3" : "grid-cols-3"}`}>
        <div className={showsReceived ? "hidden @min-[250px]:block" : ""}>
          <p className="font-semibold uppercase tracking-wide text-muted">Amount</p>
          <p className="truncate text-[13px] font-bold">{formatINR(project.dealValue)}</p>
        </div>
        <div>
          <p className="font-semibold uppercase tracking-wide text-muted">Spent</p>
          <p className={`truncate text-[13px] font-bold ${overBudget ? "text-red-600" : ""}`}>{formatINR(project.spent)}</p>
        </div>
        <div title="Received minus approved spend">
          <p className="font-semibold uppercase tracking-wide text-muted">In hand</p>
          <p className={`truncate text-[13px] font-bold ${project.cashProfit < 0 ? "text-red-600" : "text-brand-800"}`}>{formatINR(project.cashProfit)}</p>
        </div>
      </div>

      {project.budget > 0 && (
        <div className="mt-2.5">
          <div className="mb-1 flex justify-between text-[11px] text-muted">
            <span>Budget used</span>
            <span className={overBudget ? "font-semibold text-red-600" : ""}>{Math.round((project.spent / project.budget) * 100)}% of {formatINR(project.budget)}</span>
          </div>
          <Bar value={project.spent} max={project.budget} color={overBudget ? "#dc2626" : "#2e9e4f"} />
        </div>
      )}

      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <DateChip icon={CalendarDays} label="Start date" value={project.startDate} max={project.deadline} onChange={(value) => onDateChange("startDate", value)} />
        <DateChip
          icon={CalendarClock}
          label="Deadline"
          value={project.deadline}
          min={project.startDate}
          tone={due.className}
          note={due.note}
          onChange={(value) => onDateChange("deadline", value)}
        />
      </div>

      {/* Activities: the project's work items as sub-cards, opened in place. */}
      <div className="mt-2.5" onClick={(e) => e.stopPropagation()}>
        {project.activityCount > 0 ? (
          <button
            type="button"
            onClick={() => setActivitiesOpen((v) => !v)}
            aria-expanded={activitiesOpen}
            className="flex w-full items-center gap-2 rounded-lg bg-[#f4f8f5] px-2 py-1.5 text-left text-[12px] font-semibold text-ink/75 ring-1 ring-line/70 transition hover:bg-[#eaf4ed]"
          >
            <ListChecks size={14} className="shrink-0 text-brand-700" />
            <span className="shrink-0">Activities</span>
            <ActivityProgress done={project.activityDone} total={project.activityCount} />
            <ChevronDown size={14} className={`shrink-0 transition ${activitiesOpen ? "rotate-180" : ""}`} />
          </button>
        ) : (
          !activitiesOpen && (
            <button
              type="button"
              onClick={() => setActivitiesOpen(true)}
              className="inline-flex items-center gap-1 rounded-md px-1 py-0.5 text-[12px] font-semibold text-brand-700 transition hover:bg-[#eaf4ed]"
            >
              <Plus size={13} /> Add activities
            </button>
          )
        )}
        {activitiesOpen && (
          <div className="mt-1.5 rounded-lg bg-[#f7faf8] p-1.5 ring-1 ring-line/60">
            <ActivityList ctx={ctx} project={project} dense onEditingChange={setTyping} />
          </div>
        )}
      </div>

      {(showOwner || onDelete) && (
        <div className="mt-2.5 flex items-center gap-1.5 border-t border-line/70 pt-2 text-[12px] text-muted">
          {showOwner && project.onboardedByName && (
            <>
              <Avatar name={project.onboardedByName} id={project.onboardedBy} size={20} />
              <span className="min-w-0 flex-1 truncate">Onboarded by {project.onboardedByName}</span>
            </>
          )}
          {onDelete && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDelete();
              }}
              title="Delete project"
              aria-label={`Delete ${project.name}`}
              className="ml-auto grid h-7 w-7 shrink-0 place-items-center rounded-md text-ink/45 transition hover:bg-red-50 hover:text-red-600"
            >
              <Trash2 size={15} />
            </button>
          )}
        </div>
      )}
    </article>
  );
}

function ColumnForm({ initial, onSave, onCancel }) {
  const [name, setName] = useState(initial?.name ?? "");
  const [color, setColor] = useState(initial?.color ?? "#64748b");
  const [saving, setSaving] = useState(false);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setSaving(true);
        await onSave({ name, color });
        setSaving(false);
      }}
      className="space-y-2.5"
    >
      <input
        autoFocus
        required
        maxLength={40}
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Column name"
        className="h-10 w-full rounded-lg border border-line bg-white px-3 text-[14px] outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
      />
      <ColorSwatches value={color} onChange={setColor} size={22} />
      <div className="flex gap-2">
        <button type="submit" disabled={saving || !name.trim()} className="btn-primary btn-compact flex-1">
          Save
        </button>
        <button type="button" onClick={onCancel} className="btn-secondary btn-compact" aria-label="Cancel">
          <X size={15} />
        </button>
      </div>
    </form>
  );
}

function NewColumn({ onSave, onCancel }) {
  return (
    <div className="w-[280px] shrink-0 self-start rounded-2xl border border-line bg-white p-3 sm:w-[300px] lg:w-auto lg:min-w-[228px] lg:flex-1 lg:basis-0">
      <p className="mb-2 text-[13px] font-semibold text-ink/70">New column</p>
      <ColumnForm onSave={onSave} onCancel={onCancel} />
    </div>
  );
}
