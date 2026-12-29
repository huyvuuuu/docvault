import { db } from "../db/database";

// Một thư mục trên tài khoản đang nối với một thư mục trên máy có cài CLI
export type DeviceLink = { id: string; user_id: string; device_id: string; folder_id: string; workspace_id: string; folder_name: string; folder_deleted: boolean };
export type SyncCode = { user_id: string; folder_id: string | null; status: "waiting" | "opened" | "done"; result_folder_id: string | null; result_device_id: string | null; usable: boolean };

// Mã dùng một lần để CLI nối với tài khoản; chỉ lưu bản băm
const insertCode = db.prepare("INSERT INTO sync_codes (code_hash, user_id, folder_id, expires_at) VALUES (?, ?, ?, now() + interval '30 minutes')");
const deleteOldCodes = db.prepare("DELETE FROM sync_codes WHERE expires_at < now() - interval '1 day'");
const selectCode = db.prepare("SELECT user_id, folder_id, status, result_folder_id, result_device_id, (status <> 'done' AND expires_at > now()) AS usable FROM sync_codes WHERE code_hash = ?");
const markOpened = db.prepare("UPDATE sync_codes SET status = 'opened' WHERE code_hash = ? AND status = 'waiting'");
// Hai lần dùng cùng lúc thì chỉ một lần đổi được dòng này
const useCode = db.prepare("UPDATE sync_codes SET status = 'done' WHERE code_hash = ? AND status <> 'done' AND expires_at > now()");
const saveResult = db.prepare("UPDATE sync_codes SET result_folder_id = ?, result_device_id = ? WHERE code_hash = ?");

export async function createSyncCode(codeHash: string, userId: string, folderId: string | null): Promise<void> {
  await deleteOldCodes.run();
  await insertCode.run(codeHash, userId, folderId);
}
export const findSyncCode = (codeHash: string) => selectCode.get<SyncCode>(codeHash);
export const openSyncCode = (codeHash: string) => markOpened.run(codeHash);
export async function useSyncCode(codeHash: string): Promise<boolean> { return (await useCode.run(codeHash)).changes > 0; }
export const finishSyncCode = (codeHash: string, folderId: string, deviceId: string) => saveResult.run(folderId, deviceId, codeHash);

// Nối lại cùng thư mục trên cùng máy thì khóa mới thay khóa cũ, chỗ cũ tự ngừng
const saveLink = db.prepare(`
  INSERT INTO sync_links (id, user_id, device_id, device_name, browser, folder_id, local_folder_name, key_hash)
  VALUES (@id, @userId, @deviceId, @deviceName, 'Stargate app', @folderId, @localFolderName, @keyHash)
  ON CONFLICT (user_id, device_id, folder_id) DO UPDATE SET
    device_name = excluded.device_name, local_folder_name = excluded.local_folder_name, key_hash = excluded.key_hash, last_synced_at = NULL
`);
const selectByKey = db.prepare(`
  SELECT l.id, l.user_id, l.device_id, l.folder_id, f.workspace_id, f.name AS folder_name, f.deleted_at IS NOT NULL AS folder_deleted
  FROM sync_links l JOIN folders f ON f.id = l.folder_id WHERE l.key_hash = ?
`);
const touchLink = db.prepare("UPDATE sync_links SET file_count = ?, folder_count = ?, last_synced_at = now() WHERE id = ?");
const selectDevices = db.prepare("SELECT DISTINCT device_id FROM sync_links WHERE user_id = ? AND key_hash IS NOT NULL");

export const saveDeviceLink = (input: { id: string; userId: string; deviceId: string; deviceName: string; folderId: string; localFolderName: string; keyHash: string }) => saveLink.run(input);
export const findDeviceLink = (keyHash: string) => selectByKey.get<DeviceLink>(keyHash);
export const touchDeviceLink = (linkId: string, files: number, folders: number) => touchLink.run(files, folders, linkId);
export const listSyncDevices = async (userId: string) => (await selectDevices.all<{ device_id: string }>(userId)).map((row) => row.device_id);

// Thư mục folderId có nằm trong thư mục rootId không, đi ngược từ dưới lên
const insideStatement = db.prepare(`
  WITH RECURSIVE up AS (
    SELECT id, parent_folder_id FROM folders WHERE id = @folderId AND deleted_at IS NULL
    UNION ALL
    SELECT f.id, f.parent_folder_id FROM folders f JOIN up ON up.parent_folder_id = f.id WHERE f.deleted_at IS NULL AND up.id <> @rootId
  )
  SELECT 1 FROM up WHERE id = @rootId
`);
export async function isFolderInside(folderId: string, rootId: string): Promise<boolean> { return Boolean(await insideStatement.get({ folderId, rootId })); }

// Trong thư mục này đã có file trùng tên chưa, không phân biệt chữ hoa chữ thường
const sameName = db.prepare("SELECT 1 FROM files WHERE folder_id = ? AND lower(normalize(name, NFC)) = lower(?) AND deleted_at IS NULL LIMIT 1");
export async function hasFileNamed(folderId: string, name: string): Promise<boolean> { return Boolean(await sameName.get(folderId, name)); }

// Thay nội dung file, chỉ khi nội dung vẫn là bản mà CLI đã thấy; chỉ mục cũ bị xóa để đọc lại chữ mới
const replaceContent = db.prepare("UPDATE files SET storage_path = @newPath, size_bytes = @size, updated_at = now() WHERE id = @fileId AND storage_path = @oldPath AND deleted_at IS NULL");
const deleteChunks = db.prepare("DELETE FROM document_chunks WHERE file_id = ?");
export async function replaceFileContent(input: { fileId: string; oldPath: string; newPath: string; size: number }): Promise<boolean> {
  return db.transaction(async () => {
    if ((await replaceContent.run(input)).changes === 0) return false;
    await deleteChunks.run(input.fileId);
    return true;
  });
}
