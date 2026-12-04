// Lấy randomUUID và db; khai báo kiểu một dòng users và một dòng auth_email_codes
import { randomUUID } from "node:crypto";
import { db } from "../db/database";

export type AuthUserRecord = { id: string; user_code: string; name: string; email: string; google_sub: string | null };
type EmailCodeRecord = { code_hash: string; expires_at: string; attempts: number; used_at: string | null };

// Chuẩn bị sẵn các câu SQL bằng db.prepare:
// Tìm user theo email / theo mã; thêm user (password_hash điền giá trị giả 'oauth'); cập nhật Google
// Thêm workspace; thêm thành viên vai trò owner
// Thêm mã (đã có thì ghi đè, attempts về 0, used_at xoá); đọc mã; đánh dấu đã dùng; tăng attempts
// Lấy workspace đầu tiên người này làm chủ
const findByEmail = db.prepare("SELECT id, user_code, name, email, google_sub FROM users WHERE email = ?");
const findByCode = db.prepare("SELECT id, user_code, name, email, google_sub FROM users WHERE user_code = ?");
const createUser = db.prepare("INSERT INTO users (id, user_code, name, email, password_hash, google_sub) VALUES (@id, @userCode, @name, @email, 'oauth', @googleSub)");
const updateGoogleUser = db.prepare("UPDATE users SET name = ?, google_sub = ? WHERE id = ?");
const createWorkspace = db.prepare("INSERT INTO workspaces (id, owner_id, name) VALUES (?, ?, ?)");
const createOwnerMember = db.prepare("INSERT INTO workspace_members (id, workspace_id, user_id, role, permission) VALUES (?, ?, ?, 'owner', 'view_download')");
const upsertCode = db.prepare("INSERT INTO auth_email_codes (email, code_hash, expires_at, attempts, used_at) VALUES (?, ?, ?, 0, NULL) ON CONFLICT(email) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0, used_at = NULL, created_at = now()");
const getCode = db.prepare("SELECT * FROM auth_email_codes WHERE email = ?");
const markCodeUsed = db.prepare("UPDATE auth_email_codes SET used_at = now() WHERE email = ?");
const incrementAttempts = db.prepare("UPDATE auth_email_codes SET attempts = attempts + 1 WHERE email = ?");
const ownedWorkspace = db.prepare("SELECT id FROM workspaces WHERE owner_id = ? ORDER BY created_at LIMIT 1");

// Hàm tìm user theo email (viết thường) và theo mã (viết hoa)
export const findAuthUserByEmail = (email: string) => findByEmail.get<AuthUserRecord>(email.toLowerCase());

export const findAuthUserByCode = (code: string) => findByCode.get<AuthUserRecord>(code.toUpperCase());

// Sinh mã DVT- + 4 số, lặp lại nếu đã có người dùng
// Mở transaction: thêm user → thêm workspace "My Workspace" → thêm dòng thành viên owner (lỗi giữa chừng thì huỷ cả ba)
// Đọc lại user vừa tạo và trả về
export async function createAuthUser({ name, email, googleSub }: { name: string; email: string; googleSub: string | null }): Promise<AuthUserRecord> {
  let userCode = "";
  do { userCode = `DVT-${Math.floor(1000 + Math.random() * 9000)}`; } while (await findAuthUserByCode(userCode));
  const id = randomUUID();
  await db.transaction(async () => {
    await createUser.run({ id, userCode, name, email: email.toLowerCase(), googleSub });
    const workspaceId = randomUUID();
    await createWorkspace.run(workspaceId, id, "My Workspace");
    await createOwnerMember.run(randomUUID(), workspaceId, id);
  });
  return (await findAuthUserByEmail(email))!;
}

// Mỗi hàm chạy một câu SQL đã chuẩn bị ở trên; getOwnedWorkspaceId không tìm thấy thì ném lỗi
export async function updateGoogleIdentity(userId: string, name: string, googleSub: string): Promise<void> { await updateGoogleUser.run(name, googleSub, userId); }
export async function saveEmailCode(email: string, hash: string, expiresAt: string): Promise<void> { await upsertCode.run(email.toLowerCase(), hash, expiresAt); }
export const getEmailCode = (email: string) => getCode.get<EmailCodeRecord>(email.toLowerCase());
export async function useEmailCode(email: string): Promise<void> { await markCodeUsed.run(email.toLowerCase()); }
export async function recordEmailCodeAttempt(email: string): Promise<void> { await incrementAttempts.run(email.toLowerCase()); }
export async function getOwnedWorkspaceId(userId: string): Promise<string> { const row = await ownedWorkspace.get<{ id: string }>(userId); if (!row) throw new Error("User workspace was not found."); return row.id; }
