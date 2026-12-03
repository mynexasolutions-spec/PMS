"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Sparkles, X, ArrowUp, Trash2, RotateCcw, ListPlus, Search, MoveRight, Flag, Check } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { request } from "@/lib/api";

const EXAMPLES = [
  { icon: ListPlus, label: "Add tasks from a list", prompt: "Create tasks for the login page, signup API, password reset and tests for each" },
  { icon: Search, label: "Find tasks", prompt: "Show all my tasks that are in progress" },
  { icon: MoveRight, label: "Move on the board", prompt: "Move NX-105 to Done" },
  { icon: Flag, label: "Change priority & deadline", prompt: "Set the payment task to high priority with a deadline this Friday" },
];

function TypingDots() {
  return (
    <span className="inline-flex items-center gap-1">
      {[0, 150, 300].map((delay) => (
        <span key={delay} className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand-500" style={{ animationDelay: `${delay}ms` }} />
      ))}
    </span>
  );
}

function AssistantAvatar() {
  return (
    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-gradient-to-br from-brand-400 to-brand-700 text-white shadow-sm">
      <Sparkles size={14} />
    </span>
  );
}

/** "AI" button + slide-over chat that lets the user manage Kanban tasks in plain language. */
export default function AiTaskAgent({ projectId = null }) {
  const { reloadTasks, deleteTask, tasks, notify } = useApp();
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [messages, setMessages] = useState([]); // { role, content, pendingDeletes?, resolved?, error? }
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const listRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, busy]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  // Keep the page behind the panel from scrolling while it is open.
  useEffect(() => {
    if (!open) return;
    const previous = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.documentElement.style.overflow = previous;
    };
  }, [open]);
  // Grow the composer with its text, up to a limit.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input, open]);

  async function send(text) {
    const message = (text ?? input).trim();
    if (!message || busy) return;
    const history = messages.map(({ role, content }) => ({ role, content }));
    setMessages((current) => [...current, { role: "user", content: message }]);
    setInput("");
    setBusy(true);
    const { ok, data } = await request("/api/ai/agent", "POST", { message, history, projectId });
    setBusy(false);
    if (!ok) {
      setMessages((current) => [...current, { role: "assistant", content: data?.error ?? "Something went wrong. Please try again.", error: true }]);
      return;
    }
    setMessages((current) => [
      ...current,
      { role: "assistant", content: data.reply, pendingDeletes: data.pendingDeletes?.length ? data.pendingDeletes : null },
    ]);
    if (data.changed) await reloadTasks();
  }

  async function confirmDeletes(index, items) {
    for (const item of items) {
      const task = tasks.find((t) => t.id === item.id) ?? item;
      await deleteTask(task);
    }
    setMessages((current) =>
      current.map((m, i) => (i === index ? { ...m, pendingDeletes: null, resolved: `Deleted ${items.length} task${items.length === 1 ? "" : "s"}.` } : m)),
    );
    notify(`Deleted ${items.length} task${items.length === 1 ? "" : "s"}.`);
  }

  function cancelDeletes(index) {
    setMessages((current) => current.map((m, i) => (i === index ? { ...m, pendingDeletes: null, resolved: "Deletion cancelled." } : m)));
  }

  const panel = (
    <div className="fixed inset-0 z-[80] flex justify-end" role="dialog" aria-modal="true" aria-label="AI Task Assistant">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-ink/20 backdrop-blur-[2px]" onClick={() => setOpen(false)} />
      <div className="relative flex h-dvh w-full flex-col overflow-hidden bg-[#fbfdfb] shadow-2xl sm:m-3 sm:h-[calc(100dvh-1.5rem)] sm:max-w-[440px] sm:rounded-3xl sm:border sm:border-line lg:max-w-[480px] xl:max-w-[520px] 2xl:m-4 2xl:h-[calc(100dvh-2rem)] 2xl:max-w-[600px]">
        {/* Header */}
        <div className="relative shrink-0 overflow-hidden bg-gradient-to-br from-brand-700 via-brand-800 to-brand-900 px-4 pb-4 pt-[max(0.875rem,env(safe-area-inset-top))] text-white sm:px-5 sm:pb-5 sm:pt-4">
          <div className="pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full bg-brand-400/25 blur-2xl" />
          <div className="relative flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-2xl bg-white/15 ring-1 ring-white/25 sm:h-10 sm:w-10">
                <Sparkles size={19} />
              </span>
              <div className="min-w-0">
                <p className="text-[15px] font-bold leading-tight sm:text-[15.5px] xl:text-[16.5px] 2xl:text-[18px]">AI Task Assistant</p>
                <p className="mt-0.5 truncate text-[12px] text-white/75 xl:text-[13px] 2xl:text-[14px]">Create, move, assign and update tasks by just typing</p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              {messages.length > 0 && (
                <button type="button" title="New chat" className="rounded-xl p-2 text-white/80 transition hover:bg-white/15 hover:text-white" onClick={() => setMessages([])}>
                  <RotateCcw size={16} />
                </button>
              )}
              <button type="button" title="Close (Esc)" className="rounded-xl p-2 text-white/80 transition hover:bg-white/15 hover:text-white" onClick={() => setOpen(false)}>
                <X size={18} />
              </button>
            </div>
          </div>
        </div>

        {/* Conversation */}
        <div ref={listRef} className="custom-scrollbar min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-3.5 py-4 sm:px-4 sm:py-5 2xl:px-6">
          {messages.length === 0 && (
            <div>
              <div className="mb-4 text-center">
                <span className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-brand-50 text-brand-700 ring-1 ring-brand-100 [@media(max-height:560px)]:hidden">
                  <Sparkles size={22} />
                </span>
                <p className="text-[15px] font-bold text-ink xl:text-[16.5px] 2xl:text-[18px]">What should we get done?</p>
                <p className="mx-auto mt-1 max-w-[300px] text-[12.5px] text-muted xl:max-w-[340px] xl:text-[13.5px] 2xl:max-w-[400px] 2xl:text-[14.5px]">
                  Paste a list of tasks or describe what you need. I&apos;ll add them to the board for you.
                </p>
              </div>
              <div className="grid gap-2 2xl:grid-cols-2">
                {EXAMPLES.map(({ icon: Icon, label, prompt }) => (
                  <button
                    key={label}
                    type="button"
                    className="group flex items-start gap-3 rounded-2xl border border-line bg-white px-3.5 py-3 text-left 2xl:px-4 2xl:py-3.5 shadow-xs transition hover:-translate-y-px hover:border-brand-200 hover:shadow-sm"
                    onClick={() => send(prompt)}
                  >
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-brand-50 2xl:h-9 2xl:w-9 text-brand-700 transition group-hover:bg-brand-100">
                      <Icon size={15} />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[12.5px] font-semibold text-ink xl:text-[13.5px] 2xl:text-[14.5px]">{label}</span>
                      <span className="block text-[12px] leading-snug text-muted xl:text-[12.5px] 2xl:text-[13.5px]">{prompt}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m, index) =>
            m.role === "user" ? (
              <div key={index} className="flex justify-end">
                <div className="max-w-[88%] whitespace-pre-wrap break-words sm:max-w-[85%] xl:text-[14px] 2xl:px-4 2xl:py-3 2xl:text-[15px] rounded-2xl rounded-br-md bg-brand-700 px-3.5 py-2.5 text-[13px] leading-relaxed text-white shadow-sm">
                  {m.content}
                </div>
              </div>
            ) : (
              <div key={index} className="flex items-start gap-2">
                <AssistantAvatar />
                <div
                  className={`max-w-[88%] whitespace-pre-wrap break-words sm:max-w-[85%] xl:text-[14px] 2xl:px-4 2xl:py-3 2xl:text-[15px] rounded-2xl rounded-tl-md border px-3.5 py-2.5 text-[13px] leading-relaxed shadow-xs ${
                    m.error ? "border-rose-200 bg-rose-50 text-rose-700" : "border-line bg-white text-ink"
                  }`}
                >
                  {m.content}
                  {m.pendingDeletes && (
                    <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50/60 p-2.5">
                      <p className="mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold text-rose-700 2xl:text-[13.5px]">
                        <Trash2 size={13} /> Delete {m.pendingDeletes.length === 1 ? "this task" : `these ${m.pendingDeletes.length} tasks`}?
                      </p>
                      <ul className="mb-2.5 space-y-1 text-[12px] 2xl:text-[13.5px]">
                        {m.pendingDeletes.map((t) => (
                          <li key={t.id} className="flex gap-1.5">
                            <span className="shrink-0 rounded-md bg-white px-1.5 font-mono text-[11px] font-semibold 2xl:text-[12px] text-rose-700 ring-1 ring-rose-200">{t.issueKey}</span>
                            <span className="min-w-0 truncate">{t.title}</span>
                          </li>
                        ))}
                      </ul>
                      <div className="flex gap-2">
                        <button type="button" className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 text-[12px] font-semibold text-white transition 2xl:text-[13px] hover:bg-rose-700" onClick={() => confirmDeletes(index, m.pendingDeletes)}>
                          <Trash2 size={13} /> Delete
                        </button>
                        <button type="button" className="rounded-lg border border-line bg-white px-3 py-1.5 text-[12px] font-semibold transition hover:bg-[#f5f8f6] 2xl:text-[13px]" onClick={() => cancelDeletes(index)}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                  {m.resolved && (
                    <p className="mt-2 flex items-center gap-1 text-[11.5px] font-medium text-muted 2xl:text-[13px]">
                      <Check size={12} /> {m.resolved}
                    </p>
                  )}
                </div>
              </div>
            ),
          )}

          {busy && (
            <div className="flex items-center gap-2">
              <AssistantAvatar />
              <div className="flex items-center gap-2 rounded-2xl rounded-tl-md border border-line bg-white px-3.5 py-3 shadow-xs">
                <TypingDots />
                <span className="text-[12px] text-muted xl:text-[13px] 2xl:text-[14px]">Working on it…</span>
              </div>
            </div>
          )}
        </div>

        {/* Composer */}
        <form
          className="shrink-0 border-t border-line bg-white/80 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 sm:px-4 sm:pb-4 2xl:px-6"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <div className="flex items-end gap-2 rounded-2xl border border-line bg-white p-2 pl-3.5 shadow-sm transition focus-within:border-brand-300 focus-within:ring-4 focus-within:ring-brand-100">
            <textarea
              ref={inputRef}
              rows={1}
              value={input}
              maxLength={4000}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              placeholder="e.g. Add homepage redesign, contact form bug (high) and SEO audit — assign to Rahul"
              className="max-h-40 min-h-[40px] flex-1 resize-none border-0 bg-transparent py-2 text-[16px] leading-relaxed text-ink outline-none sm:text-[13px] xl:text-[14px] 2xl:text-[15px] placeholder:text-muted/70 focus:ring-0"
              disabled={busy}
            />
            <button
              type="submit"
              disabled={busy || !input.trim()}
              title="Send (Enter)"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-700 text-white shadow-sm transition hover:bg-brand-800 disabled:cursor-not-allowed disabled:bg-brand-200"
            >
              <ArrowUp size={17} />
            </button>
          </div>
          <p className="mt-1.5 hidden px-1 text-[11px] text-muted sm:block 2xl:text-[12.5px]">
            <kbd className="rounded border border-line bg-white px-1 font-sans">Enter</kbd> to send ·{" "}
            <kbd className="rounded border border-line bg-white px-1 font-sans">Shift + Enter</kbd> for a new line
          </p>
        </form>
      </div>
    </div>
  );

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="AI Task Assistant"
        className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-gradient-to-r from-brand-500 to-brand-700 px-2.5 text-[12px] font-semibold text-white shadow-sm transition hover:shadow-md hover:brightness-105 sm:h-9 sm:px-3.5 sm:text-[13.5px]"
      >
        <Sparkles size={15} /> <span className="hidden sm:inline">Ask AI</span>
      </button>
      {open && mounted && createPortal(panel, document.body)}
    </>
  );
}
