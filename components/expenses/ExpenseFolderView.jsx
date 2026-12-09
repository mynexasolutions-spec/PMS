"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowLeftRight, Banknote, BarChart3, CalendarDays, MessagesSquare, HandCoins, Hourglass, IndianRupee, Kanban, Settings2, StickyNote, TrendingUp, Users, Wallet } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import Greeting from "@/components/overview/Greeting";
import { request, upload } from "@/lib/api";
import AiExpenseAssistant from "./AiExpenseAssistant";
import ExpenseCalendar from "./ExpenseCalendar";
import ExpenseChatTab from "./ExpenseChatTab";
import ExpenseKanban from "./ExpenseKanban";
import ExpenseFormModal from "./ExpenseFormModal";
import ExpenseProjectModal from "./ExpenseProjectModal";
import ProjectStickyTab from "@/components/projects/ProjectStickyTab";
import ExpenseSettingsTab from "./ExpenseSettingsTab";
import ExpenseSummaryTab from "./ExpenseSummaryTab";
import ExpenseTeamTab from "./ExpenseTeamTab";
import PaymentFormModal from "./PaymentFormModal";
import TransactionsTab from "./TransactionsTab";
import { formatINR } from "./format";

const TABS = [
  { id: "kanban", label: "Kanban Board", icon: Kanban },
  { id: "calendar", label: "Calendar", icon: CalendarDays },
  { id: "chat", label: "Project Chat", icon: MessagesSquare },
  { id: "sticky", label: "Sticky Notes", icon: StickyNote },
  { id: "transactions", label: "Transactions", icon: ArrowLeftRight },
  { id: "summary", label: "Summary", icon: BarChart3 },
  { id: "team", label: "Team", icon: Users },
  { id: "settings", label: "Folder settings", icon: Settings2, adminOnly: true, iconOnly: true },
];

// Old links (notifications, bookmarks) still open the right list, pre-filtered.
const LEGACY_TABS = { payments: "in", expenses: "out" };

