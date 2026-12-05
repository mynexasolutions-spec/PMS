// Server-side proof that the person typed their My Credentials PIN. Without it the PIN would only hide the
// screen: the API would still decrypt personal secrets for any signed-in session.
// The cookie holds "userId.expiry.hmac", signed with a key derived from the vault key, and slides forward
// each time it is used, so an active session stays unlocked and an idle one locks itself.
import crypto from "node:crypto";
import { cookies } from "next/headers";
import { getUserVaultPin } from "./db/users.js";
import { encryptSecret } from "./vault.js";

const COOKIE = "nexa_vault_unlock";
const UNLOCK_MS = 30 * 60 * 1000;

// A per-process signing key derived from the vault key (encryptSecret loads it), so no new secret is needed.
function signingKey() {
  if (!globalThis.__nexaVaultUnlockKey) {
    encryptSecret("warm-up"); // makes sure the vault key is loaded
    globalThis.__nexaVaultUnlockKey = crypto
      .createHash("sha256")
      .update(`vault-unlock:${globalThis.__nexaVaultKey.toString("base64")}`)
      .digest();
  }
  return globalThis.__nexaVaultUnlockKey;
}

const sign = (payload) => crypto.createHmac("sha256", signingKey()).update(payload).digest("base64url");

const secureCookie = () => (process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === "true" : process.env.NODE_ENV === "production");

export async function grantVaultUnlock(userId) {
  const expires = Date.now() + UNLOCK_MS;
  const payload = `${userId}.${expires}`;
  (await cookies()).set(COOKIE, `${payload}.${sign(payload)}`, {
    httpOnly: true,
    sameSite: "strict",
    secure: secureCookie(),
    path: "/api",
    expires: new Date(expires),
  });
}

export async function revokeVaultUnlock() {
  (await cookies()).delete({ name: COOKIE, path: "/api" });
}

/** True when the user has no PIN, or unlocked with it recently (and then the unlock is extended). */
export async function vaultUnlocked(userId) {
  if (!getUserVaultPin(userId)) return true;
  const token = (await cookies()).get(COOKIE)?.value || "";
  const [id, expires, sig] = token.split(".");
  if (!id || !expires || !sig) return false;
  const expected = sign(`${id}.${expires}`);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  if (Number(id) !== userId || Number(expires) < Date.now()) return false;
  await grantVaultUnlock(userId);
  return true;
}
