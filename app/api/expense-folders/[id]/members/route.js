import { getMembership, inviteMember, removeMember, setMemberRole } from "@/lib/db/expenses";
import { createNotification } from "@/lib/db/repo";
import { getUser, getUserByEmail } from "@/lib/db/users";
import { folderJson, loadFolder } from "@/lib/expenseApi";
import { fail, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Invite someone (by user id or email). They get access only after accepting. Folder admins only. */
export async function POST(request, { params }) {
  const ctx = await loadFolder(request, params, { admin: true });
  if (ctx.error) return ctx.error;

  const body = await readJson(request);
  const role = body?.role === "admin" ? "admin" : "member";
  const target = body?.userId ? getUser(Number(body.userId)) : getUserByEmail(String(body?.email ?? "").trim());
  if (!target) return fail("No registered account found with this email.", 404);
  if (!target.active) return fail("This account is currently inactive.");
  if (target.id === ctx.folder.createdBy || getMembership(ctx.folderId, target.id)) {
    return fail("This person is already a member or has a pending invitation.");
  }

  inviteMember(ctx.folderId, target.id, role, ctx.user.id);
  try {
    createNotification({
      userId: target.id,
      title: "Expense Folder Invitation",
      message: `${ctx.user.name} invited you to the expense folder "${ctx.folder.name}" as ${role === "admin" ? "Folder Admin" : "Member"}`,
      link: "/expenses",
      type: "expense_invite",
      metadata: { expenseFolderId: ctx.folderId, folderName: ctx.folder.name, role, inviterName: ctx.user.name },
    });
  } catch (err) {
    console.error("Failed to notify invitee:", err);
  }
  return folderJson(ctx.folderId, ctx.user.id);
}

/** Change a member's role. The owner's role cannot change. */
export async function PATCH(request, { params }) {
  const ctx = await loadFolder(request, params, { admin: true });
  if (ctx.error) return ctx.error;

  const body = await readJson(request);
  const userId = Number(body?.userId);
  const role = body?.role === "admin" ? "admin" : "member";
  if (userId === ctx.folder.createdBy) return fail("The folder owner is always an admin.");
  if (!getMembership(ctx.folderId, userId)) return fail("Member not found.", 404);
  setMemberRole(ctx.folderId, userId, role);
  return folderJson(ctx.folderId, ctx.user.id);
}

/** Remove a member or cancel an invitation (admins), or leave the folder yourself. */
export async function DELETE(request, { params }) {
  const ctx = await loadFolder(request, params);
  if (ctx.error) return ctx.error;

  const userId = Number(new URL(request.url).searchParams.get("userId"));
  if (!userId) return fail("User ID is required.");
  if (userId === ctx.folder.createdBy) return fail("The folder owner cannot be removed.");
  if (userId !== ctx.user.id && !ctx.isAdmin) return fail("Only a folder admin can remove members.", 403);
  if (!removeMember(ctx.folderId, userId)) return fail("Member not found.", 404);

  if (userId === ctx.user.id) return Response.json({ left: true });
  return folderJson(ctx.folderId, ctx.user.id);
}
