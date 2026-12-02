import { isStorageKeyInUse } from "../respository/file.repository";
import { findTrashItems, permanentlyDeleteTrashItem, restoreTrashItem } from "../respository/trash.repository";
import { storage } from "./storage.service";

export class TrashError extends Error { constructor(public readonly statusCode: number, message: string) { super(message); } }

export function listWorkspaceTrash(workspaceId: string) { return findTrashItems(workspaceId); }
export async function restoreWorkspaceTrashItem(trashId: string): Promise<void> { if (!(await restoreTrashItem(trashId))) throw new TrashError(404, "Trash item not found."); }
// The rows are already gone; remove the stored objects nothing else uses (a file sent to someone shares its object).
async function removeStoredObjects(keys: string[]): Promise<void> {
  for (const key of new Set(keys)) {
    if (await isStorageKeyInUse(key)) continue;
    await storage.remove(key).catch((error: unknown) => console.warn(`Unable to delete stored file ${key}:`, error instanceof Error ? error.message : error));
  }
}

export async function purgeWorkspaceTrashItem(trashId: string): Promise<void> {
  const keys = await permanentlyDeleteTrashItem(trashId);
  if (!keys) throw new TrashError(404, "Trash item not found.");
  await removeStoredObjects(keys);
}
export async function restoreAllWorkspaceTrashItems(workspaceId: string): Promise<number> { const items = await findTrashItems(workspaceId); for (const item of items) await restoreTrashItem(item.id); return items.length; }
export async function purgeAllWorkspaceTrashItems(workspaceId: string): Promise<number> {
  const items = await findTrashItems(workspaceId);
  const keys: string[] = [];
  for (const item of items) keys.push(...((await permanentlyDeleteTrashItem(item.id)) ?? []));
  await removeStoredObjects(keys);
  return items.length;
}
