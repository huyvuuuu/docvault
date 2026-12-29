import { randomUUID } from "node:crypto";
import { db } from "../db/database";
import type { FileRecord } from "../types/file";
import type { FolderRecord } from "../types/folder";

// Kiểu: file, folder, hay bundle (nhiều mục chung một link); một dòng link
export type LinkKind = "file" | "folder" | "bundle";
export type LinkRecord = {
  item_id: string; token: string; access: "anyone" | "restricted"; allow_download: boolean;
  expires_at: string | null; open_count: number; last_opened_at: string | null; created_at: string;
};

// statements(bảng, cột khoá): sinh bộ câu SQL
// Theo mục, theo token, chèn (trùng thì bỏ), lưu cài đặt
// Thay token (đặt lại bộ đếm), cộng lượt mở
// Files, folders and bundles keep their links in three tables of the same shape.
function statements(table: "file_links" | "folder_links" | "bundle_links", key: "file_id" | "folder_id" | "bundle_id") {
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
// Ba bộ: cho file_links, folder_links và bundle_links
const tables = { file: statements("file_links", "file_id"), folder: statements("folder_links", "folder_id"), bundle: statements("bundle_links", "bundle_id") };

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

// SQL cho nhiều mục chung một link
// Tìm file, thư mục còn sống trong workspace theo danh sách id; tạo lần chọn (trùng thì bỏ); thêm các mục của nó
const selectWorkspaceFiles = db.prepare("SELECT id FROM files WHERE workspace_id = ? AND id = ANY(?) AND deleted_at IS NULL");
const selectWorkspaceFolders = db.prepare("SELECT id FROM folders WHERE workspace_id = ? AND id = ANY(?) AND deleted_at IS NULL");
const insertBundle = db.prepare("INSERT INTO link_bundles (id, workspace_id, item_key) VALUES (?, ?, ?) ON CONFLICT (workspace_id, item_key) DO NOTHING");
const selectBundleByKey = db.prepare("SELECT id FROM link_bundles WHERE workspace_id = ? AND item_key = ?");
const selectBundle = db.prepare("SELECT id, workspace_id FROM link_bundles WHERE id = ?");
const insertBundleItems = db.prepare(`
  INSERT INTO link_bundle_items (bundle_id, file_id, folder_id)
  SELECT @bundleId, id, NULL FROM unnest(@fileIds::text[]) AS f(id)
  UNION ALL
  SELECT @bundleId, NULL, id FROM unnest(@folderIds::text[]) AS d(id)
`);
// Các mục còn sống của một lần chọn
const selectBundleFiles = db.prepare("SELECT f.* FROM link_bundle_items i JOIN files f ON f.id = i.file_id WHERE i.bundle_id = ? AND f.deleted_at IS NULL ORDER BY f.name");
const selectBundleFolders = db.prepare("SELECT f.* FROM link_bundle_items i JOIN folders f ON f.id = i.folder_id WHERE i.bundle_id = ? AND f.deleted_at IS NULL ORDER BY f.name");
// Các link chung đang mở cho mọi người có chứa đúng file hoặc thư mục này
const selectOpenBundles = db.prepare(`
  SELECT i.bundle_id AS id, (SELECT count(*)::int FROM link_bundle_items x WHERE x.bundle_id = i.bundle_id) AS item_count
  FROM link_bundle_items i JOIN bundle_links l ON l.bundle_id = i.bundle_id
  WHERE (i.file_id = @itemId OR i.folder_id = @itemId) AND l.access = 'anyone' AND (l.expires_at IS NULL OR l.expires_at > now())
  ORDER BY l.created_at DESC
`);

// findWorkspaceItems: chia danh sách id thành file và thư mục có thật trong workspace
export async function findWorkspaceItems(workspaceId: string, itemIds: string[]): Promise<{ fileIds: string[]; folderIds: string[] }> {
  const [files, folders] = await Promise.all([
    selectWorkspaceFiles.all<{ id: string }>(workspaceId, itemIds), selectWorkspaceFolders.all<{ id: string }>(workspaceId, itemIds),
  ]);
  return { fileIds: files.map((file) => file.id), folderIds: folders.map((folder) => folder.id) };
}
// ensureBundle: đã chọn đúng các mục này trước đây thì trả lần chọn cũ, chưa thì tạo mới
export async function ensureBundle(workspaceId: string, itemKey: string, fileIds: string[], folderIds: string[]): Promise<string> {
  return db.transaction(async () => {
    const id = randomUUID();
    if ((await insertBundle.run(id, workspaceId, itemKey)).changes > 0) {
      await insertBundleItems.run({ bundleId: id, fileIds, folderIds });
      return id;
    }
    return (await selectBundleByKey.get<{ id: string }>(workspaceId, itemKey))!.id;
  });
}
export const findBundle = (bundleId: string) => selectBundle.get<{ id: string; workspace_id: string }>(bundleId);
export const listOpenBundles = (itemId: string) => selectOpenBundles.all<{ id: string; item_count: number }>({ itemId });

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
  | { kind: "folder"; link: LinkRecord; folder: FolderRecord; workspaceId: string; ownerName: string }
  | { kind: "bundle"; link: LinkRecord; files: FileRecord[]; folders: FolderRecord[]; workspaceId: string; ownerName: string };

// findLinkByToken: thử bảng file; mục đã xoá → null
// Rồi thử bảng thư mục, rồi bảng nhiều mục; không có, hoặc mọi mục đã xoá → null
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
  const bundleLink = await tables.bundle.byToken.get<LinkRecord>(token);
  if (bundleLink) {
    const [bundle, files, folders] = await Promise.all([
      findBundle(bundleLink.item_id), selectBundleFiles.all<FileRecord>(bundleLink.item_id), selectBundleFolders.all<FolderRecord>(bundleLink.item_id),
    ]);
    if (!bundle || !(files.length + folders.length)) return null;
    return { kind: "bundle", link: bundleLink, files, folders, workspaceId: bundle.workspace_id, ownerName: await ownerName(bundle.workspace_id) };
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
