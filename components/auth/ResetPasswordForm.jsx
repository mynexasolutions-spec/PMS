"use client";

import { useState } from "react";
import Link from "next/link";
import { CheckCircle2, Eye, EyeOff, KeyRound, Loader2, LockKeyhole, TriangleAlert } from "lucide-react";
import { request } from "@/lib/api";
import { MIN_PASSWORD_LENGTH } from "@/lib/password-rules";

const linkButton = "btn-primary mt-6 h-[50px] w-full rounded-xl text-[15px]";

/** Sets a new password from an e-mailed link. `token` is null when the link is invalid, used or expired. */
export default function ResetPasswordForm({ token }) {
  const [status, setStatus] = useState(token ? "form" : "expired"); // "form" | "expired" | "done"
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError("");
    if (password.length < MIN_PASSWORD_LENGTH) return setError(`Use at least ${MIN_PASSWORD_LENGTH} characters.`);
    if (password !== again) return setError("The two passwords don't match.");
    setBusy(true);
    const { ok, data } = await request("/api/auth/reset-password", "POST", { token, password });
    setBusy(false);
    if (ok) return setStatus("done");
    if (data?.expired) return setStatus("expired");
    setError(data?.error ?? "The password could not be changed. Please try again.");
  }

  if (status !== "form") {
    const done = status === "done";
    return (
      <div className="w-full">
        <span
          className={`grid h-12 w-12 place-items-center rounded-2xl ring-1 ${
            done ? "bg-[#e8f7ec] text-brand-700 ring-brand-100" : "bg-[#fde4e4] text-[#b42323] ring-[#f5b8b8]"
          }`}
        >
          {done ? <CheckCircle2 size={22} /> : <TriangleAlert size={22} />}
        </span>
        <h1 className="mt-5 text-[30px] font-extrabold leading-tight tracking-tight">{done ? "Password changed" : "Link expired"}</h1>
        <p role="status" className="mt-1.5 text-[15px] leading-relaxed text-muted">
          {done
            ? "Sign in with your new password. All your devices were signed out."
            : "This reset link is invalid, has expired or was already used. Request a new one to continue."}
        </p>
        <Link href={done ? "/login" : "/login?forgot=1"} className={linkButton}>
          {done ? "Sign in" : "Request a new link"}
        </Link>
      </div>
    );
  }

  const field = (id, label, value, onChange, autoFocus) => (
    <div className="mt-4">
      <label className="block text-[13.5px] font-semibold text-ink/85" htmlFor={id}>
        {label}
      </label>
      <div className="mt-1.5 flex h-[50px] items-center gap-3 rounded-xl border border-line bg-white px-4 shadow-[0_1px_2px_rgba(16,60,35,0.05)] transition focus-within:border-brand-500 focus-within:ring-[3px] focus-within:ring-brand-100">
        <LockKeyhole size={18} className="shrink-0 text-ink/60" />
        <input
          id={id}
          type={show ? "text" : "password"}
          required
          autoFocus={autoFocus}
          autoComplete="new-password"
          disabled={busy}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
          className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-ink/50 disabled:opacity-60"
        />
        <button
          type="button"
          className="-mr-1.5 grid h-9 w-9 shrink-0 place-items-center rounded-lg text-ink/55 transition hover:bg-black/5 hover:text-ink"
          onClick={() => setShow((on) => !on)}
          aria-label={show ? "Hide passwords" : "Show passwords"}
        >
          {show ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
    </div>
  );

  return (
    <div className="w-full">
      <span className="grid h-12 w-12 place-items-center rounded-2xl bg-[#e8f7ec] text-brand-700 ring-1 ring-brand-100">
        <KeyRound size={22} />
      </span>
      <h1 className="mt-5 text-[30px] font-extrabold leading-tight tracking-tight">Set a new password</h1>
      <p className="mt-1.5 text-[15px] leading-relaxed text-muted">All your devices will be signed out.</p>

      <form onSubmit={submit} className="mt-6">
        {field("reset-password", "New password", password, setPassword, true)}
        {field("reset-password-again", "Repeat new password", again, setAgain, false)}

        {error && (
          <div role="alert" className="mt-4 flex gap-2 rounded-xl bg-[#fde4e4] px-4 py-3 text-[13.5px] font-medium leading-relaxed text-[#b42323]">
            <TriangleAlert size={16} className="mt-0.5 shrink-0" /> {error}
          </div>
        )}

        <button className={linkButton} disabled={busy}>
          {busy ? (
            <>
              <Loader2 size={18} className="animate-spin" /> Saving...
            </>
          ) : (
            "Change password"
          )}
        </button>
      </form>
    </div>
  );
}
