"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, KeyRound, LogOut, Users } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import Avatar from "@/components/ui/Avatar";
import { useCloseOnOutsideClick } from "@/components/ui/useCloseOnOutsideClick";
import { roleLabel } from "@/lib/permissions";
import PasswordModal from "./PasswordModal";

export default function ProfileMenu() {
  const { currentUser, signOut, pendingCollaboratorRequestsCount, pendingProjectInvitesCount } = useApp();
  // Collaborator requests + project invitations waiting for an answer (Collaborators lives in this menu now).
  const pendingRequests = (pendingCollaboratorRequestsCount || 0) + (pendingProjectInvitesCount || 0);
  const [open, setOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  useCloseOnOutsideClick(open, () => setOpen(false));

  return (
    <div className="relative border-l border-line pl-2.5 sm:pl-5">
      <button
        className="flex items-center gap-2 sm:gap-3 rounded-xl py-1 pr-1 text-left transition hover:bg-black/[0.03]"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(event) => {
          event.stopPropagation();
          setOpen((isOpen) => !isOpen);
        }}
      >
        <span className="relative">
          <Avatar user={currentUser} size={36} className="sm:!h-[44px] sm:!w-[44px]" />
          {pendingRequests > 0 && (
            <span aria-label={`${pendingRequests} pending request${pendingRequests === 1 ? "" : "s"}`} className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full bg-red-500 ring-2 ring-white" />
          )}
        </span>
        <span className="hidden leading-tight sm:block">
          <span className="block text-[15px] sm:text-[16px] font-semibold">{currentUser.name}</span>
          <span className="block text-[12px] sm:text-[12.5px] text-muted truncate max-w-[150px]">{currentUser.email}</span>
        </span>
        <ChevronDown size={18} className="ml-1 hidden text-ink/70 sm:block" />
      </button>

      {open && (
        <div className="menu-popover min-w-[240px] right-0">
          <div className="px-3 pb-2 pt-1.5">
            <p className="text-[14.5px] font-semibold">{currentUser.name}</p>
            <p className="break-all text-[12.5px] text-muted">{currentUser.email}</p>
          </div>
          <hr />
          <Link
            href="/collaborators"
            onClick={() => setOpen(false)}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-[14.5px] font-medium text-ink transition hover:bg-[#eef6f0]"
          >
            <Users size={16} className="shrink-0 text-ink/55" /> Collaborators
            {pendingRequests > 0 && (
              <span className="ml-auto grid h-[20px] min-w-[20px] place-items-center rounded-full bg-red-500 px-1.5 text-[11px] font-bold text-white">{pendingRequests}</span>
            )}
          </Link>
          <button
            onClick={() => {
              setOpen(false);
              setPasswordOpen(true);
            }}
          >
            <KeyRound size={16} /> Change password
          </button>
          <button className="danger" onClick={signOut}>
            <LogOut size={16} /> Sign out
          </button>
        </div>
      )}

      {passwordOpen && <PasswordModal onClose={() => setPasswordOpen(false)} />}
    </div>
  );
}
