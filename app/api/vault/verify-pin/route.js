import { authorize } from "@/lib/auth";
import { getUserVaultPin, setUserVaultPin } from "@/lib/db/users";
import crypto from "node:crypto";
import { fail, readJson } from "@/lib/http";
import { grantVaultUnlock, revokeVaultUnlock, vaultUnlocked } from "@/lib/vaultUnlock";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };
const MAX_ATTEMPTS = 5;
const COOLDOWN_MS = 10 * 60 * 1000; // 10 minutes

// In-memory tracker for rate limiting PIN verification attempts per user.
// Survives page reloads and prevents brute forcing.
const userAttempts = globalThis.__nexaPinAttempts ?? (globalThis.__nexaPinAttempts = new Map());

const samePin = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

export async function GET(request) {
  const auth = await authorize(request);
  if (auth.error) return auth.error;

  const userPin = getUserVaultPin(auth.user.id);
  const hasPin = Boolean(userPin);

  if (!hasPin) {
    userAttempts.delete(auth.user.id);
    return Response.json(
      {
        hasPin: false,
        locked: false,
        attemptsLeft: MAX_ATTEMPTS,
      },
      { headers: noStore }
    );
  }

  const record = userAttempts.get(auth.user.id);
  const now = Date.now();

  if (record?.lockedUntil) {
    if (now < record.lockedUntil) {
      const remainingMs = record.lockedUntil - now;
      return Response.json(
        { hasPin: true, locked: true, cooldownRemainingMs: remainingMs, attemptsLeft: 0 },
        { headers: noStore }
      );
    } else {
      // Cooldown expired
      userAttempts.delete(auth.user.id);
    }
  }

  const attemptsUsed = userAttempts.get(auth.user.id)?.attempts || 0;
  return Response.json(
    {
      hasPin: true,
      locked: false,
      attemptsLeft: Math.max(0, MAX_ATTEMPTS - attemptsUsed),
    },
    { headers: noStore }
  );
}

export async function POST(request) {
  const auth = await authorize(request);
  if (auth.error) return auth.error;

  const userPin = getUserVaultPin(auth.user.id);
  if (!userPin) {
    userAttempts.delete(auth.user.id);
    return Response.json(
      { ok: true, hasPin: false, message: "No PIN configured." },
      { headers: noStore }
    );
  }

  const now = Date.now();
  let record = userAttempts.get(auth.user.id) || { attempts: 0, lockedUntil: null };

  if (record.lockedUntil) {
    if (now < record.lockedUntil) {
      const remainingMs = record.lockedUntil - now;
      return Response.json(
        {
          ok: false,
          error: "Vault is locked due to too many failed attempts.",
          locked: true,
          cooldownRemainingMs: remainingMs,
          attemptsLeft: 0,
        },
        { status: 429, headers: noStore }
      );
    } else {
      // Cooldown has elapsed
      record = { attempts: 0, lockedUntil: null };
      userAttempts.delete(auth.user.id);
    }
  }

  const body = await readJson(request);
  const enteredPin = String(body?.pin || "").trim();

  if (samePin(enteredPin, userPin)) {
    // Reset failed counter on successful unlock, and let the API decrypt this person's secrets for a while.
    userAttempts.delete(auth.user.id);
    await grantVaultUnlock(auth.user.id);
    return Response.json(
      { ok: true, hasPin: true, message: "PIN verified successfully." },
      { headers: noStore }
    );
  }

  // Failed attempt
  record.attempts = (record.attempts || 0) + 1;

  if (record.attempts >= MAX_ATTEMPTS) {
    record.lockedUntil = now + COOLDOWN_MS;
    userAttempts.set(auth.user.id, record);
    return Response.json(
      {
        ok: false,
        error: "Maximum failed attempts reached. Vault is locked for 10 minutes.",
        locked: true,
        cooldownRemainingMs: COOLDOWN_MS,
        attemptsLeft: 0,
      },
      { status: 429, headers: noStore }
    );
  }

  userAttempts.set(auth.user.id, record);
  const left = MAX_ATTEMPTS - record.attempts;
  return Response.json(
    {
      ok: false,
      error: `Incorrect PIN. ${left} ${left === 1 ? "attempt" : "attempts"} remaining.`,
      locked: false,
      attemptsLeft: left,
    },
    { status: 400, headers: noStore }
  );
}

/** Set or update the logged-in user's personal 4-digit PIN for My Credentials. */
export async function PUT(request) {
  const auth = await authorize(request);
  if (auth.error) return auth.error;

  const record = userAttempts.get(auth.user.id);
  if (record?.lockedUntil && Date.now() < record.lockedUntil) {
    return fail("Vault is currently in security lockout. Please wait before changing PIN.", 429);
  }

  // Changing an existing PIN needs the vault to be unlocked with the current one.
  if (!(await vaultUnlocked(auth.user.id))) return fail("Unlock My Credentials with your current PIN first.", 423);

  const body = await readJson(request);
  const newPin = String(body?.pin || "").trim();
  if (!/^\d{4}$/.test(newPin)) {
    return fail("PIN must be an exact 4-digit number (e.g. 1234).");
  }

  setUserVaultPin(auth.user.id, newPin);
  userAttempts.delete(auth.user.id);
  await grantVaultUnlock(auth.user.id);

  return Response.json(
    { ok: true, hasPin: true, message: "Personal 4-digit PIN saved successfully." },
    { headers: noStore }
  );
}

/** Remove the logged-in user's personal PIN so My Credentials is unprotected by default. */
export async function DELETE(request) {
  const auth = await authorize(request);
  if (auth.error) return auth.error;

  const record = userAttempts.get(auth.user.id);
  if (record?.lockedUntil && Date.now() < record.lockedUntil) {
    return fail("Vault is currently in security lockout. Please wait before removing PIN.", 429);
  }

  if (!(await vaultUnlocked(auth.user.id))) return fail("Unlock My Credentials with your current PIN first.", 423);

  setUserVaultPin(auth.user.id, null);
  userAttempts.delete(auth.user.id);
  await revokeVaultUnlock();

  return Response.json(
    { ok: true, hasPin: false, message: "PIN removed. My Credentials is now unprotected." },
    { headers: noStore }
  );
}
