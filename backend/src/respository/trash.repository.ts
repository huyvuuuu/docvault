// Một dòng thùng rác trả cho frontend: thêm tên, loại, đường dẫn
import { randomUUID } from "node:crypto";
import { db } from "../db/database";

export type TrashItemRecord = {
  id: string;
  workspace_id: string;
  item_type: "file" | "folder";
  item_id: string;
  deleted_at: string;
  name: string;
  file_type: string | null;
  relative_path: string;
};

// folder_paths: đệ quy từ thư mục gốc xuống, nối tên thành đường dẫn
// Phần file: trash_items nối files, đường dẫn = thư mục cha + tên
// Phần thư mục: trash_items nối folders
// Chỉ mục còn đang bị xoá; UNION ALL, mới xoá nhất trước
const findTrashItemsStatement = db.prepare(`
  WITH RECURSIVE folder_paths(id, parent_folder_id, path) AS (
    SELECT id, parent_folder_id, name
    FROM folders
    WHERE workspace_id = ? AND parent_folder_id IS NULL
    UNION ALL
    SELECT folders.id, folders.parent_folder_id, folder_paths.path || '/' || folders.name
    FROM folders JOIN folder_paths ON folders.parent_folder_id = folder_paths.id
    WHERE folders.workspace_id = ?
  )
  SELECT
    t.id,
    t.workspace_id,
    t.item_type,
    t.item_id,
    t.deleted_at,
    f.name,
    f.file_type,
    CASE
      WHEN folder_paths.path IS NULL THEN f.name
      ELSE folder_paths.path || '/' || f.name
    END AS relative_path
  FROM trash_items t JOIN files f ON t.item_type = 'file' AND f.id = t.item_id
  LEFT JOIN folder_paths ON folder_paths.id = f.folder_id
  WHERE t.workspace_id = ? AND f.deleted_at IS NOT NULL
  UNION ALL
  SELECT
    t.id,
    t.workspace_id,
    t.item_type,
    t.item_id,
    t.deleted_at,
    folders.name,
    NULL::text,
    COALESCE(folder_paths.path, folders.name) AS relative_path
  FROM trash_items t JOIN folders ON t.item_type = 'folder' AND folders.id = t.item_id
  LEFT JOIN folder_paths ON folder_paths.id = folders.id
  WHERE t.workspace_id = ? AND folders.deleted_at IS NOT NULL
  ORDER BY 5 DESC
`);
// SQL đọc một dòng thùng rác
const findTrashItemStatement = db.prepare("SELECT * FROM trash_items WHERE id = ?");
// SQL chèn dòng thùng rác, hạn now() + 30 ngày, trùng thì bỏ qua
const insertTrashItemStatement = db.prepare(`
  INSERT INTO trash_items (id, workspace_id, item_type, item_id, deleted_by, auto_delete_at)
  VALUES (@id, @workspaceId, @itemType, @itemId, @deletedBy, now() + interval '30 days')
  ON CONFLICT DO NOTHING
`);
// SQL xoá dòng thùng rác
const deleteTrashItemStatement = db.prepare("DELETE FROM trash_items WHERE id = ?");
// SQL khôi phục một file: deleted_at = NULL
const restoreFileStatement = db.prepare("UPDATE files SET deleted_at = NULL, updated_at = now() WHERE id = ?");
// SQL khôi phục thư mục: đệ quy xuống con cháu, deleted_at = NULL
const restoreFolderStatement = db.prepare(`
  WITH RECURSIVE descendants(id) AS (
    SELECT id FROM folders WHERE id = ?
    UNION ALL
    SELECT folders.id FROM folders JOIN descendants ON folders.parent_folder_id = descendants.id
  )
  UPDATE folders SET deleted_at = NULL, updated_at = now() WHERE id IN (SELECT id FROM descendants)
`);
// Cùng cây con, khôi phục mọi file bên trong
const restoreFolderFilesStatement = db.prepare(`
  WITH RECURSIVE descendants(id) AS (
    SELECT id FROM folders WHERE id = ?
    UNION ALL
    SELECT folders.id FROM folders JOIN descendants ON folders.parent_folder_id = descendants.id
  )
  UPDATE files SET deleted_at = NULL, updated_at = now() WHERE folder_id IN (SELECT id FROM descendants)
`);
// SQL lấy storage_path của một file, hoặc của mọi file trong cây con
const fileStorageStatement = db.prepare("SELECT storage_path FROM files WHERE id = ?");
const folderStorageStatement = db.prepare(`
  WITH RECURSIVE descendants(id) AS (
    SELECT id FROM folders WHERE id = ?
    UNION ALL
    SELECT folders.id FROM folders JOIN descendants ON folders.parent_folder_id = descendants.id
  )
  SELECT storage_path FROM files WHERE folder_id IN (SELECT id FROM descendants)
`);
// SQL xoá thật: một file; mọi file trong cây con; một thư mục (con cháu theo cascade)
const deleteFileStatement = db.prepare("DELETE FROM files WHERE id = ?");
const deleteFolderFilesStatement = db.prepare(`
  WITH RECURSIVE descendants(id) AS (
    SELECT id FROM folders WHERE id = ?
    UNION ALL
    SELECT folders.id FROM folders JOIN descendants ON folders.parent_folder_id = descendants.id
  )
  DELETE FROM files WHERE folder_id IN (SELECT id FROM descendants)
`);
const deleteFolderStatement = db.prepare("DELETE FROM folders WHERE id = ?");

