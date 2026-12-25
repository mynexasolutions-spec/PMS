import crypto from "node:crypto";
import { createPasswordReset, getUserForLogin } from "@/lib/db/users";
import { sendPasswordResetEmail } from "@/lib/email";
import { getBaseUrl } from "@/lib/baseUrl";
import { fail, readJson } from "@/lib/http";
import { RESET_MINUTES, hashResetToken } from "@/lib/passwordReset";
import { lockedFor, recordFailure } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** E-mails a single-use reset link. The answer is the same whether or not the account exists. */
export async function POST(request) {
  const body = await readJson(request);
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!email || email.length > 120 || !email.includes("@")) return fail("Please enter a valid e-mail address.");

  // Without APP_URL the link would follow the request's Host header, so an attacker could have a victim's
  // reset token e-mailed inside a link to their own domain.
  if (process.env.NODE_ENV === "production" && !process.env.APP_URL?.trim()) {
    console.error("[nexa] Password reset is disabled: set APP_URL (e.g. https://pms.example.com).");
    return fail("Password reset is not set up on this server. Please contact your administrator.", 503);
  }

  // Per e-mail, not per IP, so nobody can flood someone's inbox.
  const rateKey = `reset|${email}`;
  const wait = lockedFor(rateKey);
  if (wait) return fail(`Too many requests. Try again in ${Math.ceil(wait / 60)} minute(s).`, 429);
  recordFailure(rateKey);

  const user = getUserForLogin(email);
  // Accounts an admin blocked get no link. Unverified ones do: using the link proves they own the address.
  if (user && (user.active === 1 || !user.emailVerified)) {
    try {
      const token = crypto.randomBytes(32).toString("hex");
      createPasswordReset(user.id, hashResetToken(token), new Date(Date.now() + RESET_MINUTES * 60_000).toISOString());
      await sendPasswordResetEmail({
        toEmail: user.email,
        toName: user.name,
        resetUrl: `${getBaseUrl(request)}/reset-password?token=${token}`,
        minutes: RESET_MINUTES,
      });
    } catch (error) {
      console.error("Password reset e-mail error:", error);
      return fail("Could not send the reset e-mail. Please try again later.", 500);
    }
  }

  return Response.json({ success: true });
}
