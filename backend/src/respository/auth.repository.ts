import { randomUUID } from "node:crypto";
import { db } from "../db/database";

export type AuthUserRecord = { id: string; user_code: string; name: string; email: string; google_sub: string | null };

const findByEmail = db.prepare("SELECT id, user_code, name, email, google_sub FROM users WHERE email = ?");
const findByCode = db.prepare("SELECT id, user_code, name, email, google_sub FROM users WHERE user_code = ?");
const createUser = db.prepare("INSERT INTO users (id, user_code, name, email, password_hash, google_sub) VALUES (@id, @userCode, @name, @email, 'oauth', @googleSub)");
const updateGoogleUser = db.prepare("UPDATE users SET name = ?, google_sub = ? WHERE id = ?");
const createWorkspace = db.prepare("INSERT INTO workspaces (id, owner_id, name) VALUES (?, ?, ?)");
const createOwnerMember = db.prepare("INSERT INTO workspace_members (id, workspace_id, user_id, role, permission) VALUES (?, ?, ?, 'owner', 'view_download')");
const upsertCode = db.prepare("INSERT INTO auth_email_codes (email, code_hash, expires_at, attempts, used_at) VALUES (?, ?, ?, 0, NULL) ON CONFLICT(email) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0, used_at = NULL, created_at = CURRENT_TIMESTAMP");
const getCode = db.prepare("SELECT * FROM auth_email_codes WHERE email = ?");
const markCodeUsed = db.prepare("UPDATE auth_email_codes SET used_at = CURRENT_TIMESTAMP WHERE email = ?");
const incrementAttempts = db.prepare("UPDATE auth_email_codes SET attempts = attempts + 1 WHERE email = ?");
const ownedWorkspace = db.prepare("SELECT id FROM workspaces WHERE owner_id = ? ORDER BY created_at LIMIT 1");
const pruneEmailCodeSends = db.prepare("DELETE FROM auth_email_code_sends WHERE requested_at_ms < ?");
const countRecentEmailCodeSends = db.prepare("SELECT COUNT(*) AS count FROM auth_email_code_sends WHERE email = ? AND requested_at_ms > ?");
const lastEmailCodeSend = db.prepare("SELECT requested_at_ms FROM auth_email_code_sends WHERE email = ? ORDER BY requested_at_ms DESC LIMIT 1");
const insertEmailCodeSend = db.prepare("INSERT INTO auth_email_code_sends (email, requested_at_ms) VALUES (?, ?)");
const reserveEmailCodeSend = db.transaction((email: string, now: number) => {
  pruneEmailCodeSends.run(now - 24 * 60 * 60 * 1000);
  const recentCount = (countRecentEmailCodeSends.get(email, now - 60 * 60 * 1000) as { count: number }).count;
  const last = lastEmailCodeSend.get(email) as { requested_at_ms: number } | undefined;
  if (recentCount >= 5 || (last && now - last.requested_at_ms < 60_000)) return false;
  insertEmailCodeSend.run(email, now);
  return true;
});

export function findAuthUserByEmail(email: string): AuthUserRecord | undefined { return findByEmail.get(email.toLowerCase()) as AuthUserRecord | undefined; }

export function findAuthUserByCode(code: string): AuthUserRecord | undefined { return findByCode.get(code.toUpperCase()) as AuthUserRecord | undefined; }

export function createAuthUser({ name, email, googleSub }: { name: string; email: string; googleSub: string | null }): AuthUserRecord {
  let userCode = "";
  do { userCode = `DVT-${Math.floor(1000 + Math.random() * 9000)}`; } while (findAuthUserByCode(userCode));
  const id = randomUUID();
  const create = db.transaction(() => {
    createUser.run({ id, userCode, name, email: email.toLowerCase(), googleSub });
    const workspaceId = randomUUID();
    createWorkspace.run(workspaceId, id, "My Workspace");
    createOwnerMember.run(randomUUID(), workspaceId, id);
  });
  create();
  return findAuthUserByEmail(email)!;
}

export function updateGoogleIdentity(userId: string, name: string, googleSub: string): void { updateGoogleUser.run(name, googleSub, userId); }
export function saveEmailCode(email: string, hash: string, expiresAt: string): void { upsertCode.run(email.toLowerCase(), hash, expiresAt); }
export function getEmailCode(email: string): { code_hash: string; expires_at: string; attempts: number; used_at: string | null } | undefined { return getCode.get(email.toLowerCase()) as { code_hash: string; expires_at: string; attempts: number; used_at: string | null } | undefined; }
export function useEmailCode(email: string): void { markCodeUsed.run(email.toLowerCase()); }
export function recordEmailCodeAttempt(email: string): void { incrementAttempts.run(email.toLowerCase()); }
export function reserveEmailCodeSendAttempt(email: string, now = Date.now()): boolean { return reserveEmailCodeSend(email.toLowerCase(), now); }
export function getOwnedWorkspaceId(userId: string): string { const row = ownedWorkspace.get(userId) as { id: string } | undefined; if (!row) throw new Error("User workspace was not found."); return row.id; }