// createTrashItem: chèn với id mới
export async function createTrashItem(workspaceId: string, itemType: "file" | "folder", itemId: string, deletedBy: string): Promise<void> {
  await insertTrashItemStatement.run({ id: randomUUID(), workspaceId, itemType, itemId, deletedBy });
}

// findTrashItems: truyền workspaceId vào cả 4 chỗ ? của câu SQL
export function findTrashItems(workspaceId: string): Promise<TrashItemRecord[]> {
  return findTrashItemsStatement.all<TrashItemRecord>(workspaceId, workspaceId, workspaceId, workspaceId);
}

// restoreTrashItem: đọc dòng; không có → undefined
// Transaction: file → khôi phục file; thư mục → khôi phục cây con và file
// Xoá dòng thùng rác
export async function restoreTrashItem(trashId: string): Promise<TrashItemRecord | undefined> {
  const item = await findTrashItemStatement.get<Omit<TrashItemRecord, "name" | "file_type">>(trashId);
  if (!item) return undefined;
  await db.transaction(async () => {
    if (item.item_type === "file") await restoreFileStatement.run(item.item_id);
    else { await restoreFolderStatement.run(item.item_id); await restoreFolderFilesStatement.run(item.item_id); }
    await deleteTrashItemStatement.run(item.id);
  });
  return { ...item, name: "", file_type: null, relative_path: "" };
}

// permanentlyDeleteTrashItem: đọc dòng
// Gom storage_path trước khi xoá
// Transaction: xoá file (hoặc file trong cây + thư mục), xoá dòng thùng rác
// Trả các path để service xoá trong kho
export async function permanentlyDeleteTrashItem(trashId: string): Promise<string[] | undefined> {
  const item = await findTrashItemStatement.get<Omit<TrashItemRecord, "name" | "file_type">>(trashId);
  if (!item) return undefined;
  const records = item.item_type === "file" ? [await fileStorageStatement.get<{ storage_path?: string }>(item.item_id)] : await folderStorageStatement.all<{ storage_path?: string }>(item.item_id);
  const paths = records.map((record) => record?.storage_path).filter((value): value is string => Boolean(value));
  await db.transaction(async () => {
    if (item.item_type === "file") await deleteFileStatement.run(item.item_id);
    else { await deleteFolderFilesStatement.run(item.item_id); await deleteFolderStatement.run(item.item_id); }
    await deleteTrashItemStatement.run(item.id);
  });
  return paths;
}
