import { randomUUID } from "node:crypto";
import { db } from "../db/database";

export type SyncLinkRecord = {
  id: string;
  user_id: string;
  device_id: string;
  device_name: string;
  browser: string;
  folder_id: string;
  local_folder_name: string;
  file_count: number;
  folder_count: number;
  last_synced_at: string | null;
};

export type SyncLinkInput = {
  userId: string;
  deviceId: string;
  deviceName: string;
  browser: string;
  folderId: string;
  localFolderName: string;
  fileCount: number;
  folderCount: number;
};

const listStatement = db.prepare("SELECT * FROM sync_links WHERE user_id = ? ORDER BY created_at, id");
const ownsFolderStatement = db.prepare("SELECT 1 AS ok FROM folders f JOIN workspaces w ON w.id = f.workspace_id WHERE f.id = ? AND w.owner_id = ?");
const upsertStatement = db.prepare(`
  INSERT INTO sync_links (id, user_id, device_id, device_name, browser, folder_id, local_folder_name, file_count, folder_count, last_synced_at)
  VALUES (@id, @userId, @deviceId, @deviceName, @browser, @folderId, @localFolderName, @fileCount, @folderCount, now())
  ON CONFLICT (user_id, device_id, folder_id) DO UPDATE SET
    device_name = excluded.device_name,
    browser = excluded.browser,
    local_folder_name = excluded.local_folder_name,
    file_count = excluded.file_count,
    folder_count = excluded.folder_count,
    last_synced_at = excluded.last_synced_at
`);
const findStatement = db.prepare("SELECT * FROM sync_links WHERE user_id = ? AND device_id = ? AND folder_id = ?");
const deleteStatement = db.prepare("DELETE FROM sync_links WHERE id = ? AND user_id = ?");
const renameDeviceStatement = db.prepare("UPDATE sync_links SET device_name = ? WHERE user_id = ? AND device_id = ?");

export const listSyncLinks = (userId: string) => listStatement.all<SyncLinkRecord>(userId);
export async function ownsFolder(userId: string, folderId: string): Promise<boolean> { return Boolean(await ownsFolderStatement.get(folderId, userId)); }

export async function upsertSyncLink(input: SyncLinkInput): Promise<SyncLinkRecord> {
  await upsertStatement.run({ id: randomUUID(), ...input });
  return (await findStatement.get<SyncLinkRecord>(input.userId, input.deviceId, input.folderId))!;
}

export async function deleteSyncLink(userId: string, id: string): Promise<boolean> { return (await deleteStatement.run(id, userId)).changes > 0; }
export async function renameSyncDevice(userId: string, deviceId: string, name: string): Promise<number> { return (await renameDeviceStatement.run(name, userId, deviceId)).changes; }
