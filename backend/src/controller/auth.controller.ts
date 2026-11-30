import type { Request, Response } from "express";
import crypto from "node:crypto";
import { env } from "../config/env";
import { AuthError, completeDesktopAuthRequest, createDesktopAuthRequest, createSession, googleAuthorizationUrl, readSession, sendEmailOtp, signInWithGoogle, takeDesktopAuthToken, verifyEmailOtp } from "../service/auth.service";

const fail = (error: unknown, response: Response) => {
  if (error instanceof AuthError) response.status(error.statusCode).json({ message: error.message });
  else response.status(500).json({ message: "Authentication failed." });
};
const oauthStateCookie = "docvault.oauth_state";
const oauthStateCookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: env.appUrl.startsWith("https://"),
  maxAge: 5 * 60_000,
  path: "/api/auth/google",
};
function readCookie(request: Request, name: string): string | undefined {
  const pair = request.header("cookie")?.split(";").map((item) => item.trim()).find((item) => item.startsWith(`${name}=`));
  if (!pair) return undefined;
  try { return decodeURIComponent(pair.slice(name.length + 1)); } catch { return undefined; }
}
export function googleStart(request: Request, response: Response): void {
  const client = request.query.client === "desktop" ? "desktop" : "web";
  const desktopCallback = typeof request.query.desktopCallback === "string" ? request.query.desktopCallback : undefined;
  if (client === "desktop") {
    response.redirect(googleAuthorizationUrl(client, desktopCallback));
    return;
  }
  const state = crypto.randomBytes(32).toString("base64url");
  response.cookie(oauthStateCookie, state, oauthStateCookieOptions);
  response.redirect(googleAuthorizationUrl("web", undefined, state));
}
export async function googleCallback(request: Request, response: Response): Promise<void> {
  try {
    const code = typeof request.query.code === "string" ? request.query.code : "";
    if (!code) throw new AuthError(400, "Google authorization code is missing.");
    const state = typeof request.query.state === "string" ? request.query.state : "";
    const isDesktopState = state === "desktop" || state.startsWith("desktop:") || state.startsWith("desktop-poll:");
    if (!isDesktopState) {
      const expectedState = readCookie(request, oauthStateCookie);
      if (!expectedState || expectedState !== state) throw new AuthError(400, "Google sign-in request could not be verified. Please try again.");
      response.clearCookie(oauthStateCookie, oauthStateCookieOptions);
    }
    const user = await signInWithGoogle(code);
    const token = createSession(user);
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
  <body style="font-family: Inter, sans-serif; display: grid; min-height: 100vh; place-items: center; margin: 0; padding: 16px; box-sizing: border-box; background: #EBEAF0; color: #111111;">
    <main style="width: min(420px, 100%); box-sizing: border-box; border: 1px solid rgba(17, 17, 17, .05); border-radius: 28px; background: #FFFFFF; padding: 32px; text-align: center; box-shadow: 0 2px 8px rgba(17, 17, 17, .04);">
      <h1 style="font-family: 'Libre Baskerville', Georgia, serif; font-size: 24px; font-weight: 400;">DocVault signed in</h1>
      <p style="color: #6B6B76;">You can return to DocVault now.</p>
      <p><a href="${target}" style="display: inline-block; border-radius: 999px; background: #111111; padding: 12px 28px; color: #FFFFFF; text-decoration: none;">Open DocVault</a></p>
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
    const callbackToken = state === "desktop" ? `?token=${encodeURIComponent(token)}` : `#token=${encodeURIComponent(token)}`;
    response.redirect(`${env.appUrl}${callbackPath}${callbackToken}`);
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
  <body style="font-family: Inter, sans-serif; display: grid; min-height: 100vh; place-items: center; margin: 0; padding: 16px; box-sizing: border-box; background: #EBEAF0; color: #111111;">
    <main style="width: min(420px, 100%); box-sizing: border-box; border: 1px solid rgba(17, 17, 17, .05); border-radius: 28px; background: #FFFFFF; padding: 32px; text-align: center; box-shadow: 0 2px 8px rgba(17, 17, 17, .04);">
      <h1 style="font-family: 'Libre Baskerville', Georgia, serif; font-size: 24px; font-weight: 400;">Opening DocVault...</h1>
      <p style="color: #6B6B76;"><a href="${target}" style="color: #111111;">Click here if DocVault does not open automatically.</a></p>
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
