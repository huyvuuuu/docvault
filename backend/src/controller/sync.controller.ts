import type { Request, Response } from "express";
import { getAuthenticatedUser } from "../middlewares/auth.middleware";
import { AuthError } from "../service/auth.service";
import { deleteSyncLink, listSyncLinks, ownsFolder, renameSyncDevice, upsertSyncLink, type SyncLinkRecord } from "../respository/sync-link.repository";

const toDto = (link: SyncLinkRecord) => ({
  id: link.id,
  deviceId: link.device_id,
  deviceName: link.device_name,
  browser: link.browser,
  folderId: link.folder_id,
  localFolderName: link.local_folder_name,
  fileCount: link.file_count,
  folderCount: link.folder_count,
  lastSyncedAt: link.last_synced_at,
});

const param = (input: string | string[] | undefined) => (Array.isArray(input) ? input[0] : input ?? "");
const text = (value: unknown, max: number): string => (typeof value === "string" ? value.trim().slice(0, max) : "");
const count = (value: unknown): number => (Number.isInteger(value) && (value as number) >= 0 ? (value as number) : 0);

function fail(error: unknown, response: Response): void {
  if (error instanceof AuthError) response.status(error.statusCode).json({ message: error.message });
  else response.status(500).json({ message: "Sync request failed." });
}

export async function getSyncLinks(request: Request, response: Response): Promise<void> {
  try {
    response.json((await listSyncLinks(getAuthenticatedUser(request).id)).map(toDto));
  } catch (error) { fail(error, response); }
}

export async function putSyncLink(request: Request, response: Response): Promise<void> {
  try {
    const userId = getAuthenticatedUser(request).id;
    const body = request.body as Record<string, unknown>;
    const deviceId = text(body.deviceId, 64);
    const deviceName = text(body.deviceName, 60);
    const folderId = text(body.folderId, 64);
    const localFolderName = text(body.localFolderName, 255);
    if (deviceId.length < 8 || !deviceName || !folderId || !localFolderName) {
      response.status(400).json({ message: "Device id, device name, folder and local folder name are required." });
      return;
    }
    if (!await ownsFolder(userId, folderId)) {
      response.status(404).json({ message: "Folder not found." });
      return;
    }
    const link = await upsertSyncLink({ userId, deviceId, deviceName, browser: text(body.browser, 60), folderId, localFolderName, fileCount: count(body.fileCount), folderCount: count(body.folderCount) });
    response.json(toDto(link));
  } catch (error) { fail(error, response); }
}

export async function removeSyncLink(request: Request, response: Response): Promise<void> {
  try {
    if (!await deleteSyncLink(getAuthenticatedUser(request).id, param(request.params.linkId))) {
      response.status(404).json({ message: "Sync link not found." });
      return;
    }
    response.status(204).end();
  } catch (error) { fail(error, response); }
}

export async function renameDevice(request: Request, response: Response): Promise<void> {
  try {
    const name = text((request.body as Record<string, unknown>).name, 60);
    if (!name) {
      response.status(400).json({ message: "Computer name is required." });
      return;
    }
    await renameSyncDevice(getAuthenticatedUser(request).id, param(request.params.deviceId), name);
    response.status(204).end();
  } catch (error) { fail(error, response); }
}
