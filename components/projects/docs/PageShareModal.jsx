"use client";

import { useEffect, useState } from "react";
import { Lock, Users } from "lucide-react";
import Modal from "@/components/ui/Modal";
import Avatar from "@/components/ui/Avatar";
import { request } from "@/lib/api";

const LEVELS = [
  ["none", "No access"],
  ["view", "Can view"],
  ["edit", "Can edit"],
];

function LevelSelect({ value, onChange, label }) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-9 shrink-0 rounded-lg border border-line bg-white px-2 text-[13px] outline-none focus:border-brand-500"
    >
      {LEVELS.map(([v, text]) => (
        <option key={v} value={v}>
          {text}
        </option>
      ))}
    </select>
  );
}

/** Shares a page with this project's members only: everyone at once, or person by person. Admins always have access. */
export default function PageShareModal({ url, pageTitle, onClose, onSaved, notify }) {
  const [loaded, setLoaded] = useState(null);
  const [memberAccess, setMemberAccess] = useState("none");
  const [levels, setLevels] = useState({}); // userId -> "none" | "view" | "edit"
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    request(url).then(({ ok, data }) => {
      if (!live) return;
      if (!ok) {
        notify(data?.error ?? "Could not load sharing settings.");
        onClose();
        return;
      }
      setLoaded(data);
      setMemberAccess(data.memberAccess);
      setLevels(Object.fromEntries(data.shares.map((s) => [s.userId, s.canEdit ? "edit" : "view"])));
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  async function save() {
    setSaving(true);
    const shares = Object.entries(levels)
      .filter(([, level]) => level !== "none")
      .map(([userId, level]) => ({ userId: Number(userId), canEdit: level === "edit" }));
    const { ok, data } = await request(url, "PUT", { memberAccess, shares });
    setSaving(false);
    if (!ok) return notify(data?.error ?? "Could not save sharing settings.");
    onSaved(data);
    notify("Sharing updated.");
    onClose();
  }

  const people = loaded?.members ?? [];
  return (
    <Modal
      eyebrow="Share page"
      title={pageTitle}
      subtitle="Only members of this project can be given access."
      icon={<Users size={22} />}
      size="default"
      compact
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn-primary" disabled={!loaded || saving} onClick={save}>
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      }
    >
      {!loaded ? (
        <p className="py-6 text-center text-[13.5px] text-muted">Loading…</p>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center gap-3 rounded-xl border border-line bg-[#f8fbf9] p-3">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700">
              <Users size={18} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[14px] font-semibold">Everyone in this project</p>
              <p className="text-[12px] text-muted">All {people.length} members</p>
            </div>
            <LevelSelect label="Access for everyone in the project" value={memberAccess} onChange={setMemberAccess} />
          </div>

          <div>
            <p className="mb-2 text-[12.5px] font-semibold uppercase tracking-[0.12em] text-ink/60">People</p>
            <ul className="divide-y divide-line rounded-xl border border-line">
              {people.map((m) => (
                <li key={m.userId} className="flex items-center gap-3 p-2.5">
                  <Avatar name={m.name} id={m.userId} size={30} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px] font-semibold">{m.name}</p>
                    <p className="truncate text-[12px] text-muted">{m.email}</p>
                  </div>
                  {m.always ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-brand-50 px-2.5 py-1 text-[12px] font-semibold text-brand-800">
                      <Lock size={12} /> {m.always === "creator" ? "Creator" : "Project Admin"} · full access
                    </span>
                  ) : (
                    <LevelSelect
                      label={`Access for ${m.name}`}
                      value={levels[m.userId] ?? "none"}
                      onChange={(v) => setLevels((prev) => ({ ...prev, [m.userId]: v }))}
                    />
                  )}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[12px] text-muted">
              A person gets the higher of their own access and the access for everyone. Workspace admins in the project can always open every page.
            </p>
          </div>
        </div>
      )}
    </Modal>
  );
}
