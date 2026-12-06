import { authorize } from "@/lib/auth";
import { createFolder, getPendingInvites, hasExpenseAccess, listFoldersFor } from "@/lib/db/expenses";
import { cleanColor, cleanText } from "@/lib/expenseApi";
import { fail, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The folders this user can open, their pending invitations, and whether they may create folders. */
export async function GET(request) {
  const auth = await authorize(request);
  if (auth.error) return auth.error;
  return Response.json({
    canCreate: hasExpenseAccess(auth.user.id),
    folders: listFoldersFor(auth.user.id),
    invites: getPendingInvites(auth.user.id),
  });
}

/** Only accounts the superadmin switched Expense Management on for can create folders. */
export async function POST(request) {
  const auth = await authorize(request);
  if (auth.error) return auth.error;
  if (!hasExpenseAccess(auth.user.id)) return fail("Expense Management is not enabled for your account.", 403);

  const body = await readJson(request);
  const name = cleanText(body?.name, 60);
  if (!name) return fail("A folder name is required.");
  const description = cleanText(body?.description, 200) ?? null;
  const id = createFolder({ name, description, color: cleanColor(body?.color, "#2e9e4f"), userId: auth.user.id });
  return Response.json({ id }, { status: 201 });
}
