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
const findTrashItemStatement = db.prepare("SELECT * FROM trash_items WHERE id = ?");
const insertTrashItemStatement = db.prepare(`
  INSERT INTO trash_items (id, workspace_id, item_type, item_id, deleted_by, auto_delete_at)
  VALUES (@id, @workspaceId, @itemType, @itemId, @deletedBy, now() + interval '30 days')
  ON CONFLICT DO NOTHING
`);
const deleteTrashItemStatement = db.prepare("DELETE FROM trash_items WHERE id = ?");
const restoreFileStatement = db.prepare("UPDATE files SET deleted_at = NULL, updated_at = now() WHERE id = ?");
const restoreFolderStatement = db.prepare(`
  WITH RECURSIVE descendants(id) AS (
    SELECT id FROM folders WHERE id = ?
    UNION ALL
    SELECT folders.id FROM folders JOIN descendants ON folders.parent_folder_id = descendants.id
  )
  UPDATE folders SET deleted_at = NULL, updated_at = now() WHERE id IN (SELECT id FROM descendants)
`);
const restoreFolderFilesStatement = db.prepare(`
  WITH RECURSIVE descendants(id) AS (
    SELECT id FROM folders WHERE id = ?
    UNION ALL
    SELECT folders.id FROM folders JOIN descendants ON folders.parent_folder_id = descendants.id
  )
  UPDATE files SET deleted_at = NULL, updated_at = now() WHERE folder_id IN (SELECT id FROM descendants)
`);
const fileStorageStatement = db.prepare("SELECT storage_path FROM files WHERE id = ?");
const folderStorageStatement = db.prepare(`
  WITH RECURSIVE descendants(id) AS (
    SELECT id FROM folders WHERE id = ?
    UNION ALL
    SELECT folders.id FROM folders JOIN descendants ON folders.parent_folder_id = descendants.id
  )
  SELECT storage_path FROM files WHERE folder_id IN (SELECT id FROM descendants)
`);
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

export async function createTrashItem(workspaceId: string, itemType: "file" | "folder", itemId: string, deletedBy: string): Promise<void> {
  await insertTrashItemStatement.run({ id: randomUUID(), workspaceId, itemType, itemId, deletedBy });
}

export function findTrashItems(workspaceId: string): Promise<TrashItemRecord[]> {
  return findTrashItemsStatement.all<TrashItemRecord>(workspaceId, workspaceId, workspaceId, workspaceId);
}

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
