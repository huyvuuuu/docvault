import { apiFetch, apiUrl } from "./api";
import type { FileType } from "../types/file";

export type LinkSettings = {
  token: string; access: "anyone" | "restricted"; allowDownload: boolean; expiresAt: string | null;
  expired: boolean; openCount: number; lastOpenedAt: string | null;
};
/** What the share dialog is about: a file or a folder of the user's workspace. */
export type ShareTarget = { kind: "file" | "folder"; id: string; name: string; type?: FileType; visibility: "public" | "private" };
export type SharedEntry = { id: string; name: string; path: string; type: FileType; mimeType: string | null; size: number };
type SharedCommon = { ownerName: string; access: "anyone" | "restricted"; canDownload: boolean; expiresAt: string | null };
export type SharedInfo =
  | (SharedCommon & SharedEntry & { kind: "file" })
  | (SharedCommon & { kind: "folder"; name: string; files: SharedEntry[] });

export const shareUrl = (token: string) => `${window.location.origin}/s/${token}`;

export async function linkRequest<T>(path: string, token: string | null, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (typeof init.body === "string") headers.set("Content-Type", "application/json");
  const response = await apiFetch(`/api/links${path}`, { ...init, headers });
  const body = (await response.json().catch(() => ({}))) as T & { message?: string };
  if (!response.ok) throw Object.assign(new Error(body.message ?? `Request failed (HTTP ${response.status}).`), { status: response.status, body });
  return body;
}

export const sharedFileUrl = (linkToken: string, part: "content" | "preview", session: string | null, download = false, fileId?: string) => {
  const query = new URLSearchParams();
  if (fileId) query.set("file", fileId);
  if (session) query.set("session", session);
  if (download) query.set("download", "1");
  const text = query.toString();
  return apiUrl(`/api/links/s/${linkToken}/${part}${text ? `?${text}` : ""}`);
};

export function timeAgo(iso: string): string {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}
