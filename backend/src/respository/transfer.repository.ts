import { randomUUID } from "node:crypto";
import { db } from "../db/database";

type FolderRow = { id: string; workspace_id: string; parent_folder_id: string | null; name: string; visibility: "public" | "private" };
type FileRow = { id: string; workspace_id: string; folder_id: string | null; name: string; file_type: string; mime_type: string | null; size_bytes: number; storage_path: string; visibility: "public" | "private" };

const recipientByCode = db.prepare("SELECT id FROM users WHERE user_code = ?");
const ownedFilesByIds = db.prepare("SELECT * FROM files WHERE id IN (SELECT value FROM json_each(?)) AND created_by = ? AND deleted_at IS NULL");
const ownedFoldersByIds = db.prepare("SELECT * FROM folders WHERE id IN (SELECT value FROM json_each(?)) AND created_by = ? AND deleted_at IS NULL");
const foldersInWorkspace = db.prepare("SELECT id, workspace_id, parent_folder_id, name, visibility FROM folders WHERE workspace_id = ? AND created_by = ? AND deleted_at IS NULL");
const insertFileTransfer = db.prepare("INSERT INTO file_transfers (id, file_id, sender_id, receiver_id, permission, relative_path) VALUES (?, ?, ?, ?, 'view_download', ?)");
const insertFolderTransfer = db.prepare("INSERT INTO folder_transfers (id, folder_id, sender_id, receiver_id) VALUES (?, ?, ?, ?)");
const inbox = db.prepare(`SELECT * FROM (
  SELECT 'file' AS item_type, t.id, f.id AS item_id, f.name, f.file_type, f.size_bytes, u.name AS sender_name, u.user_code AS sender_code, t.created_at
  FROM file_transfers t JOIN files f ON f.id = t.file_id JOIN users u ON u.id = t.sender_id
  WHERE t.receiver_id = ? AND t.status = 'sent'
  UNION ALL
  SELECT 'folder' AS item_type, t.id, f.id AS item_id, f.name, 'folder' AS file_type, 0 AS size_bytes, u.name AS sender_name, u.user_code AS sender_code, t.created_at
  FROM folder_transfers t JOIN folders f ON f.id = t.folder_id JOIN users u ON u.id = t.sender_id
  WHERE t.receiver_id = ? AND t.status = 'sent'
) ORDER BY created_at DESC`);
const fileTransfer = db.prepare("SELECT * FROM file_transfers WHERE id = ? AND receiver_id = ? AND status = 'sent'");
const folderTransfer = db.prepare("SELECT * FROM folder_transfers WHERE id = ? AND receiver_id = ? AND status = 'sent'");
const receiverWorkspace = db.prepare("SELECT id FROM workspaces WHERE owner_id = ? ORDER BY created_at LIMIT 1");
const sourceFile = db.prepare("SELECT * FROM files WHERE id = ? AND deleted_at IS NULL");
const sourceFolder = db.prepare("SELECT id, workspace_id, parent_folder_id, name, visibility FROM folders WHERE id = ? AND deleted_at IS NULL");
const sourceFolderChildren = db.prepare("SELECT id, workspace_id, parent_folder_id, name, visibility FROM folders WHERE parent_folder_id = ? AND deleted_at IS NULL");
const sourceFolderFiles = db.prepare("SELECT * FROM files WHERE folder_id = ? AND deleted_at IS NULL");
const targetFolder = db.prepare("SELECT id FROM folders WHERE workspace_id = ? AND parent_folder_id IS ? AND name = ? AND deleted_at IS NULL");
const insertFolder = db.prepare("INSERT INTO folders (id, workspace_id, parent_folder_id, name, visibility, created_by) VALUES (?, ?, ?, ?, ?, ?)");
const cloneFile = db.prepare("INSERT INTO files (id, workspace_id, folder_id, name, file_type, mime_type, size_bytes, storage_path, visibility, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
const moveFileTransfer = db.prepare("UPDATE file_transfers SET status = 'moved_to_explorer', moved_at = CURRENT_TIMESTAMP WHERE id = ?");
const moveFolderTransfer = db.prepare("UPDATE folder_transfers SET status = 'moved_to_explorer', moved_at = CURRENT_TIMESTAMP WHERE id = ?");
const deleteFileTransfer = db.prepare("UPDATE file_transfers SET status = 'deleted' WHERE id = ? AND receiver_id = ? AND status = 'sent'");
const deleteFolderTransfer = db.prepare("UPDATE folder_transfers SET status = 'deleted' WHERE id = ? AND receiver_id = ? AND status = 'sent'");

export function createTransfers(senderId: string, recipientCode: string, itemIds: string[]): void {
  const recipient = recipientByCode.get(recipientCode.toUpperCase()) as { id: string } | undefined;
  if (!recipient) throw new Error("Recipient ID was not found.");
  if (recipient.id === senderId) throw new Error("You cannot send files to yourself.");

  const ids = [...new Set(itemIds)];
  const selectedFolders = ownedFoldersByIds.all(JSON.stringify(ids), senderId) as FolderRow[];
  const selectedFiles = ownedFilesByIds.all(JSON.stringify(ids), senderId) as FileRow[];
  const rootFolders = selectedFolders.filter((folder) => !selectedFolders.some((candidate) => candidate.id === folder.parent_folder_id));
  const selectedFolderFileIds = new Set<string>();

  rootFolders.forEach((folder) => {
    const allFolders = foldersInWorkspace.all(folder.workspace_id, senderId) as FolderRow[];
    const descendantIds = collectFolderIds(folder.id, allFolders);
    getFilesInFolders(descendantIds, senderId).forEach((file) => selectedFolderFileIds.add(file.id));
  });
  const directFiles = selectedFiles.filter((file) => !selectedFolderFileIds.has(file.id));
  if (!rootFolders.length && !directFiles.length) throw new Error("Select at least one file or folder that belongs to you.");

  db.transaction(() => {
    rootFolders.forEach((folder) => insertFolderTransfer.run(randomUUID(), folder.id, senderId, recipient.id));
    directFiles.forEach((file) => insertFileTransfer.run(randomUUID(), file.id, senderId, recipient.id, null));
  })();
}

export const getInbox = (userId: string) => inbox.all(userId, userId);

export function moveToExplorer(userId: string, transferId: string): { id: string; type: "file" | "folder" } {
  const workspace = receiverWorkspace.get(userId) as { id: string } | undefined;
  if (!workspace) throw new Error("Recipient workspace not found.");

  const fileItem = fileTransfer.get(transferId, userId) as { file_id: string } | undefined;
  if (fileItem) {
    const file = sourceFile.get(fileItem.file_id) as FileRow | undefined;
    if (!file) throw new Error("Received file is no longer available.");
    const id = randomUUID();
    db.transaction(() => { cloneFile.run(id, workspace.id, null, file.name, file.file_type, file.mime_type, file.size_bytes, file.storage_path, "private", userId); moveFileTransfer.run(transferId); })();
    return { id, type: "file" };
  }

  const folderItem = folderTransfer.get(transferId, userId) as { folder_id: string } | undefined;
  if (!folderItem) throw new Error("Received item not found.");
  const id = randomUUID();
  db.transaction(() => { cloneFolder(folderItem.folder_id, workspace.id, null, userId, id); moveFolderTransfer.run(transferId); })();
  return { id, type: "folder" };
}

export function deleteInboxTransfer(userId: string, transferId: string): void {
  if (deleteFileTransfer.run(transferId, userId).changes > 0) return;
  if (deleteFolderTransfer.run(transferId, userId).changes > 0) return;
  throw new Error("Received item not found.");
}

function collectFolderIds(rootId: string, folders: FolderRow[]): string[] {
  const children = new Map<string | null, FolderRow[]>();
  folders.forEach((folder) => children.set(folder.parent_folder_id, [...(children.get(folder.parent_folder_id) ?? []), folder]));
  const ids: string[] = [];
  const visit = (id: string) => { ids.push(id); (children.get(id) ?? []).forEach((child) => visit(child.id)); };
  visit(rootId);
  return ids;
}

function getFilesInFolders(folderIds: string[], userId: string): FileRow[] {
  if (!folderIds.length) return [];
  const placeholders = folderIds.map(() => "?").join(", ");
  return db.prepare(`SELECT * FROM files WHERE folder_id IN (${placeholders}) AND created_by = ? AND deleted_at IS NULL`).all(...folderIds, userId) as FileRow[];
}

function cloneFolder(sourceFolderId: string, workspaceId: string, parentFolderId: string | null, userId: string, forcedId?: string): string {
  const folder = sourceFolder.get(sourceFolderId) as FolderRow | undefined;
  if (!folder) throw new Error("Received folder is no longer available.");
  const existing = targetFolder.get(workspaceId, parentFolderId, folder.name) as { id: string } | undefined;
  const targetId = existing?.id ?? forcedId ?? randomUUID();
  if (!existing) insertFolder.run(targetId, workspaceId, parentFolderId, folder.name, folder.visibility, userId);
  const files = sourceFolderFiles.all(sourceFolderId) as FileRow[];
  files.forEach((file) => cloneFile.run(randomUUID(), workspaceId, targetId, file.name, file.file_type, file.mime_type, file.size_bytes, file.storage_path, file.visibility, userId));
  const children = sourceFolderChildren.all(sourceFolderId) as FolderRow[];
  children.forEach((child) => cloneFolder(child.id, workspaceId, targetId, userId));
  return targetId;
}
