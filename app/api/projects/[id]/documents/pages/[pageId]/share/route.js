import { getProjectMembers, isProjectAdmin } from "@/lib/db/repo";
import { getPageShares, setPageSharing } from "@/lib/db/projectPages";
import { getProjectDocs } from "@/lib/db/projectDocs";
import { loadPage } from "@/lib/docPages";
import { fail, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ACCESS = new Set(["none", "view", "edit"]);

/** Accepted project members, each marked when they always have access (Project Admins and the page's creator). */
function membersFor(projectId, page) {
  return getProjectMembers(projectId)
    .filter((m) => m.status !== "pending")
    .map((m) => ({
      userId: m.userId,
      name: m.name,
      email: m.email,
      role: m.role,
      always: m.userId === page.createdBy ? "creator" : isProjectAdmin(projectId, m.userId) ? "admin" : null,
    }));
}

/** Who the page is shared with, and the project members it can be shared with. Only its creator or an admin. */
export async function GET(request, { params }) {
  const ctx = await loadPage(request, params);
  if (ctx.error) return ctx.error;
  if (ctx.access !== "manage") return fail("Only the page's creator or a Project Admin can share it.", 403);
  return Response.json({
    memberAccess: ctx.page.memberAccess,
    shares: getPageShares(ctx.page.id),
    members: membersFor(ctx.projectId, ctx.page),
  });
}

/** { memberAccess: "none"|"view"|"edit", shares: [{ userId, canEdit }] }: pages are shared only with this project's members. */
export async function PUT(request, { params }) {
  const ctx = await loadPage(request, params);
  if (ctx.error) return ctx.error;
  if (ctx.access !== "manage") return fail("Only the page's creator or a Project Admin can share it.", 403);
  const body = await readJson(request);
  if (!body || !ACCESS.has(body.memberAccess) || !Array.isArray(body.shares)) return fail("Invalid sharing settings.");

  const members = new Map(membersFor(ctx.projectId, ctx.page).map((m) => [m.userId, m]));
  const shares = [];
  const seen = new Set();
  for (const entry of body.shares) {
    const userId = Number(entry?.userId);
    const member = members.get(userId);
    if (!member) return fail("A page can only be shared with members of this project.");
    if (member.always || seen.has(userId)) continue; // creator and admins already have full access
    seen.add(userId);
    shares.push({ userId, canEdit: Boolean(entry.canEdit) });
  }
  setPageSharing(ctx.page.id, body.memberAccess, shares);
  return Response.json({
    memberAccess: body.memberAccess,
    shares: getPageShares(ctx.page.id),
    members: [...members.values()],
    ...getProjectDocs(ctx.projectId, ctx.viewer),
  });
}
