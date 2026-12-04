import { randomUUID } from "node:crypto";
import { db } from "../db/database";

// Kiểu dòng thư mục và dòng file
type FolderRow = { id: string; workspace_id: string; parent_folder_id: string | null; name: string; visibility: "public" | "private" };
type FileRow = { id: string; workspace_id: string; folder_id: string | null; name: string; file_type: string; mime_type: string | null; size_bytes: number; storage_path: string; visibility: "public" | "private" };

// SQL: người nhận theo mã; file/thư mục theo danh sách id và người tạo
// Mọi thư mục của người gửi trong workspace; chèn dòng gửi file/thư mục
const recipientByCode = db.prepare("SELECT id FROM users WHERE user_code = ?");
const ownedFilesByIds = db.prepare("SELECT * FROM files WHERE id = ANY(?::text[]) AND created_by = ? AND deleted_at IS NULL");
const ownedFoldersByIds = db.prepare("SELECT * FROM folders WHERE id = ANY(?::text[]) AND created_by = ? AND deleted_at IS NULL");
const foldersInWorkspace = db.prepare("SELECT id, workspace_id, parent_folder_id, name, visibility FROM folders WHERE workspace_id = ? AND created_by = ? AND deleted_at IS NULL");
const insertFileTransfer = db.prepare("INSERT INTO file_transfers (id, file_id, sender_id, receiver_id, permission, relative_path) VALUES (?, ?, ?, ?, 'view_download', ?)");
const insertFolderTransfer = db.prepare("INSERT INTO folder_transfers (id, folder_id, sender_id, receiver_id) VALUES (?, ?, ?, ?)");
// SQL hộp thư đến: file gửi tới mình còn sent
// UNION ALL thư mục gửi tới mình còn sent; kèm tên người gửi, mới nhất trước
const inbox = db.prepare(`SELECT * FROM (
  SELECT 'file' AS item_type, t.id, f.id AS item_id, f.name, f.file_type, f.size_bytes, u.name AS sender_name, u.user_code AS sender_code, t.created_at
  FROM file_transfers t JOIN files f ON f.id = t.file_id JOIN users u ON u.id = t.sender_id
  WHERE t.receiver_id = ? AND t.status = 'sent'
  UNION ALL
  SELECT 'folder' AS item_type, t.id, f.id AS item_id, f.name, 'folder' AS file_type, 0 AS size_bytes, u.name AS sender_name, u.user_code AS sender_code, t.created_at
  FROM folder_transfers t JOIN folders f ON f.id = t.folder_id JOIN users u ON u.id = t.sender_id
  WHERE t.receiver_id = ? AND t.status = 'sent'
) AS inbox_items ORDER BY created_at DESC`);
// SQL đã gửi: file và thư mục mình gửi, mọi trạng thái, kèm người nhận
const sentList = db.prepare(`SELECT * FROM (
  SELECT 'file' AS item_type, t.id, f.name, f.file_type, f.size_bytes, u.name AS receiver_name, u.user_code AS receiver_code, t.status, t.created_at
  FROM file_transfers t JOIN files f ON f.id = t.file_id JOIN users u ON u.id = t.receiver_id
  WHERE t.sender_id = ?
  UNION ALL
  SELECT 'folder' AS item_type, t.id, f.name, 'folder' AS file_type, 0 AS size_bytes, u.name AS receiver_name, u.user_code AS receiver_code, t.status, t.created_at
  FROM folder_transfers t JOIN folders f ON f.id = t.folder_id JOIN users u ON u.id = t.receiver_id
  WHERE t.sender_id = ?
) AS sent_items ORDER BY created_at DESC`);
// SQL thu hồi: xoá dòng của người gửi khi còn sent/received
const cancelFileTransfer = db.prepare("DELETE FROM file_transfers WHERE id = ? AND sender_id = ? AND status IN ('sent', 'received')");
const cancelFolderTransfer = db.prepare("DELETE FROM folder_transfers WHERE id = ? AND sender_id = ? AND status IN ('sent', 'received')");
// SQL đọc dòng gửi tới mình còn sent
const fileTransfer = db.prepare("SELECT * FROM file_transfers WHERE id = ? AND receiver_id = ? AND status = 'sent'");
const folderTransfer = db.prepare("SELECT * FROM folder_transfers WHERE id = ? AND receiver_id = ? AND status = 'sent'");
// SQL: workspace người nhận; file/thư mục gốc chưa xoá; con của thư mục
// Thư mục cùng tên ở chỗ đích; chèn thư mục; chép dòng file
const receiverWorkspace = db.prepare("SELECT id FROM workspaces WHERE owner_id = ? ORDER BY created_at LIMIT 1");
const sourceFile = db.prepare("SELECT * FROM files WHERE id = ? AND deleted_at IS NULL");
const sourceFolder = db.prepare("SELECT id, workspace_id, parent_folder_id, name, visibility FROM folders WHERE id = ? AND deleted_at IS NULL");
const sourceFolderChildren = db.prepare("SELECT id, workspace_id, parent_folder_id, name, visibility FROM folders WHERE parent_folder_id = ? AND deleted_at IS NULL");
const sourceFolderFiles = db.prepare("SELECT * FROM files WHERE folder_id = ? AND deleted_at IS NULL");
const targetFolder = db.prepare("SELECT id FROM folders WHERE workspace_id = ? AND parent_folder_id IS NOT DISTINCT FROM ? AND name = ? AND deleted_at IS NULL");
const insertFolder = db.prepare("INSERT INTO folders (id, workspace_id, parent_folder_id, name, visibility, created_by) VALUES (?, ?, ?, ?, ?, ?)");
const cloneFile = db.prepare("INSERT INTO files (id, workspace_id, folder_id, name, file_type, mime_type, size_bytes, storage_path, visibility, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
// SQL đổi trạng thái: moved_to_explorer (đã nhận) hoặc deleted (từ chối)
const moveFileTransfer = db.prepare("UPDATE file_transfers SET status = 'moved_to_explorer', moved_at = now() WHERE id = ?");
const moveFolderTransfer = db.prepare("UPDATE folder_transfers SET status = 'moved_to_explorer', moved_at = now() WHERE id = ?");
const deleteFileTransfer = db.prepare("UPDATE file_transfers SET status = 'deleted' WHERE id = ? AND receiver_id = ? AND status = 'sent'");
const deleteFolderTransfer = db.prepare("UPDATE folder_transfers SET status = 'deleted' WHERE id = ? AND receiver_id = ? AND status = 'sent'");

// createTransfers: có người nhận, không phải mình
// Lấy thư mục và file được chọn của người gửi
// Bỏ thư mục con nếu cha cũng được chọn
// Gom file trong cây các thư mục được gửi; file chọn lẻ trùng thì bỏ
// Không còn gì → lỗi; còn → chèn dòng gửi trong transaction
export async function createTransfers(senderId: string, recipientCode: string, itemIds: string[]): Promise<void> {
  const recipient = await recipientByCode.get<{ id: string }>(recipientCode.toUpperCase());
  if (!recipient) throw new Error("Recipient ID was not found.");
  if (recipient.id === senderId) throw new Error("You cannot send files to yourself.");

  const ids = [...new Set(itemIds)];
  const selectedFolders = await ownedFoldersByIds.all<FolderRow>(ids, senderId);
  const selectedFiles = await ownedFilesByIds.all<FileRow>(ids, senderId);
  const rootFolders = selectedFolders.filter((folder) => !selectedFolders.some((candidate) => candidate.id === folder.parent_folder_id));
  const selectedFolderFileIds = new Set<string>();

  for (const folder of rootFolders) {
    const allFolders = await foldersInWorkspace.all<FolderRow>(folder.workspace_id, senderId);
    const descendantIds = collectFolderIds(folder.id, allFolders);
    (await getFilesInFolders(descendantIds, senderId)).forEach((file) => selectedFolderFileIds.add(file.id));
  }
  const directFiles = selectedFiles.filter((file) => !selectedFolderFileIds.has(file.id));
  if (!rootFolders.length && !directFiles.length) throw new Error("Select at least one file or folder that belongs to you.");

  await db.transaction(async () => {
    for (const folder of rootFolders) await insertFolderTransfer.run(randomUUID(), folder.id, senderId, recipient.id);
    for (const file of directFiles) await insertFileTransfer.run(randomUUID(), file.id, senderId, recipient.id, null);
  });
}

// getInbox
export const getInbox = (userId: string) => inbox.all(userId, userId);

// getSentTransfers
export const getSentTransfers = (userId: string) => sentList.all(userId, userId);

// cancelSentTransfer: thử dòng file, rồi dòng thư mục; không được → lỗi
// The sender can take an item back until the receiver has moved it into their own files.
export async function cancelSentTransfer(userId: string, transferId: string): Promise<void> {
  if ((await cancelFileTransfer.run(transferId, userId)).changes > 0) return;
  if ((await cancelFolderTransfer.run(transferId, userId)).changes > 0) return;
  throw new Error("This item can no longer be cancelled.");
}

// moveToExplorer: workspace của người nhận
// Là file: file gốc còn → chép dòng (id mới, ở gốc, private, cùng storage_path) + đổi trạng thái
// Là thư mục: cloneFolder + đổi trạng thái trong transaction
export async function moveToExplorer(userId: string, transferId: string): Promise<{ id: string; type: "file" | "folder" }> {
  const workspace = await receiverWorkspace.get<{ id: string }>(userId);
  if (!workspace) throw new Error("Recipient workspace not found.");

  const fileItem = await fileTransfer.get<{ file_id: string }>(transferId, userId);
  if (fileItem) {
    const file = await sourceFile.get<FileRow>(fileItem.file_id);
    if (!file) throw new Error("Received file is no longer available.");
    const id = randomUUID();
    await db.transaction(async () => { await cloneFile.run(id, workspace.id, null, file.name, file.file_type, file.mime_type, file.size_bytes, file.storage_path, "private", userId); await moveFileTransfer.run(transferId); });
    return { id, type: "file" };
  }

  const folderItem = await folderTransfer.get<{ folder_id: string }>(transferId, userId);
  if (!folderItem) throw new Error("Received item not found.");
  const id = randomUUID();
  await db.transaction(async () => { await cloneFolder(folderItem.folder_id, workspace.id, null, userId, id); await moveFolderTransfer.run(transferId); });
  return { id, type: "folder" };
}

// deleteInboxTransfer: thử dòng file, rồi thư mục; không được → lỗi
export async function deleteInboxTransfer(userId: string, transferId: string): Promise<void> {
  if ((await deleteFileTransfer.run(transferId, userId)).changes > 0) return;
  if ((await deleteFolderTransfer.run(transferId, userId)).changes > 0) return;
  throw new Error("Received item not found.");
}

// collectFolderIds: Map cha → con, đệ quy gom id cả cây
function collectFolderIds(rootId: string, folders: FolderRow[]): string[] {
  const children = new Map<string | null, FolderRow[]>();
  folders.forEach((folder) => children.set(folder.parent_folder_id, [...(children.get(folder.parent_folder_id) ?? []), folder]));
  const ids: string[] = [];
  const visit = (id: string) => { ids.push(id); (children.get(id) ?? []).forEach((child) => visit(child.id)); };
  visit(rootId);
  return ids;
}

// getFilesInFolders: file chưa xoá của người gửi trong các thư mục đó
async function getFilesInFolders(folderIds: string[], userId: string): Promise<FileRow[]> {
  if (!folderIds.length) return [];
  return db.all<FileRow>("SELECT * FROM files WHERE folder_id = ANY(?::text[]) AND created_by = ? AND deleted_at IS NULL", folderIds, userId);
}

// cloneFolder: thư mục gốc còn không
// Dùng thư mục cùng tên ở đích, chưa có thì tạo
// Chép dòng mọi file bên trong; gọi lại cho từng thư mục con
async function cloneFolder(sourceFolderId: string, workspaceId: string, parentFolderId: string | null, userId: string, forcedId?: string): Promise<string> {
  const folder = await sourceFolder.get<FolderRow>(sourceFolderId);
  if (!folder) throw new Error("Received folder is no longer available.");
  const existing = await targetFolder.get<{ id: string }>(workspaceId, parentFolderId, folder.name);
  const targetId = existing?.id ?? forcedId ?? randomUUID();
  if (!existing) await insertFolder.run(targetId, workspaceId, parentFolderId, folder.name, folder.visibility, userId);
  const files = await sourceFolderFiles.all<FileRow>(sourceFolderId);
  for (const file of files) await cloneFile.run(randomUUID(), workspaceId, targetId, file.name, file.file_type, file.mime_type, file.size_bytes, file.storage_path, file.visibility, userId);
  const children = await sourceFolderChildren.all<FolderRow>(sourceFolderId);
  for (const child of children) await cloneFolder(child.id, workspaceId, targetId, userId);
  return targetId;
}
