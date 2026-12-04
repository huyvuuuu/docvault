// Lấy kiểu Request/Response, env và các hàm của auth.service
// Hàm fail(error, response): AuthError → trả đúng mã của nó; lỗi khác → 500
import type { Request, Response } from "express";
import { env } from "../config/env";
import { AuthError, createSession, googleAuthorizationUrl, readSession, sendEmailOtp, signInWithGoogle, verifyEmailOtp } from "../service/auth.service";

const fail = (error: unknown, response: Response) => {
  if (error instanceof AuthError) response.status(error.statusCode).json({ message: error.message });
  else response.status(500).json({ message: "Authentication failed." });
};
// googleStart: chuyển trình duyệt sang trang chọn tài khoản của Google
// googleCallback: lấy ?code=, không có → 400
// Đổi code lấy user, ký JWT, chuyển trình duyệt về /auth/callback?token=…
export function googleStart(request: Request, response: Response): void {
  response.redirect(googleAuthorizationUrl());
}
export async function googleCallback(request: Request, response: Response): Promise<void> {
  try {
    const code = typeof request.query.code === "string" ? request.query.code : "";
    if (!code) throw new AuthError(400, "Google authorization code is missing.");
    const user = await signInWithGoogle(code);
    const token = createSession(user);
    response.redirect(`${env.appUrl}/auth/callback?token=${encodeURIComponent(token)}`);
  } catch (error) { fail(error, response); }
}
// webCallback: lấy ?token=, không có → 400
// Trả một trang HTML nhỏ; script trong đó lưu token vào localStorage rồi chuyển sang /workspace
export function webCallback(request: Request, response: Response): void {
  const token = typeof request.query.token === "string" ? request.query.token : "";
  if (!token) {
    response.status(400).send("Missing authentication token.");
    return;
  }
  response.type("html").send(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Signing in to Stargate</title>
    <script>
      localStorage.setItem("docvault.session", ${JSON.stringify(token)});
      window.location.replace("/workspace");
    </script>
  </head>
  <body style="font-family: system-ui, sans-serif; display: grid; min-height: 100vh; place-items: center; margin: 0; background: #f9fafb; color: #111827;">
    <main style="width: min(360px, calc(100vw - 32px)); border: 1px solid #e5e7eb; border-radius: 18px; background: white; padding: 28px; text-align: center;">
      <div style="width: 44px; height: 44px; display: grid; place-items: center; border-radius: 999px; background: #111827; color: white; font-weight: 700; margin: 0 auto 14px;">G</div>
      <h1 style="font-size: 16px; margin: 0 0 8px;">Signing you in...</h1>
      <p style="font-size: 12px; color: #6b7280; margin: 0;">Please wait a moment.</p>
    </main>
  </body>
</html>`);
}
// emailStart: gọi sendEmailOtp(request.body.email) → xong trả 204 (thành công, không nội dung); lỗi → fail
export async function emailStart(request: Request, response: Response): Promise<void> { try { await sendEmailOtp(request.body.email); response.status(204).end(); } catch (error) { fail(error, response); } }
// emailVerify: user = verifyEmailOtp(email, code) → trả JSON { token: createSession(user), user }; lỗi → fail
export async function emailVerify(request: Request, response: Response): Promise<void> { try { const user = await verifyEmailOtp(request.body.email, request.body.code); response.json({ token: createSession(user), user }); } catch (error) { fail(error, response); } }
// me: đọc header Authorization, không có "Bearer " → 401; cắt lấy token, readSession giải mã rồi trả JSON
export function me(request: Request, response: Response): void { try { const header = request.header("authorization"); if (!header?.startsWith("Bearer ")) throw new AuthError(401, "Sign in is required."); response.json(readSession(header.slice(7))); } catch (error) { fail(error, response); } }
