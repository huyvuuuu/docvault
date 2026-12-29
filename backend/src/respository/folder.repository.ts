// Lấy db và các kiểu dữ liệu
import { db } from "../db/database";
import type { CreateFolderInput, FolderRecord } from "../types/folder";

// Câu SQL: workspace có tồn tại không; lấy thư mục chưa xoá theo id
// Câu SQL thêm thư mục, giá trị theo @tên, visibility luôn 'private'
// Câu SQL lấy thư mục theo id (kể cả đã xoá)
const findWorkspaceStatement = db.prepare("SELECT id FROM workspaces WHERE id = ?");
const findFolderStatement = db.prepare("SELECT * FROM folders WHERE id = ? AND deleted_at IS NULL");
const insertFolderStatement = db.prepare(`
  INSERT INTO folders (id, workspace_id, parent_folder_id, name, visibility, created_by)
  VALUES (@id, @workspaceId, @parentFolderId, @name, 'private', @createdBy)
`);
const findFolderByIdStatement = db.prepare("SELECT * FROM folders WHERE id = ?");
// Câu SQL lấy mọi thư mục của workspace, chưa xoá, kèm link_on
// Mới nhất trước, trùng thời gian thì theo seq
const findFoldersByWorkspaceStatement = db.prepare(`
  SELECT folders.*, EXISTS (
    SELECT 1 FROM folder_links l WHERE l.folder_id = folders.id AND l.access = 'anyone' AND (l.expires_at IS NULL OR l.expires_at > now())
  ) OR EXISTS (
    SELECT 1 FROM link_bundle_items i JOIN bundle_links l ON l.bundle_id = i.bundle_id
    WHERE i.folder_id = folders.id AND l.access = 'anyone' AND (l.expires_at IS NULL OR l.expires_at > now())
  ) AS link_on
  FROM folders
  WHERE workspace_id = ? AND deleted_at IS NULL
  ORDER BY created_at DESC, seq DESC
`);
// Câu SQL tìm thư mục con theo tên trong workspace, chưa xoá, lấy một
// IS NOT DISTINCT FROM: so được cả khi cha là NULL (ở gốc); dấu = thì không
const findChildFolderStatement = db.prepare(`
  SELECT * FROM folders
  WHERE workspace_id = ?
    AND parent_folder_id IS NOT DISTINCT FROM ?
    AND name = ?
    AND deleted_at IS NULL
  LIMIT 1
`);
// SQL đổi tên thư mục chưa xoá
const renameFolderStatement = db.prepare(`
  UPDATE folders
  SET name = ?, updated_at = now()
  WHERE id = ? AND deleted_at IS NULL
`);
// SQL đổi visibility của thư mục chưa xoá
const updateFolderVisibilityStatement = db.prepare(`
  UPDATE folders
  SET visibility = ?, updated_at = now()
  WHERE id = ? AND deleted_at IS NULL
`);
// SQL đệ quy đi ngược lên: bắt đầu từ thư mục đã cho
// Mỗi vòng nối thêm thư mục cha (ancestors.parent_folder_id = folders.id)
// Đặt public cho tất cả thư mục tìm được
const publishAncestorFoldersStatement = db.prepare(`
  WITH RECURSIVE ancestors(id, parent_folder_id) AS (
    SELECT id, parent_folder_id
    FROM folders
    WHERE id = ? AND deleted_at IS NULL
    UNION ALL
    SELECT folders.id, folders.parent_folder_id
    FROM folders
    JOIN ancestors ON ancestors.parent_folder_id = folders.id
    WHERE folders.deleted_at IS NULL
  )
  UPDATE folders
  SET visibility = 'public', updated_at = now()
  WHERE id IN (SELECT id FROM ancestors)
`);
// SQL chuyển thư mục: đổi parent_folder_id
const moveFolderStatement = db.prepare(`
  UPDATE folders
  SET parent_folder_id = ?, updated_at = now()
  WHERE id = ? AND deleted_at IS NULL
`);
// SQL đệ quy đi xuống: thư mục và mọi con cháu chưa xoá
// Đặt deleted_at cho tất cả
const softDeleteFolderStatement = db.prepare(`
  WITH RECURSIVE descendants(id) AS (
    SELECT id FROM folders WHERE id = ? AND deleted_at IS NULL
    UNION ALL
    SELECT folders.id FROM folders JOIN descendants ON folders.parent_folder_id = descendants.id
    WHERE folders.deleted_at IS NULL
  )
  UPDATE folders
  SET deleted_at = now(), updated_at = now()
  WHERE id IN (SELECT id FROM descendants)
`);
// Cùng cây con đó, đặt deleted_at cho mọi file bên trong
const softDeleteFolderFilesStatement = db.prepare(`
  WITH RECURSIVE descendants(id) AS (
    SELECT id FROM folders WHERE id = ? AND deleted_at IS NULL
    UNION ALL
    SELECT folders.id FROM folders JOIN descendants ON folders.parent_folder_id = descendants.id
    WHERE folders.deleted_at IS NULL
  )
  UPDATE files
  SET deleted_at = now(), updated_at = now()
  WHERE folder_id IN (SELECT id FROM descendants) AND deleted_at IS NULL
`);

// workspaceExists: chạy câu, có dòng → true
// findFolderById: lấy thư mục chưa xoá
// createFolder: chạy INSERT rồi đọc lại dòng vừa thêm
export async function workspaceExists(workspaceId: string): Promise<boolean> {
  return Boolean(await findWorkspaceStatement.get(workspaceId));
}

export const findFolderById = (folderId: string) => findFolderStatement.get<FolderRecord>(folderId);

export async function createFolder(input: CreateFolderInput & { id: string }): Promise<FolderRecord> {
  await insertFolderStatement.run(input);
  return (await findFolderByIdStatement.get<FolderRecord>(input.id))!;
}

// findFoldersByWorkspace: chạy câu lấy mọi thư mục
export const findFoldersByWorkspace = (workspaceId: string) => findFoldersByWorkspaceStatement.all<FolderRecord>(workspaceId);

// findChildFolder: chạy câu tìm thư mục con
export const findChildFolder = (workspaceId: string, parentFolderId: string | null, name: string) => findChildFolderStatement.get<FolderRecord>(workspaceId, parentFolderId, name);

// renameFolder: UPDATE rồi đọc lại
export async function renameFolder(folderId: string, name: string): Promise<FolderRecord | undefined> {
  await renameFolderStatement.run(name, folderId);
  return findFolderById(folderId);
}

// updateFolderVisibility: UPDATE rồi đọc lại
export async function updateFolderVisibility(folderId: string, visibility: "public" | "private"): Promise<FolderRecord | undefined> {
  await updateFolderVisibilityStatement.run(visibility, folderId);
  return findFolderById(folderId);
}

// publishFolderAncestors: chạy câu đệ quy đi lên
export async function publishFolderAncestors(folderId: string): Promise<void> {
  await publishAncestorFoldersStatement.run(folderId);
}

// moveFolder: UPDATE rồi đọc lại
export async function moveFolder(folderId: string, parentFolderId: string | null): Promise<FolderRecord | undefined> {
  await moveFolderStatement.run(parentFolderId, folderId);
  return findFolderById(folderId);
}

// softDeleteFolder: không có → false
// Transaction: xoá mềm file trong cây con, rồi các thư mục
export async function softDeleteFolder(folderId: string): Promise<boolean> {
  const folder = await findFolderById(folderId);
  if (!folder) return false;
  await db.transaction(async () => {
    await softDeleteFolderFilesStatement.run(folderId);
    await softDeleteFolderStatement.run(folderId);
  });
  return true;
}
