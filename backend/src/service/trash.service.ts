// Lấy repository, kho file; TrashError mang mã HTTP
import { isStorageKeyInUse } from "../respository/file.repository";
import { findTrashItems, permanentlyDeleteTrashItem, restoreTrashItem } from "../respository/trash.repository";
import { storage } from "./storage.service";

export class TrashError extends Error { constructor(public readonly statusCode: number, message: string) { super(message); } }

// listWorkspaceTrash: chuyển thẳng xuống repository
export function listWorkspaceTrash(workspaceId: string) { return findTrashItems(workspaceId); }
// restoreWorkspaceTrashItem: không thấy → 404
export async function restoreWorkspaceTrashItem(trashId: string): Promise<void> { if (!(await restoreTrashItem(trashId))) throw new TrashError(404, "Trash item not found."); }
// removeStoredObjects: mỗi object (bỏ trùng)
// Còn dòng file khác dùng → bỏ qua
// Xoá trong kho; lỗi thì chỉ ghi log
// The rows are already gone; remove the stored objects nothing else uses (a file sent to someone shares its object).
async function removeStoredObjects(keys: string[]): Promise<void> {
  for (const key of new Set(keys)) {
    if (await isStorageKeyInUse(key)) continue;
    await storage.remove(key).catch((error: unknown) => console.warn(`Unable to delete stored file ${key}:`, error instanceof Error ? error.message : error));
  }
}

// purgeWorkspaceTrashItem: xoá dòng, lấy về storage_path; không thấy → 404
// Xoá object trong kho
export async function purgeWorkspaceTrashItem(trashId: string): Promise<void> {
  const keys = await permanentlyDeleteTrashItem(trashId);
  if (!keys) throw new TrashError(404, "Trash item not found.");
  await removeStoredObjects(keys);
}
// restoreAll: đọc danh sách, khôi phục từng mục
export async function restoreAllWorkspaceTrashItems(workspaceId: string): Promise<number> { const items = await findTrashItems(workspaceId); for (const item of items) await restoreTrashItem(item.id); return items.length; }
// purgeAll: xoá từng mục, gom storage_path
// Xoá object một lượt, trả số mục
export async function purgeAllWorkspaceTrashItems(workspaceId: string): Promise<number> {
  const items = await findTrashItems(workspaceId);
  const keys: string[] = [];
  for (const item of items) keys.push(...((await permanentlyDeleteTrashItem(item.id)) ?? []));
  await removeStoredObjects(keys);
  return items.length;
}
