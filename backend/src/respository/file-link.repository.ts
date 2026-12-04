import { db } from "../db/database";
import type { FileRecord } from "../types/file";
import type { FolderRecord } from "../types/folder";

// Kiểu: file hay folder; một dòng link
export type LinkKind = "file" | "folder";
export type LinkRecord = {
  item_id: string; token: string; access: "anyone" | "restricted"; allow_download: boolean;
  expires_at: string | null; open_count: number; last_opened_at: string | null; created_at: string;
};

// statements(bảng, cột khoá): sinh bộ câu SQL
// Theo mục, theo token, chèn (trùng thì bỏ), lưu cài đặt
// Thay token (đặt lại bộ đếm), cộng lượt mở
// Files and folders keep their links in two tables of the same shape.
function statements(table: "file_links" | "folder_links", key: "file_id" | "folder_id") {
  const columns = `${key} AS item_id, token, access, allow_download, expires_at, open_count, last_opened_at, created_at`;
  return {
    byItem: db.prepare(`SELECT ${columns} FROM ${table} WHERE ${key} = ?`),
    byToken: db.prepare(`SELECT ${columns} FROM ${table} WHERE token = ?`),
    insert: db.prepare(`INSERT INTO ${table} (${key}, token) VALUES (?, ?) ON CONFLICT (${key}) DO NOTHING`),
    settings: db.prepare(`UPDATE ${table} SET access = @access, allow_download = @allowDownload, expires_at = @expiresAt WHERE ${key} = @itemId`),
    token: db.prepare(`UPDATE ${table} SET token = ?, open_count = 0, last_opened_at = NULL, created_at = now() WHERE ${key} = ?`),
    open: db.prepare(`UPDATE ${table} SET open_count = open_count + 1, last_opened_at = now() WHERE ${key} = ?`),
  };
}
// Hai bộ: cho file_links và folder_links
const tables = { file: statements("file_links", "file_id"), folder: statements("folder_links", "folder_id") };

// SQL: file chưa xoá, thư mục chưa xoá, tên chủ workspace
const selectFile = db.prepare("SELECT * FROM files WHERE id = ? AND deleted_at IS NULL");
const selectFolder = db.prepare("SELECT * FROM folders WHERE id = ? AND deleted_at IS NULL");
const selectOwnerName = db.prepare("SELECT u.name FROM workspaces w JOIN users u ON u.id = w.owner_id WHERE w.id = ?");
// SQL đệ quy: thư mục và mọi con cháu chưa xoá
// Every live folder and file below a folder (the folder itself included).
const selectSubtreeFolders = db.prepare(`
  WITH RECURSIVE tree AS (
    SELECT * FROM folders WHERE id = ? AND deleted_at IS NULL
    UNION ALL
    SELECT f.* FROM folders f JOIN tree t ON f.parent_folder_id = t.id WHERE f.deleted_at IS NULL
  )
  SELECT * FROM tree
`);
// SQL: file chưa xoá trong danh sách thư mục
const selectFilesIn = db.prepare("SELECT * FROM files WHERE folder_id = ANY(?) AND deleted_at IS NULL ORDER BY name");

// findLink: link của một mục
export const findLink = (kind: LinkKind, itemId: string) => tables[kind].byItem.get<LinkRecord>(itemId);
// ensureLink: chèn nếu chưa có, rồi đọc
export async function ensureLink(kind: LinkKind, itemId: string, token: string): Promise<LinkRecord> {
  await tables[kind].insert.run(itemId, token);
  return (await findLink(kind, itemId))!;
}
// saveLinkSettings
export async function saveLinkSettings(kind: LinkKind, itemId: string, access: string, allowDownload: boolean, expiresAt: string | null): Promise<void> {
  await tables[kind].settings.run({ itemId, access, allowDownload, expiresAt });
}
// replaceLinkToken
export async function replaceLinkToken(kind: LinkKind, itemId: string, token: string): Promise<void> { await tables[kind].token.run(token, itemId); }
// recordLinkOpen
export async function recordLinkOpen(kind: LinkKind, itemId: string): Promise<void> { await tables[kind].open.run(itemId); }

// FoundLink: link + mục + workspace + tên chủ
export type FoundLink =
  | { kind: "file"; link: LinkRecord; file: FileRecord; workspaceId: string; ownerName: string }
  | { kind: "folder"; link: LinkRecord; folder: FolderRecord; workspaceId: string; ownerName: string };

// findLinkByToken: thử bảng file; mục đã xoá → null
// Rồi thử bảng thư mục; không có → null
export async function findLinkByToken(token: string): Promise<FoundLink | null> {
  const fileLink = await tables.file.byToken.get<LinkRecord>(token);
  if (fileLink) {
    const file = await selectFile.get<FileRecord>(fileLink.item_id);
    if (!file) return null;
    return { kind: "file", link: fileLink, file, workspaceId: file.workspace_id, ownerName: await ownerName(file.workspace_id) };
  }
  const folderLink = await tables.folder.byToken.get<LinkRecord>(token);
  if (folderLink) {
    const folder = await selectFolder.get<FolderRecord>(folderLink.item_id);
    if (!folder) return null;
    return { kind: "folder", link: folderLink, folder, workspaceId: folder.workspace_id, ownerName: await ownerName(folder.workspace_id) };
  }
  return null;
}
// ownerName: tên chủ workspace
async function ownerName(workspaceId: string): Promise<string> {
  return (await selectOwnerName.get<{ name: string }>(workspaceId))?.name ?? "";
}

// listFolderContents: cả cây con, rồi mọi file trong đó
export async function listFolderContents(folderId: string): Promise<{ folders: FolderRecord[]; files: FileRecord[] }> {
  const folders = await selectSubtreeFolders.all<FolderRecord>(folderId);
  const files = folders.length ? await selectFilesIn.all<FileRecord>(folders.map((folder) => folder.id)) : [];
  return { folders, files };
}
