// Shared by the project document API routes (server only).
import { authorize } from "./auth.js";
import { getProject, isProjectAdmin, isProjectMember } from "./db/repo.js";
import { fail, idFrom } from "./http.js";

export const MAX_DOC_BYTES = 25 * 1024 * 1024;
export const MAX_DOCS_PER_UPLOAD = 10;
export const MAX_FOLDER_NAME = 80;

/**
 * Signs the request in and checks that the user is an accepted member of the project in the route.
 * Returns { error } or { user, projectId, isAdmin } (isAdmin = Project Admin).
 */
export async function loadProjectDocs(request, params) {
  const auth = await authorize(request);
  if (auth.error) return { error: auth.error };
  const projectId = await idFrom(params);
  if (projectId === null || !getProject(projectId)) return { error: fail("Project not found.", 404) };
  if (!isProjectMember(projectId, auth.user.id)) return { error: fail("Forbidden: You are not a member of this project.", 403) };
  return { user: auth.user, projectId, isAdmin: isProjectAdmin(projectId, auth.user.id) };
}

/** A folder name without control characters or slashes; null when empty. */
export function cleanFolderName(value) {
  // eslint-disable-next-line no-control-regex
  const name = String(value ?? "").replace(/[\u0000-\u001f\\/]/g, "").trim().slice(0, MAX_FOLDER_NAME);
  return name || null;
}
