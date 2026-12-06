import { authorize } from "@/lib/auth";
import { acceptInvite, declineInvite, getMembership, getVisibleFolder, markInviteNotificationsRead } from "@/lib/db/expenses";
import { createNotification } from "@/lib/db/repo";
import { fail, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Accept or decline an invitation to an expense folder. */
export async function POST(request) {
  const auth = await authorize(request);
  if (auth.error) return auth.error;

  const body = await readJson(request);
  const folderId = Number(body?.folderId);
  const accept = body?.action === "accept";
  const folder = Number.isInteger(folderId) ? getVisibleFolder(folderId) : null;
  if (!folder) return fail("Expense folder not found.", 404);
  if (getMembership(folderId, auth.user.id)?.status !== "pending") return fail("There is no pending invitation for you in this folder.", 404);

  if (accept) acceptInvite(folderId, auth.user.id);
  else declineInvite(folderId, auth.user.id);
  markInviteNotificationsRead(folderId, auth.user.id);

  try {
    createNotification({
      userId: folder.createdBy,
      title: accept ? "Expense invitation accepted" : "Expense invitation declined",
      message: `${auth.user.name} ${accept ? "joined" : "declined to join"} the expense folder "${folder.name}"`,
      link: `/expenses/${folderId}?tab=team`,
    });
  } catch (err) {
    console.error("Failed to notify folder owner:", err);
  }

  return Response.json({ accepted: accept, folderId, folderName: folder.name });
}
