// Shared by the "forgot password" API routes and the /reset-password page (server only).
import crypto from "node:crypto";

export const RESET_MINUTES = 60;

export const hashResetToken = (token) => crypto.createHash("sha256").update(token).digest("hex");
