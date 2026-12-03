"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search, UserPlus, Users, X } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import Avatar from "./Avatar";
import Modal from "./Modal";

/** Shared team-member option row used in both the search popup and the team dropdown. */
function MemberOptionRow({ user, isSelected, isMe, onSelect }) {
  return (
    <button
      type="button"
      onClick={() => onSelect(user.id)}
      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition ${
        isSelected ? "bg-[#e8f6ec] text-brand-900" : "text-ink hover:bg-[#f5f8f6]"
      }`}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <Avatar name={user.name} id={user.id} size={26} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className={`truncate text-[12.5px] sm:text-[13px] leading-tight ${isSelected ? "font-bold" : "font-semibold"}`}>
              {user.name}
            </span>
            {isMe && (
              <span className="shrink-0 rounded-full border border-brand-200 bg-brand-50 px-1.5 py-0.2 text-[9.5px] font-bold text-brand-800">
                You
              </span>
            )}
            {user.role && (
              <span
                className={`shrink-0 rounded-full border px-1.5 py-0.2 text-[9.5px] font-semibold ${
                  user.role === "admin"
                    ? "border-amber-200 bg-amber-50 text-amber-800"
                    : "border-slate-200 bg-slate-100 text-slate-600"
                }`}
              >
                {user.role === "admin" ? "Admin" : "Member"}
              </span>
            )}
          </div>
          {user.email && <p className="truncate text-[11px] text-muted">{user.email}</p>}
        </div>
      </div>
      {isSelected && <Check size={14} className="shrink-0 text-brand-700" />}
    </button>
  );
}

/** An avatar trigger button that opens a compact, responsive assignment modal with type-to-popup search and a 2-row scrollable team dropdown. */
export default function AssigneePicker({
  value,
  onChange,
  size = 26,
  className = "",
  align = "left",
  allowedUsers = null,
  projectId = null,
  taskKey = null,
  taskTitle = null,
}) {
  const { users: allUsers, projects, currentUser, isMember } = useApp();
  const [open, setOpen] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [selectedId, setSelectedId] = useState(value ?? null);
  const [searchQuery, setSearchQuery] = useState("");
  const searchInputRef = useRef(null);

  const project = useMemo(
    () => (projectId != null ? projects?.find((p) => Number(p.id) === Number(projectId)) ?? null : null),
    [projectId, projects],
  );

  const teamUsers = useMemo(() => {
    if (allowedUsers) {
      return allowedUsers.filter((u) => u.active !== false && u.active !== 0);
    }

    if (project) {
      const memberMap = new Map();
      for (const m of project.members || []) {
        if (m.status === "pending") continue;
        if (m.active === 0 || m.active === false) continue;
        const id = Number(m.userId ?? m.id);
        if (!Number.isFinite(id) || memberMap.has(id)) continue;
        memberMap.set(id, {
          id,
          name: m.name,
          email: m.email || "",
          role: m.role || "member",
          active: true,
        });
      }

      const extraIds = [project.createdBy, project.assigneeId].filter((id) => id != null);
      for (const rawId of extraIds) {
        const id = Number(rawId);
        if (!Number.isFinite(id) || memberMap.has(id)) continue;
        const found = (allUsers || []).find((u) => Number(u.id) === id && u.active !== false && u.active !== 0);
        if (found) {
          memberMap.set(id, {
            id: Number(found.id),
            name: found.name,
            email: found.email || "",
            role: Number(project.createdBy) === id ? "admin" : "member",
            active: true,
          });
        }
      }

      const list = Array.from(memberMap.values());
      if (list.length === 0 && currentUser) {
        return [currentUser];
      }
      return list;
    }

    return (allUsers || []).filter((u) => u.active);
  }, [allowedUsers, project, allUsers, currentUser]);

  const person = useMemo(() => {
    if (value == null) return null;
    return (
      teamUsers.find((user) => Number(user.id) === Number(value)) ||
      (allUsers || []).find((user) => Number(user.id) === Number(value)) ||
      null
    );
  }, [teamUsers, allUsers, value]);

  const selectedPerson = useMemo(() => {
    if (selectedId == null) return null;
    return (
      teamUsers.find((user) => Number(user.id) === Number(selectedId)) ||
      (allUsers || []).find((user) => Number(user.id) === Number(selectedId)) ||
      null
    );
  }, [teamUsers, allUsers, selectedId]);

  const trimmedSearch = searchQuery.trim().toLowerCase();
  const hasSearch = trimmedSearch.length > 0;

  const filteredUsers = useMemo(() => {
    if (!trimmedSearch) return teamUsers;
    return teamUsers.filter(
      (user) =>
        (user.name || "").toLowerCase().includes(trimmedSearch) ||
        (user.email || "").toLowerCase().includes(trimmedSearch),
    );
  }, [teamUsers, trimmedSearch]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 20);
    return () => window.clearTimeout(timer);
  }, [open]);

  const openModal = (event) => {
    event.stopPropagation();
    setSelectedId(value ?? null);
    setDropdownOpen(false);
    setSearchQuery("");
    setOpen(true);
  };

  const handleSelectFromSearch = (userId) => {
    setSelectedId(userId);
    setSearchQuery("");
    setDropdownOpen(false);
  };

  const handleSelectFromDropdown = (userId) => {
    setSelectedId(userId);
    setDropdownOpen(false);
  };

  const toggleDropdown = () => {
    setDropdownOpen((prev) => {
      const next = !prev;
      if (next) setSearchQuery("");
      return next;
    });
  };

  const handleSave = () => {
    const nextVal = selectedId ?? null;
    const prevVal = value ?? null;
    if (nextVal !== prevVal) {
      onChange(nextVal);
    }
    setOpen(false);
  };

  if (isMember) {
    return (
      <div className={className} title={person ? `Assigned to ${person.name}` : "Unassigned"}>
        {person ? (
          <Avatar user={person} size={size} />
        ) : (
          <span className="grid place-items-center rounded-full border border-dashed border-ink/35 text-ink/55" style={{ width: size, height: size }}>
            <UserPlus size={Math.round(size * 0.55)} />
          </span>
        )}
      </div>
    );
  }

  return (
    <div className={`relative ${className}`} data-align={align}>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={person ? `Assigned to ${person.name}. Change` : "Unassigned. Assign"}
        title={person ? `Assigned to ${person.name} — click to change` : "Unassigned — click to assign"}
        onClick={openModal}
        className="grid place-items-center rounded-full transition hover:ring-2 hover:ring-brand-300"
      >
        {person ? (
          <Avatar user={person} size={size} />
        ) : (
          <span className="grid place-items-center rounded-full border border-dashed border-ink/35 text-ink/55" style={{ width: size, height: size }}>
            <UserPlus size={Math.round(size * 0.55)} />
          </span>
        )}
      </button>

      {open && (
        <Modal
          compact
          size="narrow"
          icon={<UserPlus size={20} className="text-brand-700" />}
          eyebrow={project?.name || (taskKey ? `Task ${taskKey}` : "Task Assignment")}
          title="Assign team member"
          subtitle={
            taskTitle
              ? taskKey
                ? `${taskKey} · ${taskTitle}`
                : taskTitle
              : "Search by name or pick from the project team."
          }
          onClose={() => setOpen(false)}
        >
          <div className="space-y-3.5">
            {/* 1. Search Bar with Type-to-Open Popup */}
            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-[11.5px] sm:text-[12px] font-semibold text-ink/80">
                <Search size={12} className="text-brand-700" />
                <span>Search by Name</span>
              </label>

              <div className="relative flex items-center rounded-xl border border-line bg-[#f8faf9] px-3 py-2 transition focus-within:border-brand-500 focus-within:bg-white focus-within:ring-2 focus-within:ring-brand-500/15">
                <Search size={14} className="pointer-events-none shrink-0 text-ink/45" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSearchQuery(val);
                    if (val.trim().length > 0 && dropdownOpen) {
                      setDropdownOpen(false);
                    }
                  }}
                  placeholder="Search member by name or email..."
                  className="w-full bg-transparent pl-2 pr-6 text-[13px] font-medium text-ink outline-none placeholder:text-ink/50"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery("");
                      searchInputRef.current?.focus();
                    }}
                    className="absolute right-2 grid h-5 w-5 place-items-center rounded-md text-ink/45 hover:bg-black/5 hover:text-ink"
                    title="Clear search"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>

              {/* Type-to-Open Search Popup (max 2 visible, rest scroll) */}
              {hasSearch && (
                <div className="mt-1.5 overflow-hidden rounded-xl border border-brand-200 bg-white shadow-lg animate-in fade-in duration-100">
                  <div className="max-h-[116px] overflow-y-auto custom-scrollbar divide-y divide-line/40 p-1">
                    {filteredUsers.map((user) => (
                      <MemberOptionRow
                        key={user.id}
                        user={user}
                        isSelected={selectedId != null && Number(selectedId) === Number(user.id)}
                        isMe={currentUser?.id != null && Number(user.id) === Number(currentUser.id)}
                        onSelect={handleSelectFromSearch}
                      />
                    ))}

                    {filteredUsers.length === 0 && (
                      <div className="px-3 py-4 text-center text-[12px] text-muted">
                        No team members matching &ldquo;{searchQuery.trim()}&rdquo;.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* 2. Project Team Dropdown (closed by default; 2 items visible at a time when open) */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="inline-flex items-center gap-1.5 text-[11.5px] sm:text-[12px] font-semibold text-ink/80">
                  <Users size={13} className="text-brand-700" />
                  <span>Project Team</span>
                </label>
                <span className="text-[11px] font-medium text-muted">
                  {teamUsers.length} {teamUsers.length === 1 ? "member" : "members"}
                </span>
              </div>

              <button
                type="button"
                onClick={toggleDropdown}
                aria-expanded={dropdownOpen}
                className={`flex w-full items-center justify-between gap-2.5 rounded-xl border bg-white px-3 py-2 text-left transition shadow-2xs ${
                  dropdownOpen
                    ? "border-brand-500 ring-2 ring-brand-500/15"
                    : "border-line hover:border-slate-300"
                }`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  {selectedPerson ? (
                    <>
                      <Avatar user={selectedPerson} size={26} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-[13px] sm:text-[13.5px] font-semibold text-ink">
                            {selectedPerson.name}
                          </span>
                          {selectedPerson.role && (
                            <span
                              className={`shrink-0 rounded-full border px-1.5 py-0.2 text-[9.5px] font-bold uppercase tracking-wide ${
                                selectedPerson.role === "admin"
                                  ? "border-amber-200 bg-amber-50 text-amber-800"
                                  : "border-slate-200 bg-slate-100 text-slate-600"
                              }`}
                            >
                              {selectedPerson.role === "admin" ? "Admin" : "Member"}
                            </span>
                          )}
                        </div>
                        {selectedPerson.email && (
                          <p className="truncate text-[11px] text-muted">{selectedPerson.email}</p>
                        )}
                      </div>
                    </>
                  ) : (
                    <>
                      <span className="grid h-[26px] w-[26px] shrink-0 place-items-center rounded-full border border-dashed border-ink/30 bg-slate-50 text-ink/60">
                        <UserPlus size={13} />
                      </span>
                      <div className="min-w-0">
                        <p className="text-[13px] sm:text-[13.5px] font-medium text-ink/75">Unassigned</p>
                        <p className="text-[11px] text-muted">Choose from project team</p>
                      </div>
                    </>
                  )}
                </div>

                <ChevronDown
                  size={16}
                  className={`shrink-0 text-ink/60 transition-transform duration-150 ${
                    dropdownOpen ? "rotate-180" : ""
                  }`}
                />
              </button>

              {dropdownOpen && (
                <div className="mt-1.5 overflow-hidden rounded-xl border border-line bg-white shadow-md animate-in fade-in duration-100">
                  <div className="max-h-[116px] overflow-y-auto custom-scrollbar divide-y divide-line/40 p-1">
                    <button
                      type="button"
                      onClick={() => handleSelectFromDropdown(null)}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition ${
                        selectedId == null ? "bg-[#e8f6ec] text-brand-900" : "text-ink hover:bg-[#f5f8f6]"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="grid h-[26px] w-[26px] shrink-0 place-items-center rounded-full border border-dashed border-ink/30 bg-slate-50 text-ink/55">
                          <UserPlus size={13} />
                        </span>
                        <div className="min-w-0">
                          <p className={`text-[12.5px] sm:text-[13px] leading-tight ${selectedId == null ? "font-bold" : "font-medium"}`}>
                            Unassigned
                          </p>
                          <p className="text-[11px] text-muted">Clear current assignee</p>
                        </div>
                      </div>
                      {selectedId == null && <Check size={14} className="shrink-0 text-brand-700" />}
                    </button>

                    {teamUsers.map((user) => (
                      <MemberOptionRow
                        key={user.id}
                        user={user}
                        isSelected={selectedId != null && Number(selectedId) === Number(user.id)}
                        isMe={currentUser?.id != null && Number(user.id) === Number(currentUser.id)}
                        onSelect={handleSelectFromDropdown}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Footer Actions (Always visible) */}
            <div className="flex items-center justify-end gap-2 border-t border-line/60 pt-3">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="btn-secondary btn-compact"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSave}
                className="btn-primary btn-compact"
              >
                Save Assignment
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
