import { apiFetch, apiUrl } from "./api";
import { track, updateActivity } from "./activity";
import { postWithProgress } from "../hooks/useFileTree";
import type { FileType } from "../types/file";
import type { User } from "../types/user";

export type TeamSummary = { id: string; name: string; role: "owner" | "member"; memberCount: number };
export type TeamMember = { id: string; name: string; userCode: string; role: "owner" | "member"; joinedAt: string };
export type TeamDetail = {
  id: string; name: string; role: "owner" | "member"; ownerId: string; members: TeamMember[];
  invite: { token: string; enabled: boolean } | null;
};
export type TeamFile = {
  id: string; name: string; type: FileType; mimeType: string | null; size: number; collection: string | null;
  addedBy: string | null; addedByName: string | null; createdAt: string;
};
export type TeamEventKind = "doc" | "note" | "task";
export type TeamEvent = {
  id: string; day: string; kind: TeamEventKind; title: string; details: string | null; fileId: string | null; fileName: string | null;
  assigneeId: string | null; assigneeName: string | null; dueTime: string | null; done: boolean;
  createdBy: string | null; createdByName: string | null; createdAt: string;
};
export type InvitePreview = { id: string; name: string; ownerName: string; memberCount: number; members: { name: string }[] };

// Where a sign-in should come back to when someone opened an invite link before signing in.
export const pendingJoinKey = "stargate.pendingJoin";
// Any other page to return to after signing in, such as an opened share link.
export const returnToKey = "stargate.returnTo";

// Tells the sidebar to reload its team list.
export const teamsChanged = () => window.dispatchEvent(new Event("stargate:teams-changed"));

export async function teamRequest<T>(path: string, token: string | null, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init.body && typeof init.body === "string") headers.set("Content-Type", "application/json");
  const response = await apiFetch(`/api/teams${path}`, { ...init, headers });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { message?: string };
    throw new Error(body.message ?? `Request failed (HTTP ${response.status}).`);
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

export const joinTeamRequest = (inviteToken: string, token: string | null, name?: string) =>
  teamRequest<{ teamId: string; token?: string; user?: User }>(`/join/${inviteToken}`, token, { method: "POST", body: JSON.stringify({ name }) });

export const teamFileUrl = (fileId: string, token: string | null, download = false) =>
  apiUrl(`/api/teams/files/${fileId}/content?token=${encodeURIComponent(token ?? "")}${download ? "&download=1" : ""}`);

export const inviteUrl = (inviteToken: string) => `${window.location.origin}/join/${inviteToken}`;

const pad = (value: number) => String(value).padStart(2, "0");
export const dayKey = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
export const parseDay = (key: string) => { const [y, m, d] = key.split("-").map(Number); return new Date(y, m - 1, d); };

// Uploads into the team archive with progress shown in the activity tray.
export function uploadTeamFiles(teamId: string, token: string | null, files: File[], collection: string): Promise<TeamFile[]> {
  const label = files.length === 1 ? `Adding ${files[0].name} to the archive` : `Adding ${files.length} files to the archive`;
  return track("upload", label, async (activityId) => {
    const form = new FormData();
    files.forEach((file) => { form.append("files", file); form.append("names", file.name); });
    if (collection.trim()) form.append("collection", collection.trim());
    const response = await postWithProgress(
      `/api/teams/${teamId}/files`, form, token ?? "",
      (loaded, total) => updateActivity(activityId, { loaded, total, progress: Math.min(0.99, loaded / total) }),
      () => updateActivity(activityId, { progress: undefined, detail: "Saving on server…" }),
    );
    const body = (() => { try { return JSON.parse(response.text) as TeamFile[] & { message?: string }; } catch { return null; } })();
    if (response.status >= 300 || !body) throw new Error((body as { message?: string } | null)?.message ?? `Upload failed (HTTP ${response.status}).`);
    return body;
  }, files.length === 1 ? `Added ${files[0].name}` : `Added ${files.length} files`);
}

const avatarColors = ["bg-gray-900 text-white", "bg-indigo-100 text-indigo-800", "bg-pink-100 text-pink-800", "bg-green-100 text-green-800", "bg-amber-100 text-amber-800"];
export const avatarClass = (index: number) => avatarColors[index % avatarColors.length];

// Team badge colours, in the order teams are listed.
const teamColors = ["bg-blue-600 text-white", "bg-amber-500 text-gray-900", "bg-green-600 text-white", "bg-pink-600 text-white", "bg-violet-600 text-white"];
export const teamColor = (index: number) => teamColors[Math.max(0, index) % teamColors.length];
