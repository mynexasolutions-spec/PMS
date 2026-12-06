"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, FolderPlus, Hourglass, Lock, Users, Wallet, X } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import Greeting from "@/components/overview/Greeting";
import Modal from "@/components/ui/Modal";
import { request } from "@/lib/api";
import { SWATCHES, formatINR } from "./format";
import { ColorSwatches } from "./ui";

/** Expense Management home: the folders you own or joined, your pending invitations, and (with access) "New folder". */
export default function ExpenseFoldersView() {
  const router = useRouter();
  const { notify, respondExpenseInvite, refreshExpenseAccess } = useApp();
  const [data, setData] = useState(null);
  const [creating, setCreating] = useState(false);
  const [busyInvite, setBusyInvite] = useState(null);

  async function load() {
    const result = await refreshExpenseAccess();
    setData(result ?? { canCreate: false, folders: [], invites: [] });
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function answer(invite, action) {
    setBusyInvite(invite.folderId);
    const { ok } = await respondExpenseInvite({ folderId: invite.folderId, action });
    setBusyInvite(null);
    if (ok && action === "accept") router.push(`/expenses/${invite.folderId}`);
    else if (ok) load();
  }

  const hasAnything = data && (data.canCreate || data.folders.length || data.invites.length);

  return (
    <div className="wide-type space-y-4 px-3.5 pb-6 pt-3 sm:px-5 sm:pt-4 md:px-[30px]">
      <Greeting showWave={false} showQuote={false} title="Expense Management" subtitle="Track every onboarded project, its spending and what's left as profit." />

      {!data ? (
        <div className="empty-view">Loading…</div>
      ) : !hasAnything ? (
        <div className="panel flex flex-col items-center gap-3 px-6 py-12 text-center">
          <div className="grid h-14 w-14 place-items-center rounded-2xl bg-[#eef8f0] text-brand-700">
            <Lock size={24} />
          </div>
          <h2 className="text-[18px] font-bold">Expense Management isn&apos;t enabled for you</h2>
          <p className="max-w-[440px] text-[14px] text-muted">
            It is available to administration accounts, and to people they invite to an expense folder. Ask your administrator for access.
          </p>
        </div>
      ) : (
        <>
          {data.invites.length > 0 && (
            <section className="panel p-4 sm:p-5">
              <p className="eyebrow">Invitations</p>
              <div className="mt-3 space-y-2.5">
                {data.invites.map((invite) => (
                  <div key={invite.folderId} className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50/60 p-3.5 sm:flex-row sm:items-center">
                    <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-white" style={{ background: invite.color }}>
                      <Wallet size={18} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[15px] font-bold">{invite.folderName}</p>
                      <p className="text-[13px] text-muted">
                        {invite.inviterName} invited you as {invite.role === "admin" ? "Folder Admin" : "Member"}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button type="button" disabled={busyInvite === invite.folderId} onClick={() => answer(invite, "accept")} className="btn-primary btn-compact">
                        <Check size={15} /> Accept
                      </button>
                      <button type="button" disabled={busyInvite === invite.folderId} onClick={() => answer(invite, "decline")} className="btn-secondary btn-compact">
                        <X size={15} /> Decline
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <div>
              <p className="eyebrow">Folders</p>
              <h2 className="text-[19px] font-bold tracking-tight">Your expense folders</h2>
            </div>
            {data.canCreate && (
              <button type="button" onClick={() => setCreating(true)} className="btn-primary ml-auto">
                <FolderPlus size={17} /> New folder
              </button>
            )}
          </div>

          {data.folders.length === 0 ? (
            <div className="empty-view">
              {data.canCreate ? "No folders yet. Create one, then invite the people who bring in projects." : "You haven't joined an expense folder yet."}
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {data.folders.map((folder) => {
                return (
                  <Link key={folder.id} href={`/expenses/${folder.id}`} className="panel group overflow-hidden transition hover:-translate-y-0.5 hover:shadow-md">
                    <div className="h-[5px]" style={{ background: folder.color }} />
                    <div className="p-4">
                      <div className="flex items-start gap-3">
                        <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-white" style={{ background: folder.color }}>
                          <Wallet size={20} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <h3 className="truncate text-[16px] font-bold group-hover:text-brand-800">{folder.name}</h3>
                          <p className="truncate text-[12.5px] text-muted">{folder.description || `Owner: ${folder.createdByName}`}</p>
                        </div>
                        <span
                          className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${
                            folder.myRole === "admin" ? "bg-[#cdeed4] text-brand-800" : "bg-gray-100 text-ink/70"
                          }`}
                        >
                          {folder.isOwner ? "Owner" : folder.myRole === "admin" ? "Admin" : "Member"}
                        </span>
                      </div>
                      <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                        <Metric label="Received" value={formatINR(folder.received)} tone="text-emerald-700" />
                        <Metric label="To collect" value={formatINR(folder.toCollect)} tone="text-blue-700" />
                        <Metric label="Spent" value={formatINR(folder.spent)} />
                      </div>
                      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-muted">
                        <span>
                          {folder.projects} project{folder.projects === 1 ? "" : "s"} · {formatINR(folder.dealValue)}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Users size={13} /> {folder.memberCount}
                        </span>
                        {folder.pending > 0 && (
                          <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                            <Hourglass size={13} /> {folder.pending} pending
                          </span>
                        )}
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </>
      )}

      {creating && (
        <NewFolderModal
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            notify("Folder created.");
            router.push(`/expenses/${id}`);
          }}
        />
      )}
    </div>
  );
}

function Metric({ label, value, tone = "text-ink" }) {
  return (
    <div className="rounded-xl bg-[#f6faf7] px-2 py-2 ring-1 ring-line/70">
      <p className={`truncate text-[14.5px] font-extrabold ${tone}`}>{value}</p>
      <p className="text-[10.5px] font-semibold uppercase tracking-wider text-muted">{label}</p>
    </div>
  );
}

function NewFolderModal({ onClose, onCreated }) {
  const { notify } = useApp();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [color, setColor] = useState(SWATCHES[3]);
  const [saving, setSaving] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    const { ok, data } = await request("/api/expense-folders", "POST", { name, description, color });
    setSaving(false);
    if (!ok) return notify(data?.error ?? "Could not create the folder.");
    onCreated(data.id);
  }

  return (
    <Modal title="New expense folder" subtitle="Comes with default Kanban columns and expense categories; you can change both." icon={<FolderPlus size={24} />} onClose={onClose} size="narrow">
      <form onSubmit={submit} className="space-y-4">
        <label className="field">
          Folder name
          <input autoFocus required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Sales FY 2026-27" />
        </label>
        <label className="field">
          Description <span className="text-muted">(optional)</span>
          <textarea rows={2} maxLength={200} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <div className="field">
          Colour
          <ColorSwatches value={color} onChange={setColor} />
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="btn-secondary">
            Cancel
          </button>
          <button type="submit" disabled={saving || !name.trim()} className="btn-primary">
            {saving ? "Creating…" : "Create folder"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
