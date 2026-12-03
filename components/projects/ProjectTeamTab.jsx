"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Clock, Crown, Ellipsis, LogOut, Mail, Plus, Shield, ShieldAlert, Trash2, UserCheck, UserPlus, Users, X } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import Avatar from "@/components/ui/Avatar";
import Modal from "@/components/ui/Modal";
import { useCloseOnOutsideClick } from "@/components/ui/useCloseOnOutsideClick";
import { request } from "@/lib/api";

function InviteMemberModal({ project, existingUserIds, onClose, onAdded }) {
  const { collaborators, notify } = useApp();
  const [mode, setMode] = useState("collaborators"); // "collaborators" | "email"
  const [selectedUserId, setSelectedUserId] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("member");
  const [busy, setBusy] = useState(false);

  // Available collaborators not already in this project
  const availableCollaborators = (collaborators || []).filter((u) => u.active && !existingUserIds.has(u.id));

  async function submit(e) {
    e.preventDefault();
    if (mode === "collaborators" && !selectedUserId) return;
    if (mode === "email" && !email.trim()) return;

    setBusy(true);

    const payload =
      mode === "collaborators"
        ? { userId: Number(selectedUserId), role }
        : { email: email.trim(), role };

    const { ok, data } = await request(`/api/projects/${project.id}/members`, "POST", payload);

    setBusy(false);
    if (!ok) {
      notify(data?.error ?? (mode === "collaborators" ? "Could not add member." : "Could not send invitation."));
      return;
    }

    notify(data?.added === "direct" ? "Added to the project." : "Invitation sent. Status is waiting for approval.");
    onAdded(data.members);
    onClose();
  }

  return (
    <Modal
      compact
      icon={<UserPlus size={22} className="text-brand-700 sm:h-[26px] sm:w-[26px]" />}
      eyebrow={project.name}
      title="Invite team member"
      subtitle={mode === "collaborators" ? "Your collaborators join the project straight away." : "They get an invitation and join once they accept."}
      onClose={onClose}
    >
      {/* 2-Option Selector Tabs */}
      <div className="mb-4 grid grid-cols-2 gap-1.5 rounded-xl border border-line bg-[#eef5f0] p-1 text-[12px] font-semibold sm:text-[13.5px]">
        <button
          type="button"
          onClick={() => setMode("collaborators")}
          className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-2 transition-all ${
            mode === "collaborators"
              ? "bg-white font-bold text-brand-900 shadow-xs"
              : "text-ink/65 hover:text-ink"
          }`}
        >
          <Users size={14} className="shrink-0 sm:h-[15px] sm:w-[15px]" />
          <span className="sm:hidden">Collaborators ({availableCollaborators.length})</span>
          <span className="hidden sm:inline">From Collaborators ({availableCollaborators.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setMode("email")}
          className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-2 transition-all ${
            mode === "email"
              ? "bg-white font-bold text-brand-900 shadow-xs"
              : "text-ink/65 hover:text-ink"
          }`}
        >
          <Mail size={14} className="shrink-0 sm:h-[15px] sm:w-[15px]" />
          <span>Direct Email</span>
        </button>
      </div>

      <form onSubmit={submit} className="grid gap-4">
        {mode === "collaborators" ? (
          <label className="field">
            Select collaborator
            {availableCollaborators.length > 0 ? (
              <select
                value={selectedUserId}
                onChange={(e) => setSelectedUserId(e.target.value)}
                required
                autoFocus
                className="mt-1"
              >
                <option value="">-- Choose a collaborator --</option>
                {availableCollaborators.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.email})
                  </option>
                ))}
              </select>
            ) : (
              <div className="mt-1 rounded-xl border border-dashed border-line bg-[#fbfdfc] p-4 text-center">
                <p className="text-[13.5px] text-muted">
                  No connected collaborators available to add.
                </p>
                <button
                  type="button"
                  onClick={() => setMode("email")}
                  className="mt-2 text-[13px] font-bold text-brand-700 hover:underline"
                >
                  Invite directly by email instead →
                </button>
              </div>
            )}
          </label>
        ) : (
          <label className="field">
            Colleague's registered email
            <div className="relative mt-1">
              <input
                type="email"
                required
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="colleague@company.com"
                className="w-full pl-10 pr-3"
              />
              <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink/50 pointer-events-none" />
            </div>
            <span className="text-[12px] text-muted mt-1">
              They don't need to be in your Collaborators list. If they already are, they're added straight away; otherwise they get an invitation to accept.
            </span>
          </label>
        )}

        <label className="field">
          Project role
          <select value={role} onChange={(e) => setRole(e.target.value)} className="mt-1">
            <option value="member">Team Member</option>
            <option value="admin">Project Admin</option>
          </select>
        </label>

        <div className="flex justify-end gap-3 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button
            className="btn-primary"
            disabled={
              busy ||
              (mode === "collaborators" && (!selectedUserId || availableCollaborators.length === 0)) ||
              (mode === "email" && !email.trim())
            }
          >
            {mode === "collaborators" ? (busy ? "Adding..." : "Add to project") : busy ? "Sending invite..." : "Send invitation"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function MemberItemMenu({ project, member, isOnlyAdmin, onUpdated, onRemoved }) {
  const { notify, currentUser } = useApp();
  const isSelf = member.userId === currentUser?.id;
  const [open, setOpen] = useState(false);
  const [openUp, setOpenUp] = useState(false);
  const [busy, setBusy] = useState(false);
  useCloseOnOutsideClick(open, () => setOpen(false));

  const isPending = member.status === "pending";

  async function toggleAdminRole() {
    setOpen(false);
    const newRole = member.role === "admin" ? "member" : "admin";
    if (member.role === "admin" && isOnlyAdmin) {
      notify("Cannot demote the only Project Admin.");
      return;
    }

    setBusy(true);
    const { ok, data } = await request(`/api/projects/${project.id}/members`, "PATCH", {
      userId: member.userId,
      role: newRole,
    });
    setBusy(false);

    if (!ok) {
      notify(data?.error ?? "Could not update project role.");
      return;
    }
    notify(`Role changed to ${newRole === "admin" ? "Project Admin" : "Team Member"}.`);
    onUpdated(data.members);
  }

  async function removeMember() {
    setOpen(false);
    if (member.role === "admin" && isOnlyAdmin) {
      notify("Cannot remove the only Project Admin.");
      return;
    }

    setBusy(true);
    const { ok, data } = await request(`/api/projects/${project.id}/members?userId=${member.userId}`, "DELETE");
    setBusy(false);

    if (!ok) {
      notify(data?.error ?? (isPending ? "Could not cancel invitation." : "Could not remove member."));
      return;
    }
    notify(isPending ? "Invitation cancelled." : "Member removed from project.");
    onRemoved(data.members);
  }

  return (
    <div className="relative">
      <button
        className="dots-btn"
        aria-label="Member options"
        disabled={busy}
        onClick={(e) => {
          e.stopPropagation();
          const rect = e.currentTarget.getBoundingClientRect();
          // Flip menu upward if within 190px of the bottom of the viewport (including mobile BottomNav)
          setOpenUp(window.innerHeight - rect.bottom < 190);
          setOpen((v) => !v);
        }}
      >
        <Ellipsis size={18} />
      </button>

      {open && (
        <div
          className={`menu-popover min-w-[210px] right-0 z-50 ${
            openUp ? "!top-auto bottom-[calc(100%+6px)]" : ""
          }`}
        >
          {!isPending && (
            <>
              <button onClick={toggleAdminRole}>
                {member.role === "admin" ? (
                  <>
                    <ShieldAlert size={15} className="text-[#a45300]" /> Demote to Member
                  </>
                ) : (
                  <>
                    <Crown size={15} className="text-amber-600" /> Make Project Admin
                  </>
                )}
              </button>
              {!isSelf && <hr />}
            </>
          )}
          {!isSelf && (
            <button className="danger" onClick={removeMember}>
              <Trash2 size={15} /> {isPending ? "Cancel invitation" : "Remove from project"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function HandoverAdminModal({ project, candidates, busy, onClose, onConfirm }) {
  const [newAdminId, setNewAdminId] = useState("");

  return (
    <Modal
      compact
      icon={<Crown size={22} className="text-amber-600 sm:h-[26px] sm:w-[26px]" />}
      eyebrow={project.name}
      title="Choose a new Project Admin"
      subtitle="You are the only Project Admin. Pick someone to take over before you leave."
      onClose={onClose}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (newAdminId) onConfirm(Number(newAdminId));
        }}
        className="grid gap-4"
      >
        <label className="field">
          New Project Admin
          <select value={newAdminId} onChange={(e) => setNewAdminId(e.target.value)} required autoFocus className="mt-1">
            <option value="">-- Choose a member --</option>
            {candidates.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name} ({m.email})
              </option>
            ))}
          </select>
          <span className="text-[12px] text-muted mt-1">
            They become Project Admin{project.createdBy ? " and the project's owner" : ""}, and you leave the project.
          </span>
        </label>

        <div className="flex justify-end gap-3 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="btn-primary" disabled={busy || !newAdminId}>
            {busy ? "Leaving..." : "Make admin & leave"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function ProjectTeamTab({ project, canManage }) {
  const { currentUser, setProjects, notify, confirmDialog } = useApp();
  const router = useRouter();
  const [members, setMembers] = useState(project.members || []);
  const [showInvite, setShowInvite] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [showHandover, setShowHandover] = useState(false);

  const syncMembers = (newList) => {
    setMembers(newList);
    setProjects((prev) =>
      prev.map((p) => (p.id === project.id ? { ...p, members: newList } : p)),
    );
  };

  const myMember = members.find((m) => m.userId === currentUser?.id);
  const iAmAdmin = myMember?.role === "admin" || project.createdBy === currentUser?.id;
  const otherActiveMembers = members.filter((m) => m.userId !== currentUser?.id && m.status !== "pending");
  const otherAdmins = otherActiveMembers.filter((m) => m.role === "admin");

  async function doLeave(newAdminId = null) {
    setLeaving(true);
    const query = newAdminId ? `&newAdminId=${newAdminId}` : "";
    const { ok, data } = await request(`/api/projects/${project.id}/members?userId=${currentUser.id}${query}`, "DELETE");
    setLeaving(false);
    if (!ok) {
      notify(data?.error ?? "Could not leave the project.");
      return;
    }
    setShowHandover(false);
    notify(`You left "${project.name}".`);
    setProjects((prev) => prev.filter((p) => p.id !== project.id));
    router.push("/projects");
  }

  async function leaveProject() {
    if (iAmAdmin && otherActiveMembers.length === 0) {
      notify("You are the only member of this project. Add someone first, or delete the project instead.");
      return;
    }
    if (iAmAdmin && otherAdmins.length === 0) {
      setShowHandover(true);
      return;
    }
    const ok = await confirmDialog({
      title: "Leave project",
      message: `Leave "${project.name}"? You will lose access until someone adds you again.`,
      confirmText: "Leave project",
      type: "danger",
    });
    if (ok) doLeave();
  }

  const existingUserIds = new Set(members.map((m) => m.userId));
  const adminCount = members.filter((m) => m.role === "admin" && m.status !== "pending").length;

  return (
    <div className="space-y-3.5 sm:space-y-4">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        <div>
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[18px] sm:text-[19px] font-bold tracking-tight">Project Team</h3>
            {canManage && (
              <button
                className="btn-primary h-8 px-3 text-[12px] sm:hidden whitespace-nowrap"
                onClick={() => setShowInvite(true)}
              >
                <UserPlus size={14} /> Invite member
              </button>
            )}
          </div>
          <p className="mt-0.5 text-[12.5px] sm:text-[13.5px] text-muted leading-relaxed">
            Collaborators who can view and work on this project. Admins can invite members and manage roles.
          </p>
        </div>
        {canManage && (
          <button className="btn-primary hidden sm:inline-flex shrink-0" onClick={() => setShowInvite(true)}>
            <UserPlus size={17} /> Invite member
          </button>
        )}
      </div>

      <div className="panel divide-y divide-line overflow-visible">
        {members.map((member) => {
          const isMe = member.userId === currentUser?.id;
          const isAdmin = member.role === "admin";
          const isCreator = project.createdBy === member.userId;
          const isPending = member.status === "pending";

          return (
            <div
              key={member.id || member.userId}
              className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 transition sm:gap-4 sm:px-5 ${
                isPending ? "bg-amber-50/30" : ""
              }`}
            >
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <Avatar name={member.name} id={member.userId} size={40} className="shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                    <p className="font-bold text-[14.5px] sm:text-[15.5px] text-ink">{member.name}</p>
                    {isMe && (
                      <span className="rounded-full bg-[#e8f6ec] px-2 py-0.5 text-[10.5px] sm:text-[11px] font-semibold text-brand-800">
                        You
                      </span>
                    )}
                    {isCreator && (
                      <span className="rounded-full bg-[#f4effc] px-2 py-0.5 text-[10.5px] sm:text-[11px] font-semibold text-[#5b2bb0]">
                        Creator
                      </span>
                    )}
                  </div>
                  <p className="truncate text-[12.5px] sm:text-[13px] text-muted">{member.email}</p>
                </div>
              </div>

              {/* Status / Role Badge + Admin Actions */}
              <div className="flex w-full items-center justify-between gap-2 pl-[52px] sm:w-auto sm:justify-end sm:pl-0">
                <div>
                  {isPending ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-300 px-3 py-1 text-[11.5px] sm:text-[12px] font-bold text-amber-800 shadow-xs">
                      <Clock size={13} className="text-amber-600 animate-pulse shrink-0" /> Waiting for approval
                    </span>
                  ) : isAdmin ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-200/80 px-2.5 py-1 text-[11.5px] sm:text-[12px] font-bold text-amber-800">
                      <Crown size={13} className="text-amber-600 fill-amber-500/20" /> Project Admin
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 border border-slate-200 px-2.5 py-1 text-[11.5px] sm:text-[12px] font-semibold text-slate-700">
                      <Users size={13} className="text-slate-500" /> Member
                    </span>
                  )}
                </div>

                {/* Leave (anyone, on their own row) */}
                {isMe && !isPending && (
                  <button
                    type="button"
                    onClick={leaveProject}
                    disabled={leaving}
                    className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-semibold text-rose-600 hover:bg-rose-50 transition disabled:opacity-50"
                  >
                    <LogOut size={14} /> {leaving ? "Leaving..." : "Leave project"}
                  </button>
                )}

                {/* Admin Actions */}
                {canManage && (
                  <MemberItemMenu
                    project={project}
                    member={member}
                    isOnlyAdmin={isAdmin && adminCount <= 1}
                    onUpdated={syncMembers}
                    onRemoved={syncMembers}
                  />
                )}
              </div>
            </div>
          );
        })}

        {members.length === 0 && (
          <div className="p-8 text-center text-muted">
            No team members in this project yet. Click &quot;Invite member&quot; above to invite colleagues.
          </div>
        )}
      </div>

      {showHandover && (
        <HandoverAdminModal
          project={project}
          candidates={otherActiveMembers}
          busy={leaving}
          onClose={() => setShowHandover(false)}
          onConfirm={doLeave}
        />
      )}

      {showInvite && (
        <InviteMemberModal
          project={project}
          existingUserIds={existingUserIds}
          onClose={() => setShowInvite(false)}
          onAdded={syncMembers}
        />
      )}
    </div>
  );
}
