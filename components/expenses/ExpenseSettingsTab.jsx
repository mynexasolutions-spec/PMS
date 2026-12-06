"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { request } from "@/lib/api";
import { ColorSwatches } from "./ui";

/** Folder admins: folder details, expense categories, and (owner only) deleting the folder. */
export default function ExpenseSettingsTab({ ctx }) {
  const { view, run } = ctx;
  const router = useRouter();
  const { confirmDialog, notify } = useApp();
  const [details, setDetails] = useState({ name: view.folder.name, description: view.folder.description ?? "", color: view.folder.color });
  const [saving, setSaving] = useState(false);

  async function saveDetails(event) {
    event.preventDefault();
    setSaving(true);
    if (await run("", "PATCH", details)) notify("Folder updated.");
    setSaving(false);
  }

  async function deleteFolder() {
    const ok = await confirmDialog({
      title: `Delete "${view.folder.name}"?`,
      message: "Every project, expense and receipt in this folder will be deleted for everyone. This can't be undone.",
      confirmText: "Delete folder",
      variant: "danger",
    });
    if (!ok) return;
    const { ok: deleted, data } = await request(`/api/expense-folders/${view.folder.id}`, "DELETE");
    if (!deleted) return notify(data?.error ?? "Could not delete the folder.");
    notify("Folder deleted.");
    router.push("/expenses");
  }

  const usage = new Map();
  for (const e of view.expenses) usage.set(e.categoryId, (usage.get(e.categoryId) ?? 0) + 1);

  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <section className="panel p-4 sm:p-5">
        <p className="eyebrow">Folder</p>
        <h3 className="text-[17px] font-bold">Details</h3>
        <form onSubmit={saveDetails} className="mt-3 space-y-3.5">
          <label className="field">
            Name
            <input required maxLength={60} value={details.name} onChange={(e) => setDetails({ ...details, name: e.target.value })} />
          </label>
          <label className="field">
            Description
            <textarea rows={2} maxLength={200} value={details.description} onChange={(e) => setDetails({ ...details, description: e.target.value })} />
          </label>
          <div className="field">
            Colour
            <ColorSwatches value={details.color} onChange={(color) => setDetails({ ...details, color })} />
          </div>
          <button type="submit" disabled={saving || !details.name.trim()} className="btn-primary">
            {saving ? "Saving…" : "Save details"}
          </button>
        </form>
        <p className="mt-4 rounded-lg bg-[#f6faf7] px-3 py-2 text-[12.5px] text-muted ring-1 ring-line">
          Kanban columns are managed on the board itself: use <strong>+ Column</strong>, or a column&apos;s ⋯ menu to rename, recolour, move or delete it.
        </p>

        {view.folder.isOwner && (
          <div className="mt-5 rounded-xl border border-red-200 bg-red-50/50 p-3.5">
            <p className="text-[14px] font-bold text-red-700">Delete folder</p>
            <p className="mt-0.5 text-[12.5px] text-red-700/80">Removes everything in it for every member.</p>
            <button type="button" onClick={deleteFolder} className="btn-secondary btn-compact mt-2.5 border-red-200 text-red-700 hover:bg-red-100">
              <Trash2 size={15} /> Delete this folder
            </button>
          </div>
        )}
      </section>

      <section className="panel p-4 sm:p-5">
        <p className="eyebrow">Expense categories</p>
        <h3 className="text-[17px] font-bold">{view.categories.length} categories</h3>
        <p className="mt-1 text-[13px] text-muted">Deleting a category keeps its expenses; they become uncategorised.</p>
        <CategoryForm onSave={(body) => run("/categories", "POST", body)} />
        <ul className="mt-3 divide-y divide-line">
          {view.categories.map((category) => (
            <CategoryRow
              key={category.id}
              category={category}
              used={usage.get(category.id) ?? 0}
              onSave={(body) => run("/categories", "PATCH", { categoryId: category.id, ...body })}
              onDelete={async () => {
                const ok = await confirmDialog({
                  title: `Delete "${category.name}"?`,
                  message: usage.get(category.id) ? `${usage.get(category.id)} expense(s) will become uncategorised.` : "No expenses use it.",
                  variant: "danger",
                });
                if (ok) run(`/categories?categoryId=${category.id}`, "DELETE");
              }}
            />
          ))}
        </ul>
      </section>
    </div>
  );
}

function CategoryForm({ onSave }) {
  const [name, setName] = useState("");
  const [color, setColor] = useState("#2b5fd6");
  const [saving, setSaving] = useState(false);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setSaving(true);
        if (await onSave({ name, color })) setName("");
        setSaving(false);
      }}
      className="mt-3 space-y-2.5 rounded-xl border border-line bg-[#fafcfb] p-3"
    >
      <div className="flex gap-2">
        <input
          required
          maxLength={40}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="New category, e.g. Courier"
          className="h-10 min-w-0 flex-1 rounded-lg border border-line bg-white px-3 text-[14px] outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
        />
        <button type="submit" disabled={saving || !name.trim()} className="btn-primary btn-compact">
          <Plus size={15} /> Add
        </button>
      </div>
      <ColorSwatches value={color} onChange={setColor} size={22} />
    </form>
  );
}

function CategoryRow({ category, used, onSave, onDelete }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(category.name);
  const [color, setColor] = useState(category.color);

  if (editing) {
    return (
      <li className="space-y-2 py-2.5">
        <div className="flex gap-2">
          <input
            autoFocus
            maxLength={40}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-white px-3 text-[14px] outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
          />
          <button type="button" aria-label="Save" disabled={!name.trim()} onClick={async () => (await onSave({ name, color })) && setEditing(false)} className="btn-primary btn-compact">
            <Check size={15} />
          </button>
          <button type="button" aria-label="Cancel" onClick={() => setEditing(false)} className="btn-secondary btn-compact">
            <X size={15} />
          </button>
        </div>
        <ColorSwatches value={color} onChange={setColor} size={20} />
      </li>
    );
  }

  return (
    <li className="flex items-center gap-2.5 py-2.5">
      <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: category.color }} />
      <span className="min-w-0 flex-1 truncate text-[14px] font-medium">{category.name}</span>
      <span className="text-[12px] text-muted">{used} used</span>
      <button type="button" className="dots-btn" aria-label={`Edit ${category.name}`} onClick={() => setEditing(true)}>
        <Pencil size={15} />
      </button>
      <button type="button" className="dots-btn text-red-600 hover:bg-red-50" aria-label={`Delete ${category.name}`} onClick={onDelete}>
        <Trash2 size={15} />
      </button>
    </li>
  );
}