function Kpi({ label, value, icon: Icon, tone }) {
  return (
    <div className="panel flex items-center gap-3 p-3.5 sm:p-4">
      <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${tone}`}>
        <Icon size={19} />
      </div>
      <div className="min-w-0">
        <p className="truncate text-[19px] font-extrabold leading-none tracking-tight sm:text-[21px]">{value}</p>
        <p className="mt-1 truncate text-[12px] font-medium text-muted">{label}</p>
      </div>
    </div>
  );
}

/** One expense folder. Admins see and manage everything; members see only the projects they onboarded. */
export default function ExpenseFolderView({ folderId, initialTab = "kanban" }) {
  const { notify, currentUser } = useApp();
  const [view, setView] = useState(null);
  const [missing, setMissing] = useState(false);
  const [tab, setTab] = useState(LEGACY_TABS[initialTab] ? "transactions" : TABS.some((t) => t.id === initialTab) ? initialTab : "kanban");
  const initialKind = LEGACY_TABS[initialTab] ?? "all";
  const [projectModal, setProjectModal] = useState(null); // { projectId } or { columnId, defaults } for a new one
  const [expenseModal, setExpenseModal] = useState(null); // { expense } or { projectId } for a new one
  const [paymentModal, setPaymentModal] = useState(null);
  const [chatUnread, setChatUnread] = useState(null); // live count from the chat tab / poll; null = use the folder's // { payment } or { projectId } for a new one

  const load = useCallback(async () => {
    const { ok, data } = await request(`/api/expense-folders/${folderId}`);
    if (ok && data) setView(data);
    else setMissing(true);
  }, [folderId]);

  useEffect(() => {
    load();
  }, [load]);

  // Keep the Project Chat badge fresh while another tab is open (the chat tab reports its own count).
  useEffect(() => {
    if (tab === "chat") return;
    const timer = setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      const { ok, data } = await request(`/api/expense-folders/${folderId}/chat?summary=1`);
      if (ok && typeof data?.unread === "number") setChatUnread(data.unread);
    }, 20000);
    return () => clearInterval(timer);
  }, [folderId, tab]);

  /** Sends a change; every endpoint answers with the whole folder, which replaces the page's state. */
  async function run(url, method, body) {
    const { ok, data } = await request(`/api/expense-folders/${folderId}${url}`, method, body);
    if (!ok) {
      notify(data?.error ?? "Something went wrong.");
      return false;
    }
    if (data?.folder) setView(data);
    return true;
  }

  async function runForm(formData, kind = "expenses") {
    const { ok, data } = await upload(`/api/expense-folders/${folderId}/${kind}`, formData);
    if (!ok) {
      notify(data?.error ?? "Could not save.");
      return false;
    }
    if (data?.folder) setView(data);
    return true;
  }

  function selectTab(id) {
    setTab(id);
    window.history.replaceState(null, "", `/expenses/${folderId}${id === "kanban" ? "" : `?tab=${id}`}`);
  }

  if (missing) {
    return (
      <div className="space-y-4 px-3.5 pb-6 pt-3 sm:px-5 sm:pt-4 md:px-[30px]">
        <Link href="/expenses" className="inline-flex items-center gap-1.5 text-[14px] font-medium text-brand-700 hover:underline">
          <ArrowLeft size={15} /> All folders
        </Link>
        <div className="empty-view">This expense folder doesn&apos;t exist, was hidden, or you are not a member of it.</div>
      </div>
    );
  }
  if (!view) return <div className="px-5 pt-6 md:px-[30px]"><div className="empty-view">Loading…</div></div>;

  const isAdmin = view.myRole === "admin";
  const tabs = TABS.filter((t) => !t.adminOnly || isAdmin);
  const activeTab = tabs.some((t) => t.id === tab) ? tab : "kanban";

  const sum = (key) => view.projects.reduce((total, p) => total + p[key], 0);
  const live = view.projects.filter((p) => !p.cancelledAt);
  const dealValue = live.reduce((total, p) => total + p.dealValue, 0);
  const received = sum("received");
  const toCollect = sum("toCollect");
  const spent = sum("spent");
  const cashProfit = received - spent;
  const pending = view.expenses.filter((e) => e.status === "pending");
  const pendingPayments = view.payments.filter((x) => x.status === "pending");
  const unreadChats = chatUnread ?? view.chatUnread ?? 0;

  const ctx = {
    view,
    isAdmin,
    currentUser,
    run,
    runForm,
    openProject: (projectId) => setProjectModal({ projectId }),
    newProject: (columnId = null, defaults = null) => setProjectModal({ columnId, defaults }),
    openExpense: (expense) => setExpenseModal({ expense }),
    newExpense: (projectId = null, receiptFile = null) => setExpenseModal({ projectId, receiptFile }),
    openPayment: (payment) => setPaymentModal({ payment }),
    newPayment: (projectId = null, defaults = null) => setPaymentModal({ projectId, defaults: defaults && { ...defaults, projectId } }),
  };

  return (
    <div className="wide-type space-y-3 px-3.5 pb-6 pt-3 sm:space-y-[14px] sm:px-5 sm:pt-4 md:px-[30px]">
      <Link href="/expenses" className="relative z-10 inline-flex items-center gap-1.5 text-[13.5px] font-medium text-brand-700 hover:underline sm:text-[14px]">
        <ArrowLeft size={15} /> All folders
      </Link>
      <Greeting
        showWave={false}
        showQuote={false}
        title={view.folder.name}
        subtitle={view.folder.description || (isAdmin ? "Every project and expense in this folder." : "Your onboarded projects and their expenses.")}
      />

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3">
        <Kpi label={`Total project amount · ${live.length} project${live.length === 1 ? "" : "s"}`} value={formatINR(dealValue)} icon={IndianRupee} tone="bg-purple-50 text-purple-600" />
        <Kpi label="Received" value={formatINR(received)} icon={HandCoins} tone="bg-emerald-50 text-emerald-600" />
        <Kpi label="Still to collect" value={formatINR(toCollect)} icon={Banknote} tone="bg-blue-50 text-blue-600" />
        <Kpi label="Spent (approved)" value={formatINR(spent)} icon={Wallet} tone="bg-amber-50 text-amber-600" />
        <Kpi label="Profit in hand" value={formatINR(cashProfit)} icon={TrendingUp} tone={cashProfit < 0 ? "bg-red-50 text-red-600" : "bg-emerald-50 text-emerald-600"} />
        <Kpi
          label={isAdmin ? "Awaiting your review" : "Waiting for review"}
          value={`${pending.length + pendingPayments.length}`}
          icon={Hourglass}
          tone="bg-orange-50 text-orange-600"
        />
      </div>

      <div className="flex items-center gap-1.5 rounded-2xl border border-line bg-white p-1.5 shadow-2xs">
      <div role="tablist" className="no-scrollbar flex min-w-0 flex-1 gap-1.5 overflow-x-auto">
        {tabs.filter((t) => !t.iconOnly).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeTab === id}
            onClick={() => selectTab(id)}
            className={`inline-flex h-10 shrink-0 items-center gap-2 rounded-xl px-3.5 text-[14px] font-semibold transition ${
              activeTab === id ? "bg-[#cdeed4] text-ink" : "text-ink/70 hover:bg-[#f2f8f4]"
            }`}
          >
            <Icon size={17} />
            {label}
            {id === "chat" && unreadChats > 0 && (
              <span className="grid h-[20px] min-w-[20px] place-items-center rounded-full bg-brand-600 px-1.5 text-[11px] font-bold text-white">{unreadChats > 99 ? "99+" : unreadChats}</span>
            )}
            {isAdmin && id === "transactions" && pending.length + pendingPayments.length > 0 && (
              <span className="grid h-[20px] min-w-[20px] place-items-center rounded-full bg-amber-200 px-1.5 text-[11px] font-bold text-amber-900">
                {pending.length + pendingPayments.length}
              </span>
            )}
          </button>
        ))}
      </div>
        {tabs
          .filter((t) => t.iconOnly)
          .map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-pressed={activeTab === id}
              aria-label={label}
              title={label}
              onClick={() => selectTab(id)}
              className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl transition ${
                activeTab === id ? "bg-[#cdeed4] text-ink" : "text-ink/70 hover:bg-[#f2f8f4] hover:text-ink"
              }`}
            >
              <Icon size={18} />
            </button>
          ))}
        <AiExpenseAssistant folderId={folderId} folderName={view.folder.name} isAdmin={isAdmin} onChanged={(next) => (next?.folder ? setView(next) : load())} onScanReceipt={(file) => setExpenseModal({ receiptFile: file })} />
      </div>

      {activeTab === "kanban" && <ExpenseKanban ctx={ctx} />}
      {activeTab === "calendar" && <ExpenseCalendar ctx={ctx} />}
      {activeTab === "chat" && <ExpenseChatTab ctx={ctx} onUnreadChange={setChatUnread} />}
      {activeTab === "sticky" && <ProjectStickyTab expenseFolder={{ id: view.folder.id, name: view.folder.name }} isAdmin={isAdmin} />}
      {activeTab === "transactions" && <TransactionsTab ctx={ctx} initialKind={initialKind} />}
      {activeTab === "summary" && <ExpenseSummaryTab ctx={ctx} />}
      {activeTab === "team" && <ExpenseTeamTab ctx={ctx} />}
      {activeTab === "settings" && isAdmin && <ExpenseSettingsTab ctx={ctx} />}

      {projectModal && <ExpenseProjectModal ctx={ctx} {...projectModal} onClose={() => setProjectModal(null)} />}
      {expenseModal && <ExpenseFormModal ctx={ctx} {...expenseModal} onClose={() => setExpenseModal(null)} />}
      {paymentModal && <PaymentFormModal ctx={ctx} {...paymentModal} onClose={() => setPaymentModal(null)} />}
    </div>
  );
}
