// Lấy crypto, jsonwebtoken, client Google, client Resend, env và các hàm repository
// Kiểu AuthUser (camelCase); lớp lỗi AuthError có statusCode
// Tạo client google (id, secret, địa chỉ gọi lại) và resend (gửi email)
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { OAuth2Client } from "google-auth-library";
import { Resend } from "resend";
import { env } from "../config/env";
import { createAuthUser, findAuthUserByEmail, getEmailCode, getOwnedWorkspaceId, recordEmailCodeAttempt, saveEmailCode, updateGoogleIdentity, useEmailCode } from "../respository/auth.repository";

export type AuthUser = { id: string; userCode: string; name: string; email: string; workspaceId: string };
export class AuthError extends Error { constructor(public readonly statusCode: number, message: string) { super(message); } }
const google = new OAuth2Client(env.googleClientId, env.googleClientSecret, env.googleCallbackUrl);
const resend = new Resend(env.resendApiKey);

// toAuthUser: đổi dòng users (snake_case) sang AuthUser, lấy thêm workspaceId
// createSession: ký JWT chứa id, userCode, name, email, workspaceId bằng env.jwtSecret, hạn 7 ngày
const toAuthUser = async (user: { id: string; user_code: string; name: string; email: string }): Promise<AuthUser> => ({ id: user.id, userCode: user.user_code, name: user.name, email: user.email, workspaceId: await getOwnedWorkspaceId(user.id) });
export const createSession = (user: AuthUser) => jwt.sign({ sub: user.id, userCode: user.userCode, name: user.name, email: user.email, workspaceId: user.workspaceId }, env.jwtSecret, { expiresIn: "7d" });
// readSession(token): jwt.verify kiểm tra chữ ký và hạn
// Thiếu trường nào → lỗi; đủ → trả AuthUser
// Mọi lỗi → AuthError 401
export const readSession = (token: string): AuthUser => {
  try { const payload = jwt.verify(token, env.jwtSecret) as jwt.JwtPayload; if (!payload.sub || !payload.userCode || !payload.name || !payload.email || !payload.workspaceId) throw new Error(); return { id: String(payload.sub), userCode: String(payload.userCode), name: String(payload.name), email: String(payload.email), workspaceId: String(payload.workspaceId) }; }
  catch { throw new AuthError(401, "Your session is invalid or expired."); }
};
// googleAuthorizationUrl: tạo đường dẫn đăng nhập Google, xin openid, email, profile
export function googleAuthorizationUrl(): string {
  return google.generateAuthUrl({ access_type: "offline", scope: ["openid", "email", "profile"], prompt: "select_account", state: "web" });
}
// Đổi code lấy tokens; không có id_token → 401
// verifyIdToken: kiểm tra Google ký và dành cho đúng app (audience)
// Thiếu email, email chưa xác minh hoặc thiếu sub → 401
// Tìm user theo email: có → cập nhật tên, google_sub; chưa có → tạo mới
export async function signInWithGoogle(code: string): Promise<AuthUser> {
  const { tokens } = await google.getToken(code);
  if (!tokens.id_token) throw new AuthError(401, "Google did not return an identity token.");
  const ticket = await google.verifyIdToken({ idToken: tokens.id_token, audience: env.googleClientId });
  const payload = ticket.getPayload();
  if (!payload?.email || !payload.email_verified || !payload.sub) throw new AuthError(401, "Google email could not be verified.");
  const name = payload.name || payload.email.split("@")[0];
  const existing = await findAuthUserByEmail(payload.email);
  if (existing) { await updateGoogleIdentity(existing.id, name, payload.sub); return { ...(await toAuthUser(existing)), name }; }
  return toAuthUser(await createAuthUser({ name, email: payload.email, googleSub: payload.sub }));
}
// Email không phải chuỗi hoặc sai định dạng → 400
// Chuẩn hoá email (trim, viết thường); sinh code 6 số bằng crypto.randomInt
// Lưu bản băm sha256 của code, hạn = bây giờ + 10 phút
// Gửi email chứa code qua Resend; lỗi → 502
export async function sendEmailOtp(emailInput: unknown): Promise<void> {
  if (typeof emailInput !== "string" || !/^\S+@\S+\.\S+$/.test(emailInput.trim())) throw new AuthError(400, "Enter a valid email address.");
  const email = emailInput.trim().toLowerCase(); const code = String(crypto.randomInt(100000, 1000000));
  await saveEmailCode(email, crypto.createHash("sha256").update(code).digest("hex"), new Date(Date.now() + 10 * 60_000).toISOString());
  const { error } = await resend.emails.send({ from: env.emailFrom, to: [email], subject: "Your Stargate verification code", html: `<p>Your Stargate code is <strong style="font-size:24px;letter-spacing:4px">${code}</strong>.</p><p>It expires in 10 minutes.</p>` });
  if (error) throw new AuthError(502, "Unable to send verification email.");
}
// Thiếu email hoặc code → 400; chuẩn hoá email, đọc dòng mã
// Không có / đã dùng / hết hạn / sai từ 5 lần → 400
// Băm code người dùng nhập, so với code_hash bằng timingSafeEqual; khác → tăng attempts, 400
// Đúng → đánh dấu đã dùng; tìm user theo email, chưa có thì tạo mới; trả AuthUser
export async function verifyEmailOtp(emailInput: unknown, codeInput: unknown): Promise<AuthUser> {
  if (typeof emailInput !== "string" || typeof codeInput !== "string") throw new AuthError(400, "Email and verification code are required.");
  const email = emailInput.trim().toLowerCase(); const record = await getEmailCode(email);
  if (!record || record.used_at || Date.parse(record.expires_at) < Date.now() || record.attempts >= 5) throw new AuthError(400, "This code is invalid or expired.");
  const hash = crypto.createHash("sha256").update(codeInput).digest("hex");
  if (!crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(record.code_hash))) { await recordEmailCodeAttempt(email); throw new AuthError(400, "Incorrect verification code."); }
  await useEmailCode(email); const existing = await findAuthUserByEmail(email); return toAuthUser(existing ?? await createAuthUser({ name: email.split("@")[0], email, googleSub: null }));
}
