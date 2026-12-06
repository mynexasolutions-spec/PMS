import { deleteUserSessions, getUser, updateUser } from "@/lib/db/users";
import { fail, idFrom, readJson } from "@/lib/http";
import { getSuperadminSession } from "@/lib/superadmin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** From the Superadmin Dashboard: { active } blocks or unblocks an account; { expenseAccess } switches Expense Management. */
export async function PATCH(request, { params }) {
  const session = await getSuperadminSession();
  if (!session) {
    return fail("Unauthorized superadmin access.", 401);
  }

  const id = await idFrom(params);
  const target = id === null ? null : getUser(id);
  if (!target) {
    return fail("Account not found.", 404);
  }

  const body = await readJson(request);
  if (!body || (typeof body.active !== "boolean" && typeof body.expenseAccess !== "boolean")) {
    return fail("Invalid request.", 400);
  }

  // Switching Expense Management off hides this account's expense folders from everyone; the data is kept.
  if (typeof body.expenseAccess === "boolean") {
    const updated = updateUser(id, { expenseAccess: body.expenseAccess });
    return Response.json({ user: updated });
  }

  const updated = updateUser(id, { active: body.active });
  if (body.active === false) {
    // Immediately sign the blocked user out of all active sessions
    deleteUserSessions(id);
  }

  return Response.json({ user: updated });
}
