"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Sparkles, X, ArrowUp, RotateCcw, Receipt, PieChart, HandCoins, AlertTriangle, Camera } from "lucide-react";
import { request } from "@/lib/api";

const EXAMPLES = [
  { icon: Receipt, label: "Add expenses from a note", prompt: "Art Amporium: petrol 500, printing 2,400 aur lunch 1,200 aaj ka" },
  { icon: PieChart, label: "Where is the money going?", prompt: "Is mahine ka kharcha category-wise batao aur profit kitna hai?" },
  { icon: HandCoins, label: "Who still has to pay?", prompt: "Kin projects ka payment baaki hai? Sabse zyada due wala pehle" },
  { icon: AlertTriangle, label: "Risks on the board", prompt: "Koi project over budget ya deadline cross kar chuka hai?" },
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
    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full min-[1920px]:h-8 min-[1920px]:w-8 min-[2560px]:h-10 min-[2560px]:w-10 bg-gradient-to-br from-brand-400 to-brand-700 text-white shadow-sm">
      <Sparkles size={14} />
    </span>
  );
}

/** Renders **bold** in an assistant reply; everything else stays plain text. */
function Rich({ text }) {
  return String(text)
    .split(/(\*\*[^*]+\*\*)/g)
    .map((part, i) => (part.startsWith("**") && part.endsWith("**") ? <strong key={i}>{part.slice(2, -2)}</strong> : part));
}

