"use client";

import { useMemo, useState } from "react";
import { Banknote, CalendarClock, CalendarDays, CalendarOff, ChevronLeft, ChevronRight, Plus, Receipt, Search } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import Dropdown from "@/components/ui/Dropdown";
import { parseLocalDate, toLocalDate } from "@/lib/datetime";
import { onboarderOptions } from "./ExpenseKanban";
import { formatDay, formatINR } from "./format";
import { PayStatusBadge, StatusBadge } from "./ui";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const monthTitle = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric" });
const dayTitle = new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

const KINDS = {
  start: { label: "Starts", plural: "Starts", icon: CalendarDays },
  deadline: { label: "Deadline", plural: "Deadlines", icon: CalendarClock },
  payment: { label: "Payment", plural: "Payments", icon: Banknote },
  expense: { label: "Expense", plural: "Expenses", icon: Receipt },
};
const KIND_ORDER = { deadline: 0, start: 1, payment: 2, expense: 3 };

/**
 * The folder's board laid out by date: each project's start date and deadline (in its Kanban stage's colour),
 * plus payments received and expenses. Uses the same data, filters and modals as the Kanban board;
 * dragging a start or deadline to another day changes that date on the card.
 */
export default function ExpenseCalendar({ ctx }) {
  const { view, isAdmin, run, newProject, openProject, openPayment, openExpense } = ctx;
  const { todayDate, notify } = useApp();
  const today = todayDate ?? toLocalDate(new Date());

  const [month, setMonth] = useState(today.slice(0, 7));
  const [selected, setSelected] = useState(today);
  const [query, setQuery] = useState("");
  const [member, setMember] = useState("all");
  const [stage, setStage] = useState("all");
  const [shown, setShown] = useState({ start: true, deadline: true, payment: true, expense: true });
  const [drag, setDrag] = useState(null); // { projectId, field }
  const [overCell, setOverCell] = useState(null);

  const columnById = useMemo(() => new Map(view.columns.map((c) => [c.id, c])), [view.columns]);
  const firstColumn = view.columns[0];
  const columnOf = (project) => columnById.get(project.columnId) ?? firstColumn;

  const memberOptions = useMemo(() => onboarderOptions(view), [view]);
  const stageOptions = useMemo(() => [{ value: "all", label: "All stages" }, ...view.columns.map((c) => ({ value: String(c.id), label: c.name }))], [view.columns]);
  // A choice that no longer exists (member removed, column deleted) falls back to "all".
  const memberValue = memberOptions.some((o) => o.value === member) ? member : "all";
  const stageValue = stageOptions.some((o) => o.value === stage) ? stage : "all";

  // The same project filter as the board, plus the stage.
  const q = query.trim().toLowerCase();
  const projects = view.projects.filter(
    (p) =>
      (memberValue === "all" || String(p.onboardedBy) === memberValue) &&
      (stageValue === "all" || String(columnOf(p)?.id) === stageValue) &&
      (!q || [p.name, p.details, p.onboardedByName].some((text) => text?.toLowerCase().includes(q))),
  );
  const projectById = new Map(projects.map((p) => [p.id, p]));

  const events = (() => {
    const list = [];
    for (const p of projects) {
      if (p.startDate) list.push({ key: `s${p.id}`, kind: "start", date: p.startDate, project: p });
      if (p.deadline) list.push({ key: `d${p.id}`, kind: "deadline", date: p.deadline, project: p });
    }
    for (const x of view.payments) {
      const p = projectById.get(x.projectId);
      if (p && x.paymentDate && x.status !== "rejected") list.push({ key: `p${x.id}`, kind: "payment", date: x.paymentDate.slice(0, 10), project: p, payment: x, amount: x.amount, status: x.status });
    }
    for (const e of view.expenses) {
      const p = projectById.get(e.projectId);
      if (p && e.expenseDate && e.status !== "rejected") list.push({ key: `e${e.id}`, kind: "expense", date: e.expenseDate.slice(0, 10), project: p, expense: e, amount: e.amount, status: e.status, title: e.title });
    }
    return list;
  })();

  const byDate = (() => {
    const map = new Map();
    for (const event of events) {
      if (!shown[event.kind]) continue;
      map.set(event.date, [...(map.get(event.date) ?? []), event]);
    }
    for (const list of map.values()) list.sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.project.name.localeCompare(b.project.name));
    return map;
  })();

  const undated = projects.filter((p) => !p.startDate || !p.deadline);

  // Month grid, weeks starting Monday.
  const first = parseLocalDate(`${month}-01`);
  const lead = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const cells = Array.from({ length: Math.ceil((lead + daysInMonth) / 7) * 7 }, (_, i) => toLocalDate(new Date(first.getFullYear(), first.getMonth(), 1 - lead + i)));

  function shiftMonth(step) {
    const d = new Date(first.getFullYear(), first.getMonth() + step, 1);
    setMonth(toLocalDate(d).slice(0, 7));
  }
  function goToday() {
    setMonth(today.slice(0, 7));
    setSelected(today);
  }

  function dropOn(date) {
    setOverCell(null);
    if (!drag) return;
    const project = view.projects.find((p) => p.id === drag.projectId);
    setDrag(null);
    if (!project || project[drag.field] === date) return;
    if (drag.field === "startDate" && project.deadline && date > project.deadline) return notify("The start date can't be after the deadline.");
    if (drag.field === "deadline" && project.startDate && date < project.startDate) return notify("The deadline can't be before the start date.");
    run("/projects", "PATCH", { projectId: project.id, [drag.field]: date });
  }

  const selectedEvents = byDate.get(selected) ?? [];

  return (
    <section className="space-y-3">
      {/* Filters: the same ones as the board, so both views show the same projects. */}
      <div className="flex flex-wrap items-center gap-2.5">
        <label className="relative min-w-[200px] flex-1 sm:max-w-[320px]">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search projects…"
            className="h-[44px] w-full rounded-xl border border-line bg-white pl-9 pr-3 text-[14px] outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
          />
        </label>
        {isAdmin && <Dropdown label="Onboarded by" value={memberValue} options={memberOptions} onChange={setMember} />}
        <Dropdown label="Stage" value={stageValue} options={stageOptions} onChange={setStage} />
        <button type="button" onClick={() => newProject(null, { startDate: selected })} className="btn-primary ml-auto">
          <Plus size={16} /> Add project
        </button>
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="panel min-w-0 p-3 sm:p-4">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => shiftMonth(-1)} className="dots-btn" aria-label="Previous month">
                <ChevronLeft size={18} />
              </button>
              <button type="button" onClick={() => shiftMonth(1)} className="dots-btn" aria-label="Next month">
                <ChevronRight size={18} />
              </button>
            </div>
            <h3 className="text-[17px] font-bold">{monthTitle.format(first)}</h3>
            <button type="button" onClick={goToday} className="btn-secondary btn-compact">
              Today
            </button>
            <div className="ml-auto flex flex-wrap gap-1.5">
              {Object.entries(KINDS).map(([kind, { plural, icon: Icon }]) => (
                <button
                  key={kind}
                  type="button"
                  aria-pressed={shown[kind]}
                  onClick={() => setShown((s) => ({ ...s, [kind]: !s[kind] }))}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[12.5px] font-semibold transition ${
                    shown[kind] ? "border-brand-300 bg-[#eaf6ee] text-brand-900" : "border-line bg-white text-ink/45 line-through"
                  }`}
                >
                  <Icon size={14} /> {plural}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-line">
            <div className="grid grid-cols-7 bg-[#f4f7f5] text-center text-[11.5px] font-semibold text-ink/70 sm:text-[12.5px]">
              {WEEKDAYS.map((d) => (
                <div key={d} className="border-r border-line py-2 last:border-r-0">
                  {d}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7">
              {cells.map((cell) => {
                const list = byDate.get(cell) ?? [];
                const inMonth = cell.startsWith(month);
                const isToday = cell === today;
                const isSelected = cell === selected;
                return (
                  <div
                    key={cell}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelected(cell)}
                    onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), setSelected(cell))}
                    onDragOver={(e) => {
                      if (!drag) return;
                      e.preventDefault();
                      setOverCell(cell);
                    }}
                    onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setOverCell((c) => (c === cell ? null : c))}
                    onDrop={(e) => {
                      e.preventDefault();
                      dropOn(cell);
                    }}
                    className={`group flex min-h-[64px] min-w-0 cursor-pointer flex-col gap-1 border-r border-t border-line p-1 outline-none transition [&:nth-child(7n)]:border-r-0 sm:min-h-[112px] sm:p-1.5 ${
                      overCell === cell
                        ? "bg-[#dff2e5] ring-2 ring-inset ring-brand-400"
                        : isSelected
                          ? "bg-[#f0f8f2] ring-2 ring-inset ring-brand-300"
                          : inMonth
                            ? "bg-white hover:bg-[#f7faf8]"
                            : "bg-[#fafbfa] hover:bg-[#f4f7f5]"
                    }`}
                  >
                    <div className="flex items-center justify-center sm:justify-between">
                      <span
                        className={`grid h-[22px] w-[22px] place-items-center rounded-full text-[11.5px] font-medium sm:h-[24px] sm:w-[24px] sm:text-[12.5px] ${
                          isToday ? "bg-brand-700 font-bold text-white" : inMonth ? "text-ink" : "text-ink/30"
                        }`}
                      >
                        {Number(cell.slice(8))}
                      </span>
                      {list.length > 0 && <span className="hidden text-[11px] font-semibold text-muted sm:inline">{list.length}</span>}
                    </div>

                    {/* Phones: dots only. Wider: up to three chips, the rest in the day panel. */}
                    {list.length > 0 && (
                      <div className="flex flex-wrap justify-center gap-0.5 sm:hidden">
                        {list.slice(0, 4).map((event) => (
                          <span key={event.key} className="h-1.5 w-1.5 rounded-full" style={{ background: chipColor(event, columnOf) }} />
                        ))}
                      </div>
                    )}
                    <div className="hidden min-w-0 flex-col gap-0.5 sm:flex">
                      {list.slice(0, 3).map((event) => (
                        <EventChip
                          key={event.key}
                          event={event}
                          column={columnOf(event.project)}
                          today={today}
                          onOpen={() => openEvent(event, ctx)}
                          onDragStart={(field) => setDrag({ projectId: event.project.id, field })}
                          onDragEnd={() => (setDrag(null), setOverCell(null))}
                        />
                      ))}
                      {list.length > 3 && <span className="px-1 text-[11px] font-semibold text-brand-700">+{list.length - 3} more</span>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <p className="mt-2 text-[11.5px] text-muted">Drag a start date or deadline to another day to reschedule it. Colours follow the Kanban stage.</p>
        </div>

        {/* The selected day, and projects still missing dates. */}
        <aside className="space-y-3">
          <div className="panel p-3 sm:p-4">
            <div className="mb-2.5 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11.5px] font-semibold uppercase tracking-wider text-brand-700">
                  {selectedEvents.length} item{selectedEvents.length === 1 ? "" : "s"}
                </p>
                <h3 className="text-[16px] font-bold leading-snug">{dayTitle.format(parseLocalDate(selected))}</h3>
              </div>
              <button type="button" onClick={() => newProject(null, { startDate: selected })} className="btn-secondary btn-compact shrink-0" title="Add a project starting this day">
                <Plus size={15} /> Project
              </button>
            </div>
            {selectedEvents.length === 0 ? (
              <div className="empty-view">Nothing on this day.</div>
            ) : (
              <ul className="custom-scrollbar max-h-[460px] space-y-2 overflow-y-auto pr-0.5">
                {selectedEvents.map((event) => (
                  <li key={event.key}>
                    <AgendaRow event={event} column={columnOf(event.project)} today={today} onOpen={() => openEvent(event, ctx)} />
                  </li>
                ))}
              </ul>
            )}
          </div>

          {undated.length > 0 && (
            <div className="panel p-3 sm:p-4">
              <p className="mb-2 flex items-center gap-1.5 text-[13px] font-bold">
                <CalendarOff size={15} className="text-muted" /> Missing dates ({undated.length})
              </p>
              <ul className="custom-scrollbar max-h-[220px] space-y-1 overflow-y-auto">
                {undated.map((p) => (
                  <li key={p.id}>
                    <button type="button" onClick={() => openProject(p.id)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition hover:bg-[#f6faf7]">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: columnOf(p)?.color }} />
                      <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{p.name}</span>
                      <span className="shrink-0 text-[11.5px] text-muted">{!p.startDate && !p.deadline ? "No dates" : !p.startDate ? "No start" : "No deadline"}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>
    </section>
  );
}

function openEvent(event, ctx) {
  if (event.kind === "payment") ctx.openPayment(event.payment);
  else if (event.kind === "expense") ctx.openExpense(event.expense);
  else ctx.openProject(event.project.id);
}

function chipColor(event, columnOf) {
  if (event.kind === "payment") return "#059669";
  if (event.kind === "expense") return "#d97706";
  return columnOf(event.project)?.color ?? "#64748b";
}

function isOverdue(event, today) {
  return event.kind === "deadline" && !event.project.cancelledAt && event.date < today;
}

/** A compact line inside a day cell. Start and deadline chips can be dragged to another day. */
function EventChip({ event, column, today, onOpen, onDragStart, onDragEnd }) {
  const { icon: Icon } = KINDS[event.kind];
  const projectDate = event.kind === "start" || event.kind === "deadline";
  const overdue = isOverdue(event, today);
  const color = event.kind === "payment" ? "#059669" : event.kind === "expense" ? "#d97706" : column?.color ?? "#64748b";
  const text =
    event.kind === "payment" ? `${formatINR(event.amount)} · ${event.project.name}` : event.kind === "expense" ? `${formatINR(event.amount)} · ${event.title}` : event.project.name;

  return (
    <button
      type="button"
      draggable={projectDate}
      onDragStart={(e) => {
        e.stopPropagation();
        e.dataTransfer.effectAllowed = "move";
        onDragStart(event.kind === "start" ? "startDate" : "deadline");
      }}
      onDragEnd={onDragEnd}
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
      title={`${KINDS[event.kind].label}: ${event.project.name}${event.kind === "expense" ? ` – ${event.title}` : ""}${projectDate ? ` (${column?.name})` : ""}`}
      className={`flex w-full min-w-0 items-center gap-1 rounded-md border-l-[3px] px-1.5 py-[3px] text-left text-[11.5px] font-medium transition hover:brightness-95 ${
        overdue ? "bg-red-50 text-red-700" : "bg-[#f3f6f4] text-ink/85"
      } ${event.project.cancelledAt ? "line-through opacity-60" : ""} ${event.status === "pending" ? "border-dashed" : ""} ${projectDate ? "cursor-grab active:cursor-grabbing" : ""}`}
      style={{ borderLeftColor: overdue ? "#dc2626" : color }}
    >
      <Icon size={11} className="shrink-0" style={{ color: overdue ? "#dc2626" : color }} />
      <span className="truncate">{text}</span>
    </button>
  );
}

/** A full row in the day panel. */
function AgendaRow({ event, column, today, onOpen }) {
  const { label, icon: Icon } = KINDS[event.kind];
  const overdue = isOverdue(event, today);
  const p = event.project;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group flex w-full items-start gap-2.5 rounded-xl border border-line/80 bg-[#fbfdfb] p-2.5 text-left transition hover:border-brand-300 hover:bg-[#f3f9f5]"
    >
      <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg" style={{ background: `${column?.color ?? "#64748b"}1f`, color: column?.color }}>
        <Icon size={15} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className={`rounded px-1.5 py-0.5 font-semibold ${overdue ? "bg-red-100 text-red-700" : "bg-ink/5 text-ink/70"}`}>
            {label}
            {overdue ? " · overdue" : ""}
          </span>
          <span className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-semibold text-ink/70 ring-1 ring-line">
            <span className="h-2 w-2 rounded-full" style={{ background: column?.color }} />
            {column?.name}
          </span>
          {event.status && <StatusBadge status={event.status} />}
        </div>
        <p className={`mt-1 truncate text-[14px] font-semibold ${p.cancelledAt ? "line-through opacity-60" : ""}`}>{event.kind === "expense" ? event.title : p.name}</p>
        <p className="truncate text-[12px] text-muted">
          {event.kind === "expense"
            ? p.name
            : event.kind === "start" && p.deadline
              ? `Due ${formatDay(p.deadline)}`
              : event.kind === "deadline" && p.startDate
                ? `Started ${formatDay(p.startDate)}`
                : "—"}
        </p>
        {(event.kind === "start" || event.kind === "deadline") && (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11.5px]">
            <PayStatusBadge project={p} />
            {p.dealValue > 0 && (
              <span className="text-muted">
                {formatINR(p.paidTotal)} / {formatINR(p.dealValue)}
              </span>
            )}
          </div>
        )}
      </div>
      {event.amount != null && (
        <span className={`shrink-0 text-[13.5px] font-bold ${event.kind === "payment" ? "text-emerald-700" : "text-ink"}`}>{formatINR(event.amount, true)}</span>
      )}
    </button>
  );
}
