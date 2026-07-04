import type { Request } from "express";
import { AuthError, readSession } from "../service/auth.service";

export function getAuthenticatedUser(request: Request) {
  const header = request.header("authorization");
  const queryToken = typeof request.query.token === "string" ? request.query.token : "";
  const token = header?.startsWith("Bearer ") ? header.slice(7) : queryToken;
  if (!token) throw new AuthError(401, "Sign in is required.");
  return readSession(token);
}
