import type { Request, Response } from "express";
import { env } from "../config/env";
import { AuthError, completeDesktopAuthRequest, createDesktopAuthRequest, createSession, googleAuthorizationUrl, readSession, sendEmailOtp, signInWithGoogle, takeDesktopAuthToken, verifyEmailOtp } from "../service/auth.service";

const fail = (error: unknown, response: Response) => {
  if (error instanceof AuthError) response.status(error.statusCode).json({ message: error.message });
  else response.status(500).json({ message: "Authentication failed." });
};
export function googleStart(request: Request, response: Response): void {
  const client = request.query.client === "desktop" ? "desktop" : "web";
  const desktopCallback = typeof request.query.desktopCallback === "string" ? request.query.desktopCallback : undefined;
  response.redirect(googleAuthorizationUrl(client, desktopCallback));
}
export async function googleCallback(request: Request, response: Response): Promise<void> {
  try {
    const code = typeof request.query.code === "string" ? request.query.code : "";
    if (!code) throw new AuthError(400, "Google authorization code is missing.");
    const user = await signInWithGoogle(code);
    const token = createSession(user);
    const state = typeof request.query.state === "string" ? request.query.state : "web";
    if (state.startsWith("desktop-poll:")) {
      completeDesktopAuthRequest(state.slice("desktop-poll:".length), token);
      const target = `docvault://auth/callback?token=${encodeURIComponent(token)}`;
      response.type("html").send(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>DocVault signed in</title>
    <script>window.location.href = ${JSON.stringify(target)};</script>
  </head>
  <body style="font-family: system-ui, sans-serif; display: grid; min-height: 100vh; place-items: center; margin: 0;">
    <main style="text-align: center;">
      <h1>DocVault signed in</h1>
      <p>You can return to DocVault now.</p>
      <p><a href="${target}">Open DocVault</a></p>
    </main>
  </body>
</html>`);
      return;
    }
    if (state.startsWith("desktop:")) {
      const callback = Buffer.from(state.slice("desktop:".length), "base64url").toString("utf8");
      const callbackUrl = new URL(callback);
      if ((callbackUrl.hostname !== "127.0.0.1" && callbackUrl.hostname !== "localhost") || callbackUrl.protocol !== "http:") {
        throw new AuthError(400, "Invalid desktop callback.");
      }
      callbackUrl.searchParams.set("token", token);
      response.redirect(callbackUrl.toString());
      return;
    }
    const callbackPath = state === "desktop" ? "/auth/desktop-callback" : "/auth/callback";
    response.redirect(`${env.appUrl}${callbackPath}?token=${encodeURIComponent(token)}`);
  } catch (error) { fail(error, response); }
}
export function desktopCallback(request: Request, response: Response): void {
  const token = typeof request.query.token === "string" ? request.query.token : "";
  if (!token) {
    response.status(400).send("Missing authentication token.");
    return;
  }
  const target = `docvault://auth/callback?token=${encodeURIComponent(token)}`;
  response.type("html").send(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Opening DocVault</title>
    <script>window.location.href = ${JSON.stringify(target)};</script>
  </head>
  <body style="font-family: system-ui, sans-serif; padding: 32px;">
    <p>Opening DocVault...</p>
    <p><a href="${target}">Click here if DocVault does not open automatically.</a></p>
  </body>
</html>`);
}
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
    <title>Signing in to DocVault</title>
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
export function desktopStart(_request: Request, response: Response): void {
  response.json(createDesktopAuthRequest());
}
export function desktopPoll(request: Request, response: Response): void {
  const requestId = String(request.params.requestId ?? "");
  const token = takeDesktopAuthToken(requestId);
  response.json(token ? { status: "complete", token } : { status: "pending" });
}
export async function emailStart(request: Request, response: Response): Promise<void> { try { await sendEmailOtp(request.body.email); response.status(204).end(); } catch (error) { fail(error, response); } }
export function emailVerify(request: Request, response: Response): void { try { const user = verifyEmailOtp(request.body.email, request.body.code); response.json({ token: createSession(user), user }); } catch (error) { fail(error, response); } }
export function me(request: Request, response: Response): void { try { const header = request.header("authorization"); if (!header?.startsWith("Bearer ")) throw new AuthError(401, "Sign in is required."); response.json(readSession(header.slice(7))); } catch (error) { fail(error, response); } }
