import { deletePasswordResets, deleteUserSessions, findPasswordReset, updateUser, verifyUserEmail } from "@/lib/db/users";
import { fail, noContent, readJson } from "@/lib/http";
import { MIN_PASSWORD_LENGTH, hashPassword } from "@/lib/password";
import { hashResetToken } from "@/lib/passwordReset";
import { clearFailures } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Sets a new password from an e-mailed link. The link stops working and every device is signed out. */
export async function POST(request) {
  const body = await readJson(request);
  const token = typeof body?.token === "string" ? body.token : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (password.length < MIN_PASSWORD_LENGTH) return fail(`Use at least ${MIN_PASSWORD_LENGTH} characters for the new password.`);

  const tokenHash = hashResetToken(token);
  const expired = () => fail("This reset link has expired or was already used. Please request a new one.", 400, { expired: true });
  if (!findPasswordReset(tokenHash)) return expired();

  const passwordHash = await hashPassword(password);
  // Looked up again after the slow hash: from here on nothing awaits, so a link can't be used twice at once.
  const user = findPasswordReset(tokenHash);
  if (!user) return expired();
  deletePasswordResets(user.id);
  if (!user.active && user.emailVerified) return fail("Your account access has been blocked by the administrator.", 403);

  updateUser(user.id, { passwordHash });
  if (!user.emailVerified) verifyUserEmail(user.id); // the link reached their inbox
  deleteUserSessions(user.id);

  // Earlier wrong guesses must not keep them locked out of the sign-in form.
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
  clearFailures(`${ip}|${user.email.toLowerCase()}`);
  return noContent();
}
