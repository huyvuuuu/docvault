import fs from "node:fs";
import { findTrashItems, permanentlyDeleteTrashItem, restoreTrashItem } from "../respository/trash.repository";

export class TrashError extends Error { constructor(public readonly statusCode: number, message: string) { super(message); } }

export function listWorkspaceTrash(workspaceId: string) { return findTrashItems(workspaceId); }
export function restoreWorkspaceTrashItem(trashId: string): void { if (!restoreTrashItem(trashId)) throw new TrashError(404, "Trash item not found."); }
export function purgeWorkspaceTrashItem(trashId: string): void {
  const paths = permanentlyDeleteTrashItem(trashId);
  if (!paths) throw new TrashError(404, "Trash item not found.");
  paths.forEach((storagePath) => { if (fs.existsSync(storagePath)) fs.unlinkSync(storagePath); });
}
export function restoreAllWorkspaceTrashItems(workspaceId: string): number { const items = findTrashItems(workspaceId); items.forEach((item) => restoreTrashItem(item.id)); return items.length; }
export function purgeAllWorkspaceTrashItems(workspaceId: string): number { const items = findTrashItems(workspaceId); items.forEach((item) => { const paths = permanentlyDeleteTrashItem(item.id) ?? []; paths.forEach((storagePath) => { if (fs.existsSync(storagePath)) fs.unlinkSync(storagePath); }); }); return items.length; }
