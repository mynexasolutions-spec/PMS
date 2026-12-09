// Shared by the Expense Management API routes (server only).
import { authorize } from "./auth.js";
import { committedPayments, folderRole, getFolderMembers, getFolderView, getVisibleFolder } from "./db/expenses.js";
import { createNotification } from "./db/repo.js";
import { fail, idFrom } from "./http.js";
import { DATE_RE, HEX_COLOR_RE } from "./constants.js";
import { MAX_FILE_BYTES, cleanName, mimeFor, saveFile } from "./uploads.js";

/**
 * Signs the request in and finds the user's role in the folder named by the route.
 * Returns { error } or { user, folderId, folder, role, isAdmin }. A hidden folder or a non-member gets 404.
 */
export async function loadFolder(request, params, { admin = false } = {}) {
  const auth = await authorize(request);
  if (auth.error) return { error: auth.error };
  const folderId = await idFrom(params);
  const folder = folderId === null ? null : getVisibleFolder(folderId);
  const role = folder ? folderRole(folderId, auth.user.id) : null;
  if (!folder || !role) return { error: fail("Expense folder not found.", 404) };
  if (admin && role !== "admin") return { error: fail("Only a folder admin can do that.", 403) };
  return { user: auth.user, folderId, folder, role, isAdmin: role === "admin" };
}

/** The folder as this user may see it: what every change answers with, so the page can just replace its state. */
export const folderJson = (folderId, userId, status = 200) => Response.json(getFolderView(folderId, userId), { status });

export const cleanText = (value, max) => {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const text = String(value).trim();
  return text ? text.slice(0, max) : null;
};

/** A rupee amount: a finite number from 0 up to 1e12, rounded to paise. Returns undefined when absent, NaN when invalid. */
export function parseAmount(value) {
  if (value === undefined || value === null || value === "") return undefined;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 1e12) return NaN;
  return Math.round(number * 100) / 100;
}

export const isDate = (value) => typeof value === "string" && DATE_RE.test(value);
export const cleanColor = (value, fallback) => (HEX_COLOR_RE.test(value ?? "") ? value : fallback);

/** Tells every accepted admin of the folder (except `exceptUserId`). Failures are only logged. */
export function notifyFolderAdmins(folderId, exceptUserId, notification) {
  for (const member of getFolderMembers(folderId)) {
    if (member.role !== "admin" || member.status !== "accepted" || member.userId === exceptUserId) continue;
    try {
      createNotification({ userId: member.userId, ...notification });
    } catch (err) {
      console.error("Failed to notify folder admin:", err);
    }
  }
}

export const rupees = (amount) => `₹${Number(amount).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

// Paise-level slack for floating point sums.
const EPSILON = 0.005;

/**
 * Payments may not add up to more than the project's total amount (verified + pending count; rejected don't).
 * Returns the error text, or null when `amount` fits. A project without a total amount has no cap.
 */
export function overpaymentError(project, amount, exceptPaymentId = null) {
  if (!(project.dealValue > 0)) return null;
  const already = committedPayments(project.id, exceptPaymentId);
  if (already + amount <= project.dealValue + EPSILON) return null;
  const left = Math.max(0, project.dealValue - already);
  return left > EPSILON
    ? `Payment is more than the project's total amount (${rupees(project.dealValue)}). Only ${rupees(left)} is left to collect.`
    : `The project's total amount (${rupees(project.dealValue)}) has already been received in full.`;
}

/** A new total amount may not fall below the payments already logged. Returns the error text or null. */
export function totalBelowPaymentsError(projectId, dealValue) {
  if (!(dealValue > 0)) return null;
  const already = committedPayments(projectId);
  return already > dealValue + EPSILON ? `Total amount can't be less than the ${rupees(already)} already received for this project.` : null;
}

/** Validates and stores an uploaded receipt / proof. Returns { file } ({ name, mime, stored }), {} when none, or { error }. */
export async function saveUpload(entry) {
  if (!entry || typeof entry === "string" || entry.size === 0) return {};
  const name = cleanName(entry.name);
  const mime = mimeFor(name);
  if (!mime) return { error: `"${name}" is not an allowed file type.` };
  if (entry.size > MAX_FILE_BYTES) return { error: `The file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.` };
  return { file: { name, mime, stored: saveFile(Buffer.from(await entry.arrayBuffer()), name) } };
}
