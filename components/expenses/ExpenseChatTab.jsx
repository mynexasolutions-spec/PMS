"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ChevronDown, ExternalLink, Loader2, Maximize2, MessagesSquare, Minimize2, Search, SendHorizontal, ShieldCheck, Trash2, Users } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import Avatar from "@/components/ui/Avatar";
import { request } from "@/lib/api";

const LIST_POLL_MS = 6000;
const CHAT_POLL_MS = 3000;

/** SQLite timestamps are UTC "YYYY-MM-DD HH:MM:SS". */
const toDate = (value) => (value ? new Date(`${String(value).replace(" ", "T")}Z`) : null);
const clock = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit" });
const shortDay = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short" });
const longDay = new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

function listTime(value) {
  const d = toDate(value);
  if (!d) return "";
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return clock.format(d);
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return shortDay.format(d);
}

function dayLabel(value) {
  const d = toDate(value);
  if (!d) return "";
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return "Today";
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return longDay.format(d);
}

/** Focuses without moving the page (and not on touch screens, where it would pop the keyboard up). */
function focusQuietly(el) {
  if (!el || window.matchMedia("(pointer: coarse)").matches) return;
  el.focus({ preventScroll: true });
}

/** Runs `fn` every `ms` while the page is visible (and once when it becomes visible again). */
function usePoll(fn, ms, active = true) {
  const saved = useRef(fn);
  saved.current = fn;
  useEffect(() => {
    if (!active) return;
    const tick = () => document.visibilityState === "visible" && saved.current();
    const timer = setInterval(tick, ms);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [ms, active]);
}

/**
 * Project Chat: every project on the board has its own group, made automatically, with the person who
 * onboarded it and the folder's admins. List of groups on the left, the open conversation on the right.
 */
export default function ExpenseChatTab({ ctx, onUnreadChange }) {
  const { view, currentUser, openProject } = ctx;
  const folderId = view.folder.id;
  const [chats, setChats] = useState(null);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [openId, setOpenId] = useState(() => {
    if (typeof window === "undefined") return null;
    const id = Number(new URLSearchParams(window.location.search).get("project"));
    return Number.isInteger(id) && id > 0 ? id : null;
  });

  const loadChats = useCallback(async () => {
    const { ok, data } = await request(`/api/expense-folders/${folderId}/chat`);
    if (ok && Array.isArray(data?.chats)) {
      setChats(data.chats);
      onUnreadChange?.(data.chats.reduce((sum, c) => sum + c.unread, 0));
    }
  }, [folderId, onUnreadChange]);

  useEffect(() => {
    loadChats();
  }, [loadChats]);
  usePoll(loadChats, LIST_POLL_MS);

  // Board changes (a project added, renamed or moved) show up in the list right away.
  useEffect(() => {
    loadChats();
  }, [view.projects.length, loadChats]);

  // Full-screen view: Esc leaves it, and the page behind does not scroll.
  useEffect(() => {
    if (!expanded) return;
    const onKey = (e) => e.key === "Escape" && !document.querySelector("[role=dialog]") && setExpanded(false);
    const previous = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.documentElement.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [expanded]);
  const expandButton = (
    <button
      type="button"
      onClick={() => setExpanded((v) => !v)}
      title={expanded ? "Exit full screen (Esc)" : "Full screen"}
      aria-label={expanded ? "Exit full screen" : "Open chat full screen"}
      aria-pressed={expanded}
      className="dots-btn shrink-0"
    >
      {expanded ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
    </button>
  );

  const columnById = useMemo(() => new Map(view.columns.map((c) => [c.id, c])), [view.columns]);
  const stageOf = (chat) => columnById.get(chat.columnId) ?? view.columns[0];

  function open(id) {
    setOpenId(id);
    // Opening clears the badge at once; the server marks it read when the messages load.
    setChats((list) => list?.map((c) => (c.id === id ? { ...c, unread: 0 } : c)));
    window.history.replaceState(null, "", `/expenses/${folderId}?tab=chat&project=${id}`);
  }

  const q = query.trim().toLowerCase();
  const shown = (chats ?? []).filter((c) => !q || [c.name, c.clientName, c.onboardedByName, c.last?.body].some((t) => t?.toLowerCase().includes(q)));
  const current = chats?.find((c) => c.id === openId) ?? null;

  return (
    <>
    {expanded && <div className="fixed inset-0 z-[74] bg-ink/30 backdrop-blur-[2px]" onClick={() => setExpanded(false)} aria-hidden="true" />}
    <section
      className={`chat-panel grid overflow-hidden p-0 md:grid-cols-[300px_minmax(0,1fr)] lg:grid-cols-[340px_minmax(0,1fr)] min-[1920px]:grid-cols-[400px_minmax(0,1fr)] min-[2560px]:grid-cols-[480px_minmax(0,1fr)] ${
        expanded
          ? "fixed inset-0 z-[75] h-dvh bg-white sm:inset-3 sm:h-[calc(100dvh-1.5rem)] sm:rounded-2xl sm:border sm:border-line sm:shadow-2xl"
          : "panel h-[calc(100dvh-200px)] min-h-[520px] min-[1920px]:max-h-[1100px]"
      }`}
    >
      {/* ---------- groups ---------- */}
      <aside className={`min-h-0 flex-col border-line md:flex md:border-r ${current ? "hidden" : "flex"}`}>
        <div className="shrink-0 border-b border-line p-3 sm:p-4">
          <div className="mb-2.5 flex items-center gap-2">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-50 text-brand-700">
              <MessagesSquare size={18} />
            </span>
            <div className="min-w-0">
              <h3 className="text-[15.5px] font-bold leading-tight">Project chats</h3>
              <p className="text-[12px] text-muted">{chats ? `${chats.length} group${chats.length === 1 ? "" : "s"}` : "Loading…"}</p>
            </div>
            <span className="ml-auto">{expandButton}</span>
          </div>
          <label className="relative block">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search chats…"
              className="h-10 w-full rounded-xl border border-line bg-[#f8faf9] pl-9 pr-3 text-[14px] outline-none transition focus:border-brand-500 focus:bg-white focus:ring-2 focus:ring-brand-200"
            />
          </label>
        </div>

        <ul className="custom-scrollbar min-h-0 flex-1 overflow-y-auto p-1.5">
          {!chats ? (
            <li className="flex items-center justify-center gap-2 py-10 text-[13px] text-muted">
              <Loader2 size={15} className="animate-spin" /> Loading chats…
            </li>
          ) : shown.length === 0 ? (
            <li className="px-4 py-10 text-center text-[13px] text-muted">
              {chats.length ? "No chat matches your search." : "No projects yet. Every project you add gets its own chat group automatically."}
            </li>
          ) : (
            shown.map((chat) => {
              const stage = stageOf(chat);
              const active = chat.id === openId;
              const mine = chat.last?.userId === currentUser.id;
              return (
                <li key={chat.id}>
                  <button
                    type="button"
                    onClick={() => open(chat.id)}
                    className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition ${active ? "bg-[#e3f4e8]" : "hover:bg-[#f3f8f5]"}`}
                  >
                    <ProjectBadge name={chat.name} color={stage?.color} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2">
                        <p className={`min-w-0 flex-1 truncate text-[14px] ${chat.unread ? "font-bold" : "font-semibold"}`}>{chat.name}</p>
                        <span className={`shrink-0 text-[11px] ${chat.unread ? "font-bold text-brand-700" : "text-muted"}`}>{listTime(chat.last?.createdAt ?? chat.createdAt)}</span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-2">
                        <p className={`min-w-0 flex-1 truncate text-[12.5px] ${chat.unread ? "font-semibold text-ink/85" : "text-muted"}`}>
                          {chat.last ? (
                            <>
                              <span className="text-ink/60">{mine ? "You" : chat.last.userName.split(" ")[0]}: </span>
                              {chat.last.body}
                            </>
                          ) : (
                            <span className="italic">Group created · {chat.onboardedByName ?? "—"} + admins</span>
                          )}
                        </p>
                        {chat.unread > 0 && (
                          <span className="grid h-[20px] min-w-[20px] shrink-0 place-items-center rounded-full bg-brand-600 px-1.5 text-[11px] font-bold text-white">
                            {chat.unread > 99 ? "99+" : chat.unread}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                </li>
              );
            })
          )}
        </ul>
      </aside>

      {/* ---------- conversation ---------- */}
      <div className={`min-h-0 min-w-0 flex-col md:flex ${current ? "flex" : "hidden"}`}>
        {current ? (
          <ChatWindow
            key={current.id}
            folderId={folderId}
            chat={current}
            stage={stageOf(current)}
            isAdmin={ctx.isAdmin}
            onBack={() => {
              setOpenId(null);
              window.history.replaceState(null, "", `/expenses/${folderId}?tab=chat`);
            }}
            onOpenProject={() => openProject(current.id)}
            onActivity={loadChats}
            expandButton={expandButton}
          />
        ) : (
          <div className="grid flex-1 place-items-center bg-[#f6f8f7] p-6 text-center">
            <div className="max-w-[340px]">
              <span className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-white text-brand-700 shadow-sm ring-1 ring-line">
                <MessagesSquare size={26} />
              </span>
              <p className="text-[15.5px] font-bold">Pick a project chat</p>
              <p className="mt-1 text-[13px] text-muted">
                Every project gets its own private group: the person who onboarded it and the folder admins. Talk payments, scope and updates right next to the numbers.
              </p>
            </div>
          </div>
        )}
      </div>
    </section>
    </>
  );
}

function ProjectBadge({ name, color = "#64748b", size = "h-11 w-11 text-[16px]" }) {
  return (
    <span className={`grid shrink-0 place-items-center rounded-xl font-bold text-white shadow-xs ${size}`} style={{ background: color }}>
      {name.trim().charAt(0).toUpperCase() || "#"}
    </span>
  );
}

function ChatWindow({ folderId, chat, stage, isAdmin, onBack, onOpenProject, onActivity, expandButton }) {
  const { currentUser, notify, confirmDialog } = useApp();
  const [messages, setMessages] = useState(null);
  const [people, setPeople] = useState([]);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [atBottom, setAtBottom] = useState(true);
  const [newBelow, setNewBelow] = useState(false);
  const scroller = useRef(null);
  const input = useRef(null);
  const atBottomRef = useRef(true);

  const scrollDown = useCallback((smooth = false) => {
    const el = scroller.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
    setNewBelow(false);
  }, []);

  const load = useCallback(async () => {
    const { ok, data } = await request(`/api/expense-folders/${folderId}/chat?projectId=${chat.id}`);
    if (!ok || !Array.isArray(data?.messages)) {
      setMessages((m) => m ?? []);
      return;
    }
    setPeople(data.people ?? []);
    setMessages((previous) => {
      const next = data.messages;
      if (previous && previous.length === next.length && previous.at(-1)?.id === next.at(-1)?.id) return previous;
      const grew = previous && next.length && next.at(-1)?.id !== previous.at(-1)?.id;
      if (!previous || atBottomRef.current) setTimeout(() => scrollDown(Boolean(previous)), 20);
      else if (grew) setNewBelow(true);
      return next;
    });
  }, [folderId, chat.id, scrollDown]);

  useEffect(() => {
    load();
    focusQuietly(input.current);
  }, [load]);
  usePoll(load, CHAT_POLL_MS);

  // Grow the composer with its text.
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [text]);

  function onScroll() {
    const el = scroller.current;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    atBottomRef.current = near;
    setAtBottom(near);
    if (near) setNewBelow(false);
  }

  async function send(event) {
    event?.preventDefault();
    const body = text.trim();
    if (!body || sending) return;
    const temp = { id: `tmp-${Date.now()}`, body, userId: currentUser.id, userName: currentUser.name, createdAt: new Date().toISOString().slice(0, 19).replace("T", " "), pending: true };
    setMessages((m) => [...(m ?? []), temp]);
    setText("");
    setSending(true);
    atBottomRef.current = true;
    setTimeout(() => scrollDown(true), 20);
    const { ok, data } = await request(`/api/expense-folders/${folderId}/chat`, "POST", { projectId: chat.id, body });
    setSending(false);
    if (!ok) {
      notify(data?.error ?? "Message not sent.");
      setMessages((m) => m.filter((x) => x.id !== temp.id));
      setText(body);
      return;
    }
    setMessages((m) => m.map((x) => (x.id === temp.id ? data.message : x)));
    onActivity?.();
    focusQuietly(input.current);
  }

  async function remove(message) {
    const ok = await confirmDialog({ title: "Delete this message?", message: "It will be removed for everyone in this chat.", confirmText: "Delete", variant: "danger" });
    if (!ok) return;
    setMessages((m) => m.filter((x) => x.id !== message.id));
    const res = await request(`/api/expense-folders/${folderId}/chat?messageId=${message.id}`, "DELETE");
    if (!res.ok) {
      notify(res.data?.error ?? "Could not delete the message.");
      load();
    }
    onActivity?.();
  }

  const nameOf = new Map(people.map((p) => [p.userId, p]));
  const items = [];
  let lastDay = null;
  for (const [index, m] of (messages ?? []).entries()) {
    const day = dayLabel(m.createdAt);
    if (day !== lastDay) {
      items.push({ divider: day, key: `d-${day}-${index}` });
      lastDay = day;
    }
    const prev = messages[index - 1];
    items.push({ message: m, key: m.id, grouped: prev && prev.userId === m.userId && dayLabel(prev.createdAt) === day });
  }

  return (
    <>
      <header className="flex shrink-0 items-center gap-2.5 border-b border-line bg-white px-3 py-2.5 sm:px-4">
        <button type="button" onClick={onBack} className="dots-btn md:hidden" aria-label="Back to chats">
          <ArrowLeft size={18} />
        </button>
        <ProjectBadge name={chat.name} color={stage?.color} size="h-10 w-10 text-[15px]" />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <h3 className="truncate text-[15.5px] font-bold leading-tight">{chat.name}</h3>
            {stage && (
              <span className="hidden shrink-0 items-center gap-1 rounded-full bg-[#f3f6f4] px-2 py-0.5 text-[11px] font-semibold text-ink/70 ring-1 ring-line sm:inline-flex">
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: stage.color }} /> {stage.name}
              </span>
            )}
          </div>
          <p className="mt-0.5 flex items-center gap-1 truncate text-[12px] text-muted">
            <Users size={12} className="shrink-0" />
            {people.length ? people.map((p) => (p.userId === currentUser.id ? "You" : p.name.split(" ")[0])).join(", ") : "…"}
          </p>
        </div>
        <div className="hidden -space-x-2 lg:flex">
          {people.slice(0, 4).map((p) => (
            <span key={p.userId} className="rounded-full ring-2 ring-white" title={`${p.name} · ${p.role === "onboarder" ? "onboarded this project" : "admin"}`}>
              <Avatar name={p.name} id={p.userId} size={28} />
            </span>
          ))}
        </div>
        <button type="button" onClick={onOpenProject} className="btn-secondary btn-compact shrink-0" title="Open the project's details, payments and expenses">
          <ExternalLink size={15} /> <span className="hidden sm:inline">Project</span>
        </button>
        <span className="md:hidden">{expandButton}</span>
      </header>

      <div className="relative min-h-0 flex-1">
        <div
          ref={scroller}
          onScroll={onScroll}
          className="custom-scrollbar absolute inset-0 overflow-y-auto overscroll-contain px-3 py-4 [overflow-anchor:none] sm:px-6 min-[2560px]:px-10"
          style={{ backgroundColor: "#eef3ef", backgroundImage: "radial-gradient(#0000000b 1px, transparent 1px)", backgroundSize: "18px 18px" }}
        >
          <div className="mx-auto mb-4 flex max-w-[460px] items-start gap-2 rounded-xl bg-[#fff8e1] px-3 py-2 text-[12px] leading-snug text-amber-900 shadow-xs ring-1 ring-amber-200/70">
            <ShieldCheck size={15} className="mt-px shrink-0" />
            <span>
              Private group for <strong>{chat.name}</strong>: {chat.onboardedByName ?? "the onboarder"} and the folder admins. Only they can read it.
            </span>
          </div>

          {messages === null ? (
            <p className="flex items-center justify-center gap-2 py-10 text-[13px] text-muted">
              <Loader2 size={15} className="animate-spin" /> Loading messages…
            </p>
          ) : messages.length === 0 ? (
            <p className="py-10 text-center text-[13px] text-muted">No messages yet. Say hi 👋</p>
          ) : (
            items.map((item) =>
              item.divider ? (
                <div key={item.key} className="my-3 flex justify-center">
                  <span className="rounded-lg bg-white/95 px-3 py-0.5 text-[11px] font-semibold text-ink/60 shadow-2xs ring-1 ring-black/5">{item.divider}</span>
                </div>
              ) : (
                <Bubble
                  key={item.key}
                  message={item.message}
                  mine={item.message.userId === currentUser.id}
                  grouped={item.grouped}
                  person={nameOf.get(item.message.userId)}
                  canDelete={!item.message.pending && (item.message.userId === currentUser.id || isAdmin)}
                  onDelete={() => remove(item.message)}
                />
              ),
            )
          )}
        </div>

        {(!atBottom || newBelow) && (
          <button
            type="button"
            onClick={() => scrollDown(true)}
            className="absolute bottom-3 right-4 z-10 inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-[12px] font-semibold text-ink/80 shadow-lg ring-1 ring-line transition hover:text-ink"
          >
            <ChevronDown size={15} /> {newBelow ? <span className="text-brand-700">New messages</span> : "Latest"}
          </button>
        )}
      </div>

      <form onSubmit={send} className="shrink-0 border-t border-line bg-white p-2.5 sm:p-3">
        <div className="flex items-end gap-2 rounded-2xl border border-line bg-[#f8faf9] p-1.5 pl-3.5 transition focus-within:border-brand-400 focus-within:bg-white focus-within:ring-2 focus-within:ring-brand-100">
          <textarea
            ref={input}
            rows={1}
            maxLength={2000}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            placeholder={`Message ${chat.name}…`}
            className="max-h-[140px] min-h-[38px] flex-1 resize-none border-0 bg-transparent py-2 text-[16px] leading-snug outline-none sm:text-[14px]"
          />
          <button
            type="submit"
            disabled={!text.trim() || sending}
            title="Send (Enter)"
            aria-label="Send message"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-700 text-white shadow-sm transition hover:bg-brand-800 disabled:cursor-not-allowed disabled:bg-brand-200"
          >
            <SendHorizontal size={18} />
          </button>
        </div>
        <p className="mt-1 hidden px-1 text-[11px] text-muted sm:block">Enter to send · Shift + Enter for a new line</p>
      </form>
    </>
  );
}

function Bubble({ message, mine, grouped, person, canDelete, onDelete }) {
  return (
    <div className={`group flex items-end gap-2 ${mine ? "justify-end" : "justify-start"} ${grouped ? "mt-0.5" : "mt-2.5"}`}>
      {!mine && (grouped ? <span className="w-[28px] shrink-0" /> : <Avatar name={message.userName} id={message.userId} size={28} className="shrink-0" />)}
      {mine && canDelete && <DeleteButton onDelete={onDelete} />}
      <div
        className={`max-w-[82%] rounded-2xl px-3 py-1.5 text-[14px] leading-relaxed shadow-xs sm:max-w-[68%] ${
          mine ? `bg-[#d9fdd3] ring-1 ring-[#c1eec0]/70 ${grouped ? "" : "rounded-tr-md"}` : `bg-white ring-1 ring-line/70 ${grouped ? "" : "rounded-tl-md"}`
        } ${message.pending ? "opacity-70" : ""}`}
      >
        {!mine && !grouped && (
          <p className="mb-0.5 flex items-center gap-1.5 text-[12px] font-bold text-brand-800">
            {message.userName}
            {person?.isAdmin && <span className="rounded bg-amber-100 px-1 text-[9.5px] font-bold uppercase text-amber-800">Admin</span>}
            {person?.role === "onboarder" && <span className="rounded bg-blue-50 px-1 text-[9.5px] font-bold uppercase text-blue-700">Onboarder</span>}
          </p>
        )}
        <p className="whitespace-pre-wrap break-words">{message.body}</p>
        <p className="mt-0.5 text-right text-[10.5px] text-ink/45">{message.pending ? "Sending…" : clock.format(toDate(message.createdAt))}</p>
      </div>
      {!mine && canDelete && <DeleteButton onDelete={onDelete} />}
    </div>
  );
}

function DeleteButton({ onDelete }) {
  return (
    <button
      type="button"
      onClick={onDelete}
      title="Delete message"
      aria-label="Delete message"
      className="mb-1 grid h-7 w-7 shrink-0 place-items-center rounded-full text-ink/40 opacity-0 transition hover:bg-red-50 hover:text-red-600 focus:opacity-100 group-hover:opacity-100"
    >
      <Trash2 size={14} />
    </button>
  );
}
