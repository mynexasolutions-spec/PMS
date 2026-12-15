"use client";

import { useEffect, useState } from "react";
import { History, RotateCcw } from "lucide-react";
import Modal from "@/components/ui/Modal";
import { request } from "@/lib/api";
import PageEditor from "./PageEditor";
import { formatWhen } from "./format";

/** The page's saved versions: pick one to preview it, and put it back when the viewer may edit. */
export default function PageHistoryModal({ url, imageBase, canRestore, onRestore, onClose, notify }) {
  const [versions, setVersions] = useState(null);
  const [selected, setSelected] = useState(null); // { id, title, content, ... }
  const [restoring, setRestoring] = useState(false);

  async function pick(id) {
    const { ok, data } = await request(`${url}?versionId=${id}`);
    if (ok) setSelected(data.version);
    else notify(data?.error ?? "Could not load this version.");
  }

  useEffect(() => {
    request(url).then(({ ok, data }) => {
      if (!ok) return notify(data?.error ?? "Could not load the history.");
      setVersions(data.versions);
      if (data.versions[0]) pick(data.versions[0].id);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  async function restore() {
    setRestoring(true);
    const done = await onRestore(selected.id);
    setRestoring(false);
    if (done) onClose();
  }

  const latestId = versions?.[0]?.id;
  return (
    <Modal
      eyebrow="Page history"
      title="Versions"
      subtitle="Edits are saved automatically; each person's edits within 10 minutes form one version."
      icon={<History size={22} />}
      size="full"
      compact
      onClose={onClose}
      footer={
        canRestore && selected && selected.id !== latestId ? (
          <div className="flex justify-end">
            <button type="button" className="btn-primary" disabled={restoring} onClick={restore}>
              <RotateCcw size={16} /> {restoring ? "Restoring…" : "Restore this version"}
            </button>
          </div>
        ) : null
      }
    >
      {!versions ? (
        <p className="py-6 text-center text-[13.5px] text-muted">Loading…</p>
      ) : versions.length === 0 ? (
        <p className="py-6 text-center text-[13.5px] text-muted">No saved versions yet.</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-[230px_1fr]">
          <ul className="max-h-[55vh] space-y-1 overflow-y-auto pr-1">
            {versions.map((v) => (
              <li key={v.id}>
                <button
                  type="button"
                  onClick={() => pick(v.id)}
                  className={`w-full rounded-lg px-3 py-2 text-left transition ${selected?.id === v.id ? "bg-brand-50 ring-1 ring-brand-200" : "hover:bg-black/5"}`}
                >
                  <span className="block text-[13.5px] font-semibold">{formatWhen(v.createdAt)}</span>
                  <span className="block truncate text-[12px] text-muted">
                    {v.savedByName ?? "A former member"}
                    {v.id === latestId ? " · current" : ""}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className="min-h-[300px] rounded-xl border border-line p-4">
            {selected ? (
              <>
                <h2 className="mb-2 text-[22px] font-bold">{selected.title}</h2>
                <PageEditor key={selected.id} content={selected.content} editable={false} imageBase={imageBase} />
              </>
            ) : (
              <p className="text-[13.5px] text-muted">Pick a version to preview it.</p>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
