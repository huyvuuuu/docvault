import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { OAuth2Client } from "google-auth-library";
import { Resend } from "resend";
import { env } from "../config/env";
import { createAuthUser, findAuthUserByEmail, getEmailCode, getOwnedWorkspaceId, recordEmailCodeAttempt, reserveEmailCodeSendAttempt, saveEmailCode, updateGoogleIdentity, useEmailCode } from "../respository/auth.repository";

export type AuthUser = { id: string; userCode: string; name: string; email: string; workspaceId: string };
export class AuthError extends Error { constructor(public readonly statusCode: number, message: string) { super(message); } }
const google = new OAuth2Client(env.googleClientId, env.googleClientSecret, env.googleCallbackUrl);
const resend = new Resend(env.resendApiKey);
const desktopAuthRequests = new Map<string, { token: string | null; expiresAt: number }>();

const toAuthUser = (user: { id: string; user_code: string; name: string; email: string }): AuthUser => ({ id: user.id, userCode: user.user_code, name: user.name, email: user.email, workspaceId: getOwnedWorkspaceId(user.id) });
export const createSession = (user: AuthUser) => jwt.sign({ sub: user.id, userCode: user.userCode, name: user.name, email: user.email, workspaceId: user.workspaceId }, env.jwtSecret, { expiresIn: "7d" });
export const readSession = (token: string): AuthUser => {
  try { const payload = jwt.verify(token, env.jwtSecret) as jwt.JwtPayload; if (!payload.sub || !payload.userCode || !payload.name || !payload.email || !payload.workspaceId) throw new Error(); return { id: String(payload.sub), userCode: String(payload.userCode), name: String(payload.name), email: String(payload.email), workspaceId: String(payload.workspaceId) }; }
  catch { throw new AuthError(401, "Your session is invalid or expired."); }
};
export function googleAuthorizationUrl(client = "web", desktopCallback?: string, webState?: string): string {
  const state = client === "desktop" && desktopCallback
    ? `desktop:${Buffer.from(desktopCallback, "utf8").toString("base64url")}`
    : webState ?? client;
  return google.generateAuthUrl({ access_type: "offline", scope: ["openid", "email", "profile"], prompt: "select_account", state });
}
export function createDesktopAuthRequest(): { requestId: string; authUrl: string } {
  const requestId = crypto.randomUUID();
  desktopAuthRequests.set(requestId, { token: null, expiresAt: Date.now() + 5 * 60_000 });
  return { requestId, authUrl: googleAuthorizationUrl(`desktop-poll:${requestId}`) };
}
export function completeDesktopAuthRequest(requestId: string, token: string): void {
  const record = desktopAuthRequests.get(requestId);
  if (!record || record.expiresAt < Date.now()) throw new AuthError(400, "This desktop sign-in request expired.");
  desktopAuthRequests.set(requestId, { token, expiresAt: Date.now() + 60_000 });
}
export function takeDesktopAuthToken(requestId: string): string | null {
  const record = desktopAuthRequests.get(requestId);
  if (!record || record.expiresAt < Date.now()) {
    desktopAuthRequests.delete(requestId);
    return null;
  }
  if (!record.token) return null;
  desktopAuthRequests.delete(requestId);
  return record.token;
}
export async function signInWithGoogle(code: string): Promise<AuthUser> {
  const { tokens } = await google.getToken(code);
  if (!tokens.id_token) throw new AuthError(401, "Google did not return an identity token.");
  const ticket = await google.verifyIdToken({ idToken: tokens.id_token, audience: env.googleClientId });
  const payload = ticket.getPayload();
  if (!payload?.email || !payload.email_verified || !payload.sub) throw new AuthError(401, "Google email could not be verified.");
  const name = payload.name || payload.email.split("@")[0];
  const existing = findAuthUserByEmail(payload.email);
  if (existing) { updateGoogleIdentity(existing.id, name, payload.sub); return { ...toAuthUser(existing), name }; }
  return toAuthUser(createAuthUser({ name, email: payload.email, googleSub: payload.sub }));
}
export async function sendEmailOtp(emailInput: unknown): Promise<void> {
  if (typeof emailInput !== "string" || !/^\S+@\S+\.\S+$/.test(emailInput.trim())) throw new AuthError(400, "Enter a valid email address.");
  const email = emailInput.trim().toLowerCase();
  if (!reserveEmailCodeSendAttempt(email)) throw new AuthError(429, "Please wait before requesting another verification code.");
  const code = String(crypto.randomInt(100000, 1000000));
  saveEmailCode(email, crypto.createHash("sha256").update(code).digest("hex"), new Date(Date.now() + 10 * 60_000).toISOString());
  const { error } = await resend.emails.send({ from: env.emailFrom, to: [email], subject: "Your DocVault verification code", html: `<p>Your DocVault code is <strong style="font-size:24px;letter-spacing:4px">${code}</strong>.</p><p>It expires in 10 minutes.</p>` });
  if (error) throw new AuthError(502, "Unable to send verification email.");
}
export function verifyEmailOtp(emailInput: unknown, codeInput: unknown): AuthUser {
  if (typeof emailInput !== "string" || typeof codeInput !== "string") throw new AuthError(400, "Email and verification code are required.");
  const email = emailInput.trim().toLowerCase(); const record = getEmailCode(email);
  if (!record || record.used_at || Date.parse(record.expires_at) < Date.now() || record.attempts >= 5) throw new AuthError(400, "This code is invalid or expired.");
  const hash = crypto.createHash("sha256").update(codeInput).digest("hex");
  if (!crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(record.code_hash))) { recordEmailCodeAttempt(email); throw new AuthError(400, "Incorrect verification code."); }
  useEmailCode(email); const existing = findAuthUserByEmail(email); return toAuthUser(existing ?? createAuthUser({ name: email.split("@")[0], email, googleSub: null }));
}
