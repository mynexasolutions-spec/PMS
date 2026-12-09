import { authorize } from "@/lib/auth";
import { createNotification, deleteProject, getProject, isProjectAdmin, updateProject } from "@/lib/db/repo";
import { isStage } from "@/lib/constants";
import { fail, idFrom, noContent, readJson } from "@/lib/http";
import { projectDocFiles } from "@/lib/db/projectDocs";
import { removeFile } from "@/lib/uploads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Free-text project details and how long each may be. Empty text clears the field.
const DETAIL_FIELDS = {
  clientName: 80,
  repoUrl: 200,
  stagingUrl: 200,
  liveUrl: 200,
  hosting: 200,
  techStack: 200,
  notes: 2000,
};
const URL_FIELDS = new Set(["repoUrl", "stagingUrl", "liveUrl"]);

const isWebUrl = (value) => {
  try {
    return ["http:", "https:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
};

/** Project Admins update a project's stage, name, description, colour and details. */
export async function PATCH(request, { params }) {
  const auth = await authorize(request);
  if (auth.error) return auth.error;

  const id = await idFrom(params);
  const previousProject = id !== null ? getProject(id) : null;
  if (!previousProject) return fail("Project not found.", 404);

  if (!isProjectAdmin(id, auth.user.id)) {
    return fail("Only a Project Admin can modify project details.", 403);
  }

  const body = await readJson(request);
  if (!body) return fail("Invalid request.");

  const patch = {};
  if (body.stage !== undefined) {
    if (!isStage(body.stage)) return fail("Invalid project stage.");
    patch.stage = body.stage;
  }
  if (body.name !== undefined) {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name) return fail("A project name is required.");
    if (name.length > 50) return fail("Keep the project name under 50 characters.");
    patch.name = name;
  }
  if (body.description !== undefined) {
    const description = typeof body.description === "string" ? body.description.trim() : "";
    if (description.length > 80) return fail("Keep the description under 80 characters.");
    patch.description = description || null;
  }
  if (body.color !== undefined) {
    if (!/^#[0-9a-f]{6}$/i.test(body.color ?? "")) return fail("Invalid colour.");
    patch.color = body.color;
  }
  if (body.assigneeId !== undefined) {
    patch.assigneeId = body.assigneeId ? Number(body.assigneeId) : null;
  }
  if (body.isBlacklisted !== undefined) {
    patch.isBlacklisted = body.isBlacklisted ? 1 : 0;
  }
  for (const [field, max] of Object.entries(DETAIL_FIELDS)) {
    if (body[field] === undefined) continue;
    const value = typeof body[field] === "string" ? body[field].trim() : null;
    if (value === null || value.length > max) return fail(`Keep "${field}" under ${max} characters.`);
    if (value && URL_FIELDS.has(field) && !isWebUrl(value)) return fail("Links must start with http:// or https://.");
    patch[field] = value || null;
  }

  try {
    const project = updateProject(id, patch);
    if (!project) return fail("No valid fields supplied.");
    if (patch.assigneeId && patch.assigneeId !== previousProject?.assigneeId) {
      try {
        createNotification({
          userId: patch.assigneeId,
          title: "Project Assigned",
          message: `${auth.user.name} assigned you to project "${project.name}"`,
          link: `/projects/${project.id}`,
        });
      } catch (err) {
        console.error("Failed to create notification:", err);
      }
    }
    return Response.json({ project });
  } catch (error) {
    if (error instanceof Error && error.message.includes("UNIQUE")) return fail("A project with that name already exists.", 409);
    console.error(error);
    return fail("Unable to update project.", 500);
  }
}

export async function DELETE(request, { params }) {
  const auth = await authorize(request);
  if (auth.error) return auth.error;

  const id = await idFrom(params);
  const project = id !== null ? getProject(id) : null;
  if (!project) return fail("Project not found.", 404);

  if (!isProjectAdmin(id, auth.user.id)) {
    return fail("Only a Project Admin can delete this project.", 403);
  }

  // The document rows go with the project (ON DELETE CASCADE); their files are removed here.
  const docFiles = projectDocFiles(id);
  if (!deleteProject(id)) return fail("Project could not be deleted.", 500);
  for (const stored of docFiles) removeFile(stored);
  return noContent();
}
