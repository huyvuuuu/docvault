import { findFileById } from "../respository/file.repository";
import { findFolderById } from "../respository/folder.repository";
import { createTransfers } from "../respository/transfer.repository";
import { requestWorkspaceAccess } from "../respository/workspace.repository";
import type { AiToolAction } from "../types/ai";
import type { AuthUser } from "./auth.service";
import { deleteWorkspaceFile, updateWorkspaceFile } from "./file.service";
import { deleteWorkspaceFolder, updateWorkspaceFolder } from "./folder.service";
import { requireWorkspaceOwner } from "./permission.service";
import { purgeAllWorkspaceTrashItems, restoreAllWorkspaceTrashItems } from "./trash.service";

export class AiToolError extends Error {
  constructor(public readonly statusCode: number, message: string) {
    super(message);
  }
}

async function requireOwnedItem(userId: string, itemId: string): Promise<"file" | "folder"> {
  const file = await findFileById(itemId);
  if (file) {
    await requireWorkspaceOwner(userId, file.workspace_id);
    return "file";
  }

  const folder = await findFolderById(itemId);
  if (folder) {
    await requireWorkspaceOwner(userId, folder.workspace_id);
    return "folder";
  }

  throw new AiToolError(404, "Selected item was not found.");
}

export async function executeAgentTool(user: AuthUser, action: AiToolAction): Promise<string> {
  try {
    if (action.type === "delete_items") {
      const itemIds = [...new Set(action.itemIds)].filter(Boolean);
      if (!itemIds.length) throw new AiToolError(400, "Choose at least one item to delete.");

      for (const itemId of itemIds) {
        const itemType = await requireOwnedItem(user.id, itemId);
        if (itemType === "file") await deleteWorkspaceFile(itemId, user.id);
        else await deleteWorkspaceFolder(itemId, user.id);
      }

      return `Moved ${itemIds.length} item${itemIds.length === 1 ? "" : "s"} to Trash.`;
    }

    if (action.type === "send_items") {
      const itemIds = [...new Set(action.itemIds)].filter(Boolean);
      if (!itemIds.length) throw new AiToolError(400, "Choose at least one item to send.");
      if (!/^DVT-\d{4}$/.test(action.recipientCode)) {
        throw new AiToolError(400, "Recipient ID must use the format DVT-1234.");
      }

      for (const itemId of itemIds) await requireOwnedItem(user.id, itemId);
      await createTransfers(user.id, action.recipientCode, itemIds);

      return `Sent ${itemIds.length} item${itemIds.length === 1 ? "" : "s"} to ${action.recipientCode}.`;
    }

    if (action.type === "rename_item") {
      const name = action.name.trim();
      if (!name) throw new AiToolError(400, "New name is required.");

      const itemType = await requireOwnedItem(user.id, action.itemId);
      if (itemType === "file") {
        await updateWorkspaceFile(action.itemId, { name });
      } else {
        await updateWorkspaceFolder(action.itemId, { name });
      }

      return `Renamed ${itemType} to "${name}".`;
    }

    if (action.type === "set_visibility") {
      const itemIds = [...new Set(action.itemIds)].filter(Boolean);
      if (!itemIds.length) throw new AiToolError(400, "Choose at least one item.");

      for (const itemId of itemIds) {
        const itemType = await requireOwnedItem(user.id, itemId);
        if (itemType === "file") await updateWorkspaceFile(itemId, { visibility: action.visibility });
        else await updateWorkspaceFolder(itemId, { visibility: action.visibility });
      }

      return `Set ${itemIds.length} item${itemIds.length === 1 ? "" : "s"} to ${action.visibility}.`;
    }

    if (action.type === "move_files") {
      const fileIds = [...new Set(action.fileIds)].filter(Boolean);
      if (!fileIds.length) throw new AiToolError(400, "Choose at least one file to move.");
      if (action.targetFolderId) {
        const targetType = await requireOwnedItem(user.id, action.targetFolderId);
        if (targetType !== "folder") throw new AiToolError(400, "Move target must be a folder.");
      }

      for (const fileId of fileIds) {
        const itemType = await requireOwnedItem(user.id, fileId);
        if (itemType !== "file") throw new AiToolError(400, "Agent can move files only for now.");
        await updateWorkspaceFile(fileId, { folderId: action.targetFolderId, placement: "top" });
      }

      return `Moved ${fileIds.length} file${fileIds.length === 1 ? "" : "s"}.`;
    }

    if (action.type === "move_items") {
      const itemIds = [...new Set(action.itemIds)].filter(Boolean);
      if (!itemIds.length) throw new AiToolError(400, "Choose at least one item to move.");
      if (action.targetFolderId) {
        const targetType = await requireOwnedItem(user.id, action.targetFolderId);
        if (targetType !== "folder") throw new AiToolError(400, "Move target must be a folder.");
      }

      for (const itemId of itemIds) {
        if (itemId === action.targetFolderId) throw new AiToolError(400, "An item cannot be moved into itself.");
        const itemType = await requireOwnedItem(user.id, itemId);
        if (itemType === "file") {
          await updateWorkspaceFile(itemId, { folderId: action.targetFolderId, placement: "top" });
        } else {
          await updateWorkspaceFolder(itemId, { parentFolderId: action.targetFolderId });
        }
      }

      return `Moved ${itemIds.length} item${itemIds.length === 1 ? "" : "s"}.`;
    }

    if (action.type === "request_workspace_access") {
      if (!/^DVT-\d{4}$/.test(action.ownerCode)) {
        throw new AiToolError(400, "Owner ID must use the format DVT-1234.");
      }
      await requestWorkspaceAccess(user.id, action.ownerCode);
      return `Requested workspace access from ${action.ownerCode}.`;
    }

    if (action.type === "restore_trash_all") {
      await requireWorkspaceOwner(user.id, action.workspaceId);
      const count = await restoreAllWorkspaceTrashItems(action.workspaceId);
      return `Restored ${count} item${count === 1 ? "" : "s"} from Trash.`;
    }

    if (action.type === "purge_trash_all") {
      await requireWorkspaceOwner(user.id, action.workspaceId);
      const count = await purgeAllWorkspaceTrashItems(action.workspaceId);
      return `Permanently deleted ${count} item${count === 1 ? "" : "s"} from Trash.`;
    }

    throw new AiToolError(400, "Unsupported agent action.");
  } catch (error) {
    if (error instanceof AiToolError) throw error;

    throw new AiToolError(
      400,
      error instanceof Error ? error.message : "Agent action failed.",
    );
  }
}
