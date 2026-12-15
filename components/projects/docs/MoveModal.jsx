"use client";

import { useState } from "react";
import { Check, Folder, FolderInput, Home } from "lucide-react";

/**
 * Picks the folder an item moves into (for a folder also "Top level").
 * `item`: { kind, id, name, from } where `from` is the folder it is in now (null = top level).
 * `foldersByParent`: Map(parentId -> folder[]) of the folders not in the trash.
 */
export default function MoveModal({ item, foldersByParent, onCancel, onMove }) {
  const [target, setTarget] = useState(undefined); // undefined = nothing picked yet, null = top level
  const [saving, setSaving] = useState(false);
  const isFolder = item.kind === "folder";

  function renderLevel(parentId, depth) {
    return (foldersByParent.get(parentId) ?? []).map((f) => {
      // A folder can't go inside itself or its own sub-folders: that branch is left out.
      if (isFolder && f.id === item.id) return null;
      const here = f.id === item.from;
      const picked = target === f.id;
      return (
        <li key={f.id}>
          <button
            type="button"
            disabled={here}
            onClick={() => setTarget(f.id)}
            onDoubleClick={() => !here && submit(f.id)}
            style={{ paddingLeft: 10 + depth * 18 }}
            className={`flex w-full items-center gap-2 rounded-lg py-2 pr-3 text-left text-[14px] transition disabled:cursor-default disabled:opacity-55 ${
              picked ? "bg-brand-50 font-semibold text-brand-800 ring-1 ring-brand-300" : "hover:bg-[#f2f8f4]"
            }`}
          >
            <Folder size={16} className="shrink-0 fill-brand-100 text-brand-700" />
            <span className="min-w-0 flex-1 truncate">{f.name}</span>
            {here && <span className="shrink-0 text-[11.5px] font-medium text-muted">Current</span>}
            {picked && <Check size={15} className="shrink-0 text-brand-700" />}
          </button>
          <ul>{renderLevel(f.id, depth + 1)}</ul>
        </li>
      );
    });
  }

  async function submit(to = target) {
    if (to === undefined || saving) return;
    setSaving(true);
    const ok = await onMove(to);
    setSaving(false);
    if (ok) onCancel();
  }

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-[70] flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs" onClick={onCancel}>
      <div className="flex max-h-[80vh] w-full max-w-md flex-col rounded-2xl border border-line bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="border-b border-line p-5 pb-3">
          <h3 className="flex items-center gap-2 text-[17px] font-bold">
            <FolderInput size={18} className="text-brand-700" /> Move “{item.name}”
          </h3>
          <p className="mt-1 text-[13px] text-muted">Pick the folder it should go into.</p>
        </div>
        <ul className="custom-scrollbar min-h-0 flex-1 space-y-px overflow-y-auto p-3">
          {isFolder && (
            <li>
              <button
                type="button"
                disabled={item.from == null}
                onClick={() => setTarget(null)}
                className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[14px] transition disabled:cursor-default disabled:opacity-55 ${
                  target === null ? "bg-brand-50 font-semibold text-brand-800 ring-1 ring-brand-300" : "hover:bg-[#f2f8f4]"
                }`}
              >
                <Home size={16} className="shrink-0 text-brand-700" />
                <span className="flex-1">Top level</span>
                {item.from == null && <span className="text-[11.5px] font-medium text-muted">Current</span>}
              </button>
            </li>
          )}
          {renderLevel(null, 0)}
        </ul>
        <div className="flex justify-end gap-2 border-t border-line p-4">
          <button type="button" onClick={onCancel} className="btn-secondary">
            Cancel
          </button>
          <button type="button" onClick={() => submit()} disabled={target === undefined || saving} className="btn-primary disabled:opacity-50">
            {saving ? "Moving…" : "Move here"}
          </button>
        </div>
      </div>
    </div>
  );
}
