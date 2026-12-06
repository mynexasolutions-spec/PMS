import ExpenseFolderView from "@/components/expenses/ExpenseFolderView";

export const metadata = { title: "Expense Folder – Nexa PMS" };

export default async function Page({ params, searchParams }) {
  const { id } = await params;
  const { tab } = await searchParams;
  const folderId = Number(id);
  return <ExpenseFolderView folderId={Number.isInteger(folderId) ? folderId : -1} initialTab={typeof tab === "string" ? tab : "kanban"} />;
}
