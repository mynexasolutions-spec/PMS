"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Crown, LogOut, Mail, Send, Shield, UserMinus } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import Avatar from "@/components/ui/Avatar";
import { request } from "@/lib/api";

/** Folder members. Admins invite people (they join only after accepting), change roles and remove members. */
export default function ExpenseTeamTab({ ctx }) {
  const { view, isAdmin, currentUser, run } = ctx;
  const router = useRouter();
  const { collaborators = [], confirmDialog, notify, refreshExpenseAccess } = useApp();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("member");
  const [sending, setSending] = useState(false);

  const memberIds = new Set(view.members.map((m) => m.userId));
  const suggestions = collaborators.filter((c) => !memberIds.has(c.id) && c.active !== 0);

  async function invite(body) {
    setSending(true);
    const ok = await run("/members", "POST", { ...body, role });
    setSending(false);
    if (ok) {
      setEmail("");
      notify("Invitation sent. They'll get access after accepting.");
    }
  }

  async function remove(member) {
    const pending = member.status === "pending";
    const ok = await confirmDialog({
      title: pending ? "Cancel invitation?" : `Remove ${member.name}?`,
      message: pending
        ? `${member.name} will no longer be able to join "${view.folder.name}".`
        : `${member.name} loses access to this folder. The projects they onboarded stay here.`,
      confirmText: pending ? "Cancel invitation" : "Remove",
      variant: "danger",
    });
    if (ok) run(`/members?userId=${member.userId}`, "DELETE");
  }

  async function leave() {
    const ok = await confirmDialog({
      title: "Leave this folder?",
      message: "You'll lose access to it. Your projects stay with the folder admins.",
      confirmText: "Leave",
      variant: "danger",
    });
    if (!ok) return;
    const { ok: left, data } = await request(`/api/expense-folders/${view.folder.id}/members?userId=${currentUser.id}`, "DELETE");
    if (!left) return notify(data?.error ?? "Could not leave the folder.");
    await refreshExpenseAccess();
    router.push("/expenses");
  }

  const accepted = view.members.filter((m) => m.status === "accepted");
  const pending = view.members.filter((m) => m.status === "pending");

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <section className="panel p-4 sm:p-5">
        <p className="eyebrow">Team</p>
        <h3 className="text-[17px] font-bold">
          {accepted.length} member{accepted.length === 1 ? "" : "s"}
        </h3>
        <ul className="mt-3 divide-y divide-line">
          {[...accepted, ...pending].map((m) => (
            <li key={m.userId} className="flex flex-wrap items-center gap-3 py-3">
              <Avatar name={m.name} id={m.userId} size={38} />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 truncate font-semibold">
                  {m.name}
                  {m.userId === currentUser.id && <span className="text-[12px] font-normal text-muted">(you)</span>}
                </p>
                <p className="truncate text-[12.5px] text-muted">{m.email}</p>
              </div>
              {m.status === "pending" ? (
                <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11.5px] font-semibold text-amber-800 ring-1 ring-amber-200">Invited</span>
              ) : m.isOwner ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#cdeed4] px-2 py-0.5 text-[11.5px] font-semibold text-brand-800">
                  <Crown size={12} /> Owner
                </span>
              ) : isAdmin ? (
                <select
                  value={m.role}
                  onChange={(e) => run("/members", "PATCH", { userId: m.userId, role: e.target.value })}
                  className="h-8 rounded-lg border border-line bg-white px-2 text-[13px]"
                  aria-label={`Role of ${m.name}`}
                >
                  <option value="member">Member</option>
                  <option value="admin">Admin</option>
                </select>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-[11.5px] font-semibold text-ink/70">
                  {m.role === "admin" && <Shield size={12} />}
                  {m.role === "admin" ? "Admin" : "Member"}
                </span>
              )}
              {isAdmin && !m.isOwner && m.userId !== currentUser.id && (
                <button type="button" onClick={() => remove(m)} className="dots-btn text-red-600 hover:bg-red-50" title={m.status === "pending" ? "Cancel invitation" : "Remove"}>
                  <UserMinus size={16} />
                </button>
              )}
            </li>
          ))}
        </ul>
        {!view.folder.isOwner && (
          <button type="button" onClick={leave} className="btn-secondary btn-compact mt-3 text-red-600 hover:bg-red-50">
            <LogOut size={15} /> Leave folder
          </button>
        )}
      </section>

      {isAdmin && (
        <section className="panel space-y-4 p-4 sm:p-5">
          <div>
            <p className="eyebrow">Invite</p>
            <h3 className="text-[17px] font-bold">Add people to this folder</h3>
            <p className="mt-1 text-[13px] text-muted">
              Expense Management appears in their sidebar only after they accept. Members see only the projects they onboard; admins see everything.
            </p>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              invite({ email });
            }}
            className="space-y-3"
          >
            <label className="field">
              Email of a registered account
              <span className="relative">
                <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" className="!pl-9" />
              </span>
            </label>
            <label className="field">
              Role
              <select value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="member">Member: adds own projects and expenses</option>
                <option value="admin">Admin: sees everything, approves expenses</option>
              </select>
            </label>
            <button type="submit" disabled={sending || !email.trim()} className="btn-primary w-full">
              <Send size={16} /> Send invitation
            </button>
          </form>

          {suggestions.length > 0 && (
            <div>
              <p className="mb-2 text-[12.5px] font-semibold uppercase tracking-wider text-muted">Your collaborators</p>
              <ul className="space-y-1.5">
                {suggestions.slice(0, 8).map((c) => (
                  <li key={c.id} className="flex items-center gap-2.5 rounded-xl border border-line px-3 py-2">
                    <Avatar name={c.name} id={c.id} size={28} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13.5px] font-semibold">{c.name}</p>
                      <p className="truncate text-[12px] text-muted">{c.email}</p>
                    </div>
                    <button type="button" disabled={sending} onClick={() => invite({ userId: c.id })} className="btn-secondary btn-compact">
                      Invite
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
