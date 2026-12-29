// Lấy apiFetch, apiUrl và kiểu FileType
import { apiFetch, apiUrl } from "./api";
import type { FileType } from "../types/file";

// Kiểu dữ liệu: cài đặt link, mục được chia sẻ, thông tin trả cho người mở
export type LinkSettings = {
  token: string; access: "anyone" | "restricted"; allowDownload: boolean; expiresAt: string | null;
  expired: boolean; openCount: number; lastOpenedAt: string | null;
  /** Open links of several items that also contain this file or folder. Only sent when the settings are loaded. */
  bundles?: { id: string; itemCount: number }[];
};
/** What the share dialog is about: a file, a folder, or several items (a bundle) of the user's workspace. */
export type ShareTarget =
  | { kind: "bundle"; id: string; itemCount: number }
  | { kind: "file" | "folder"; id: string; name: string; type?: FileType; visibility: "public" | "private" };
export type SharedEntry = { id: string; name: string; path: string; type: FileType; mimeType: string | null; size: number };
type SharedCommon = { ownerName: string; access: "anyone" | "restricted"; canDownload: boolean; expiresAt: string | null };
export type SharedInfo =
  | (SharedCommon & SharedEntry & { kind: "file" })
  | (SharedCommon & { kind: "folder" | "bundle"; name: string; files: SharedEntry[] });

// shareUrl: origin + /s/ + token
export const shareUrl = (token: string) => `${window.location.origin}/s/${token}`;

// linkRequest: gắn Bearer nếu có, Content-Type nếu có body
// Gọi /api/links + path, đọc JSON
// Lỗi → ném Error kèm status và body
export async function linkRequest<T>(path: string, token: string | null, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (typeof init.body === "string") headers.set("Content-Type", "application/json");
  const response = await apiFetch(`/api/links${path}`, { ...init, headers });
  const body = (await response.json().catch(() => ({}))) as T & { message?: string };
  if (!response.ok) throw Object.assign(new Error(body.message ?? `Request failed (HTTP ${response.status}).`), { status: response.status, body });
  return body;
}

// sharedFileUrl: ghép ?file, ?session, ?download nếu có
// URL /api/links/s/:token/content hoặc /preview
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