/** "Ask AI" button + slide-over chat about one expense folder: answers questions and adds projects, expenses and payments. */
export default function AiExpenseAssistant({ folderId, folderName, isAdmin, onChanged, onScanReceipt }) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [messages, setMessages] = useState([]); // { role, content, error? }
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const photoRef = useRef(null);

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
    const history = messages.filter((m) => !m.error).map(({ role, content }) => ({ role, content }));
    setMessages((current) => [...current, { role: "user", content: message }]);
    setInput("");
    setBusy(true);
    const { ok, data } = await request(`/api/expense-folders/${folderId}/ai`, "POST", { message, history });
    setBusy(false);
    if (!ok) {
      setMessages((current) => [...current, { role: "assistant", content: data?.error ?? "Something went wrong. Please try again.", error: true }]);
      return;
    }
    setMessages((current) => [...current, { role: "assistant", content: data.reply }]);
    if (data.changed) onChanged?.(data.view);
  }

  const panel = (
    <div className="fixed inset-0 z-[80] flex justify-end" role="dialog" aria-modal="true" aria-label="AI Expense Assistant">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-ink/20 backdrop-blur-[2px]" onClick={() => setOpen(false)} />
      <div className="relative flex h-dvh w-full flex-col overflow-hidden bg-[#fbfdfb] shadow-2xl sm:m-3 sm:h-[calc(100dvh-1.5rem)] sm:max-w-[440px] sm:rounded-3xl sm:border sm:border-line lg:max-w-[480px] xl:max-w-[520px] 2xl:m-4 2xl:h-[calc(100dvh-2rem)] 2xl:max-w-[600px] min-[1920px]:max-w-[680px] min-[2560px]:m-6 min-[2560px]:h-[calc(100dvh-3rem)] min-[2560px]:max-w-[840px] ai-panel">
        {/* Header */}
        <div className="relative shrink-0 overflow-hidden bg-gradient-to-br from-brand-700 via-brand-800 to-brand-900 px-4 pb-4 pt-[max(0.875rem,env(safe-area-inset-top))] text-white sm:px-5 sm:pb-5 sm:pt-4">
          <div className="pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full bg-brand-400/25 blur-2xl" />
          <div className="relative flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-2xl bg-white/15 ring-1 ring-white/25 sm:h-10 sm:w-10">
                <Sparkles size={19} />
              </span>
              <div className="min-w-0">
                <p className="text-[15px] font-bold leading-tight sm:text-[15.5px]">AI Expense Assistant</p>
                <p className="mt-0.5 truncate text-[12px] text-white/75">{folderName} · ask about money or add entries by typing</p>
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
        <div ref={listRef} className="custom-scrollbar min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-3.5 py-4 sm:px-4 sm:py-5 2xl:px-6 min-[2560px]:px-8 min-[2560px]:py-7">
          {messages.length === 0 && (
            <div>
              <div className="mb-4 text-center">
                <span className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-brand-50 text-brand-700 ring-1 ring-brand-100 [@media(max-height:560px)]:hidden">
                  <Sparkles size={22} />
                </span>
                <p className="text-[15px] font-bold text-ink">Ask about your projects&apos; money</p>
                <p className="mx-auto mt-1 max-w-[300px] text-[12.5px] text-muted xl:max-w-[340px] 2xl:max-w-[400px] min-[1920px]:max-w-[460px] min-[2560px]:max-w-[560px]">
                  {isAdmin ? "Totals, profit, dues and risks — or add projects, expenses and payments. I can also approve pending entries." : "Totals, dues and profit for your projects — or add expenses and payments for an admin to approve."}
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
                      <span className="block text-[12.5px] font-semibold text-ink">{label}</span>
                      <span className="block text-[12px] leading-snug text-muted">{prompt}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m, index) =>
            m.role === "user" ? (
              <div key={index} className="flex justify-end">
                <div className="max-w-[88%] whitespace-pre-wrap break-words sm:max-w-[85%] 2xl:px-4 2xl:py-3 rounded-2xl rounded-br-md bg-brand-700 px-3.5 py-2.5 text-[13px] leading-relaxed text-white shadow-sm">
                  {m.role === "assistant" && !m.error ? <Rich text={m.content} /> : m.content}
                </div>
              </div>
            ) : (
              <div key={index} className="flex items-start gap-2">
                <AssistantAvatar />
                <div
                  className={`max-w-[88%] whitespace-pre-wrap break-words sm:max-w-[85%] 2xl:px-4 2xl:py-3 rounded-2xl rounded-tl-md border px-3.5 py-2.5 text-[13px] leading-relaxed shadow-xs ${
                    m.error ? "border-rose-200 bg-rose-50 text-rose-700" : "border-line bg-white text-ink"
                  }`}
                >
                  {m.content}
                </div>
              </div>
            ),
          )}

          {busy && (
            <div className="flex items-center gap-2">
              <AssistantAvatar />
              <div className="flex items-center gap-2 rounded-2xl rounded-tl-md border border-line bg-white px-3.5 py-3 shadow-xs">
                <TypingDots />
                <span className="text-[12px] text-muted">Checking the numbers…</span>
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
            <button
              type="button"
              onClick={() => photoRef.current?.click()}
              disabled={busy}
              title="Scan a bill / receipt photo"
              aria-label="Scan a bill or receipt photo"
              className="-ml-1.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl text-brand-700 transition hover:bg-brand-50 disabled:opacity-50"
            >
              <Camera size={18} />
            </button>
            <input
              ref={photoRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                const photo = e.target.files?.[0];
                e.target.value = "";
                if (!photo) return;
                setOpen(false);
                onScanReceipt?.(photo);
              }}
            />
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
              placeholder="e.g. Art Amporium ka ₹5,000 advance aaj UPI se aaya · Is hafte kitna kharcha hua?"
              className="max-h-40 min-h-[40px] flex-1 resize-none border-0 bg-transparent py-2 text-[16px] leading-relaxed text-ink outline-none sm:text-[13px] placeholder:text-muted/70 focus:ring-0"
              disabled={busy}
            />
            <button
              type="submit"
              disabled={busy || !input.trim()}
              title="Send (Enter)"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-xl min-[1920px]:h-10 min-[1920px]:w-10 min-[2560px]:h-12 min-[2560px]:w-12 bg-brand-700 text-white shadow-sm transition hover:bg-brand-800 disabled:cursor-not-allowed disabled:bg-brand-200"
            >
              <ArrowUp size={17} />
            </button>
          </div>
          <p className="mt-1.5 hidden px-1 text-[11px] text-muted sm:block">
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
        title="AI Expense Assistant"
        className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-gradient-to-r from-brand-500 to-brand-700 px-3 text-[13.5px] font-semibold text-white shadow-sm transition hover:shadow-md hover:brightness-105 sm:px-3.5 sm:text-[14px]"
      >
        <Sparkles size={15} /> <span className="hidden sm:inline">Ask AI</span>
      </button>
      {open && mounted && createPortal(panel, document.body)}
    </>
  );
}
