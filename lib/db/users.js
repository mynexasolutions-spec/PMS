// SQL for accounts and sessions. (Everything else lives in repo.js; both are the only files that touch the database.)
import { getDb } from "./index.js";

const db = () => getDb();

const toUser = (row) =>
  row
    ? {
        id: row.id,
        name: row.name,
        email: row.email,
        role: row.role,
        active: row.active === 1,
        expenseAccess: row.expense_access === 1,
        emailVerified: row.email_verified !== undefined ? row.email_verified === 1 : true,
        hasVaultPin: Boolean(row.vault_pin),
        lastLoginAt: row.lastLoginAt,
        createdAt: row.createdAt,
      }
    : undefined;

const publicSelect = "SELECT id, name, email, role, active, expense_access, email_verified, vault_pin, last_login_at AS lastLoginAt, created_at AS createdAt FROM users";

export const countUsers = () => db().prepare("SELECT COUNT(*) AS n FROM users").get().n;

export const listUsers = () => db().prepare(`${publicSelect} ORDER BY active DESC, name COLLATE NOCASE`).all().map(toUser);

export const getUser = (id) => toUser(db().prepare(`${publicSelect} WHERE id = ?`).get(id));

export const getUserByEmail = (email) => {
  if (!email || typeof email !== "string") return undefined;
  return toUser(db().prepare(`${publicSelect} WHERE email = ? COLLATE NOCASE`).get(email.trim()));
};

/** Includes the password hash and verification status: only for signing in. */
export const getUserForLogin = (email) =>
  db()
    .prepare("SELECT id, name, email, role, active, email_verified AS emailVerified, password_hash AS passwordHash FROM users WHERE email = ?")
    .get(email);

export function createUser({ name, email, role = "member", passwordHash, active = 1, emailVerified = 1 }) {
  const result = db()
    .prepare("INSERT INTO users (name, email, role, password_hash, active, email_verified) VALUES (?, ?, ?, ?, ?, ?)")
    .run(name, email, role, passwordHash, active ? 1 : 0, emailVerified ? 1 : 0);
  return getUser(Number(result.lastInsertRowid));
}

export function updateUser(id, patch) {
  const columns = { name: "name", role: "role", passwordHash: "password_hash" };
  const keys = Object.keys(patch).filter((key) => key in columns && patch[key] !== undefined);
  if (keys.length) {
    db()
      .prepare(`UPDATE users SET ${keys.map((key) => `${columns[key]} = ?`).join(", ")} WHERE id = ?`)
      .run(...keys.map((key) => patch[key]), id);
  }
  if (patch.active !== undefined) db().prepare("UPDATE users SET active = ? WHERE id = ?").run(patch.active ? 1 : 0, id);
  if (patch.expenseAccess !== undefined) db().prepare("UPDATE users SET expense_access = ? WHERE id = ?").run(patch.expenseAccess ? 1 : 0, id);
  if (patch.emailVerified !== undefined) db().prepare("UPDATE users SET email_verified = ? WHERE id = ?").run(patch.emailVerified ? 1 : 0, id);
  return getUser(id);
}

export const countActiveAdmins = () => db().prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1").get().n;

export const touchLogin = (id) => db().prepare("UPDATE users SET last_login_at = CURRENT_TIMESTAMP WHERE id = ?").run(id);

export function getUserVaultPin(userId) {
  if (!userId) return null;
  const row = db().prepare("SELECT vault_pin AS vaultPin FROM users WHERE id = ?").get(userId);
  return row?.vaultPin ? String(row.vaultPin).trim() : null;
}

export function setUserVaultPin(userId, pin) {
  if (!userId) return false;
  const clean = pin ? String(pin).trim() : null;
  db().prepare("UPDATE users SET vault_pin = ? WHERE id = ?").run(clean, userId);
  return Boolean(clean);
}

// ---------- email verification ----------

export function createEmailVerification(userId, tokenHash, expiresAt) {
  db().prepare("DELETE FROM email_verifications WHERE user_id = ?").run(userId);
  db().prepare("INSERT INTO email_verifications (user_id, token_hash, expires_at) VALUES (?, ?, ?)").run(userId, tokenHash, expiresAt);
}

export function findEmailVerification(tokenHash) {
  const row = db()
    .prepare(
      `SELECT ev.user_id AS userId, ev.expires_at AS expiresAt, u.id, u.name, u.email, u.role, u.active, u.email_verified AS emailVerified
       FROM email_verifications ev
       JOIN users u ON u.id = ev.user_id
       WHERE ev.token_hash = ?`
    )
    .get(tokenHash);
  if (!row) return null;
  return {
    userId: row.userId,
    expiresAt: row.expiresAt,
    user: toUser({ id: row.id, name: row.name, email: row.email, role: row.role, active: row.active, email_verified: row.emailVerified }),
  };
}

export function verifyUserEmail(userId) {
  // Activate only accounts that were waiting on this verification, never one an admin blocked after it was verified.
  db().prepare("UPDATE users SET active = 1 WHERE id = ? AND email_verified = 0").run(userId);
  db().prepare("UPDATE users SET email_verified = 1 WHERE id = ?").run(userId);
  db().prepare("DELETE FROM email_verifications WHERE user_id = ?").run(userId);
  return getUser(userId);
}

export const deleteEmailVerifications = (userId) => db().prepare("DELETE FROM email_verifications WHERE user_id = ?").run(userId);

// ---------- password reset (one live link per user; only a SHA-256 of its token is stored) ----------

export function createPasswordReset(userId, tokenHash, expiresAt) {
  db().prepare("INSERT OR REPLACE INTO password_resets (user_id, token_hash, expires_at) VALUES (?, ?, ?)").run(userId, tokenHash, expiresAt);
}

/** The user a live (unexpired) reset link belongs to, or undefined. */
export function findPasswordReset(tokenHash) {
  const row = db().prepare("SELECT user_id AS userId FROM password_resets WHERE token_hash = ? AND expires_at > ?").get(tokenHash, new Date().toISOString());
  return row && getUser(row.userId);
}

export const deletePasswordResets = (userId) => db().prepare("DELETE FROM password_resets WHERE user_id = ?").run(userId);

// ---------- sessions (only a SHA-256 of the cookie token is stored) ----------

export function createSession(userId, tokenHash, expiresAt) {
  db().prepare("INSERT INTO sessions (user_id, token_hash, expires_at) VALUES (?, ?, ?)").run(userId, tokenHash, expiresAt);
}

export function findSession(tokenHash) {
  const row = db()
    .prepare(
      `SELECT s.expires_at AS expiresAt, u.id, u.name, u.email, u.role, u.active, u.email_verified AS emailVerified, u.vault_pin
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`,
    )
    .get(tokenHash);
  return (
    row && {
      expiresAt: row.expiresAt,
      user: toUser({
        id: row.id,
        name: row.name,
        email: row.email,
        role: row.role,
        active: row.active,
        email_verified: row.emailVerified,
        vault_pin: row.vault_pin,
      }),
    }
  );
}

export const deleteSession = (tokenHash) => db().prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);

/** Signs a user out everywhere (after a password reset or when they are disabled), optionally keeping one session. */
export function deleteUserSessions(userId, exceptTokenHash = null) {
  db().prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash IS NOT ?").run(userId, exceptTokenHash);
}

export const purgeExpiredSessions = () => db().prepare("DELETE FROM sessions WHERE expires_at < ?").run(new Date().toISOString());
