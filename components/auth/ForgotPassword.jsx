"use client";

import { useState } from "react";
import { KeyRound, Loader2, Mail, TriangleAlert } from "lucide-react";
import { request } from "@/lib/api";

/** Asks for the account's e-mail and sends a password reset link to it. */
export default function ForgotPassword({ initialEmail = "", onBack }) {
  const [email, setEmail] = useState(initialEmail);
  const [sentTo, setSentTo] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const { ok, data } = await request("/api/auth/forgot-password", "POST", { email });
    setBusy(false);
    if (!ok) return setError(data?.error ?? "Could not send the reset link. Please try again.");
    setSentTo(email.trim());
  }

  return (
    <div className="w-full">
      <span className="grid h-12 w-12 place-items-center rounded-2xl bg-[#e8f7ec] text-brand-700 ring-1 ring-brand-100">
        {sentTo ? <Mail size={22} /> : <KeyRound size={22} />}
      </span>

      <h1 className="mt-5 text-[30px] font-extrabold leading-tight tracking-tight">{sentTo ? "Check your inbox" : "Forgot password?"}</h1>
      {sentTo ? (
        <p role="status" className="mt-1.5 text-[15px] leading-relaxed text-muted">
          If an account exists for <strong className="break-words font-semibold text-ink">{sentTo}</strong>, a reset link is on its way. It works for 60
          minutes. Check your spam folder if you don&apos;t see it.
        </p>
      ) : (
        <p className="mt-1.5 text-[15px] leading-relaxed text-muted">Enter your work e-mail and we will send you a link to set a new password.</p>
      )}

      {!sentTo && (
        <form onSubmit={submit} className="mt-6">
          <label className="block text-[13.5px] font-semibold text-ink/85" htmlFor="forgot-email">
            Work e-mail
          </label>
          <div className="mt-1.5 flex h-[50px] items-center gap-3 rounded-xl border border-line bg-white px-4 shadow-[0_1px_2px_rgba(16,60,35,0.05)] transition focus-within:border-brand-500 focus-within:ring-[3px] focus-within:ring-brand-100">
            <Mail size={18} className="shrink-0 text-ink/60" />
            <input
              id="forgot-email"
              type="email"
              required
              autoFocus
              autoComplete="username"
              disabled={busy}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@company.com"
              className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-ink/50 disabled:opacity-60"
            />
          </div>

          {error && (
            <div role="alert" className="mt-4 flex gap-2 rounded-xl bg-[#fde4e4] px-4 py-3 text-[13.5px] font-medium leading-relaxed text-[#b42323]">
              <TriangleAlert size={16} className="mt-0.5 shrink-0" /> {error}
            </div>
          )}

          <button className="btn-primary mt-6 h-[50px] w-full rounded-xl text-[15px]" disabled={busy}>
            {busy ? (
              <>
                <Loader2 size={18} className="animate-spin" /> Sending link...
              </>
            ) : (
              "Send reset link"
            )}
          </button>
        </form>
      )}

      <button
        type="button"
        onClick={onBack}
        className="mt-4 inline-flex w-full items-center justify-center rounded-xl border border-line bg-white py-3 text-[14px] font-semibold text-ink shadow-xs hover:bg-gray-50"
      >
        Back to Sign In
      </button>
    </div>
  );
}
