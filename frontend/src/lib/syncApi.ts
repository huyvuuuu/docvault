import { apiFetch } from "./api";

export type SyncLink = {
  id: string;
  deviceId: string;
  deviceName: string;
  browser: string;
  folderId: string;
  localFolderName: string;
  fileCount: number;
  folderCount: number;
  lastSyncedAt: string | null;
};

export type SyncLinkInput = {
  deviceId: string;
  deviceName: string;
  browser: string;
  folderId: string;
  localFolderName: string;
  fileCount: number;
  folderCount: number;
};

const authorize = (token: string) => ({ Authorization: `Bearer ${token}` });

async function failure(response: Response, fallback: string): Promise<Error> {
  const body = (await response.json().catch(() => ({}))) as { message?: string };
  return new Error(body.message ?? `${fallback} (${response.status})`);
}

export async function fetchSyncLinks(token: string): Promise<SyncLink[]> {
  const response = await apiFetch("/api/sync/links", { headers: authorize(token) });
  if (!response.ok) throw await failure(response, "Unable to load synced computers");
  return (await response.json()) as SyncLink[];
}

// registerSyncLink: PUT /api/sync/links kèm token và thông tin máy/thư mục
// Lỗi → ném; được → dòng liên kết
export async function registerSyncLink(token: string, input: SyncLinkInput): Promise<SyncLink> {
  const response = await apiFetch("/api/sync/links", {
    method: "PUT",
    headers: { ...authorize(token), "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!response.ok) throw await failure(response, "Unable to register this computer");
  return (await response.json()) as SyncLink;
}

export async function deleteSyncLink(token: string, linkId: string): Promise<void> {
  const response = await apiFetch(`/api/sync/links/${encodeURIComponent(linkId)}`, { method: "DELETE", headers: authorize(token) });
  if (!response.ok && response.status !== 404) throw await failure(response, "Unable to remove the computer");
}

export async function renameSyncDevice(token: string, deviceId: string, name: string): Promise<void> {
  const response = await apiFetch(`/api/sync/devices/${encodeURIComponent(deviceId)}`, {
    method: "PATCH",
    headers: { ...authorize(token), "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  if (!response.ok) throw await failure(response, "Unable to rename the computer");
}
