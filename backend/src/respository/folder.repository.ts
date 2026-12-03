import { db } from "../db/database";
import type { CreateFolderInput, FolderRecord } from "../types/folder";

const findWorkspaceStatement = db.prepare("SELECT id FROM workspaces WHERE id = ?");
const findFolderStatement = db.prepare("SELECT * FROM folders WHERE id = ? AND deleted_at IS NULL");
const insertFolderStatement = db.prepare(`
  INSERT INTO folders (id, workspace_id, parent_folder_id, name, visibility, created_by)
  VALUES (@id, @workspaceId, @parentFolderId, @name, 'private', @createdBy)
`);
const findFolderByIdStatement = db.prepare("SELECT * FROM folders WHERE id = ?");
const findFoldersByWorkspaceStatement = db.prepare(`
  SELECT folders.*, EXISTS (
    SELECT 1 FROM folder_links l WHERE l.folder_id = folders.id AND l.access = 'anyone' AND (l.expires_at IS NULL OR l.expires_at > now())
  ) AS link_on
  FROM folders
  WHERE workspace_id = ? AND deleted_at IS NULL
  ORDER BY created_at DESC, seq DESC
`);
const findChildFolderStatement = db.prepare(`
  SELECT * FROM folders
  WHERE workspace_id = ?
    AND parent_folder_id IS NOT DISTINCT FROM ?
    AND name = ?
    AND deleted_at IS NULL
  LIMIT 1
`);
const renameFolderStatement = db.prepare(`
  UPDATE folders
  SET name = ?, updated_at = now()
  WHERE id = ? AND deleted_at IS NULL
`);
const updateFolderVisibilityStatement = db.prepare(`
  UPDATE folders
  SET visibility = ?, updated_at = now()
  WHERE id = ? AND deleted_at IS NULL
`);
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
const moveFolderStatement = db.prepare(`
  UPDATE folders
  SET parent_folder_id = ?, updated_at = now()
  WHERE id = ? AND deleted_at IS NULL
`);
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

export async function workspaceExists(workspaceId: string): Promise<boolean> {
  return Boolean(await findWorkspaceStatement.get(workspaceId));
}

export const findFolderById = (folderId: string) => findFolderStatement.get<FolderRecord>(folderId);

export async function createFolder(input: CreateFolderInput & { id: string }): Promise<FolderRecord> {
  await insertFolderStatement.run(input);
  return (await findFolderByIdStatement.get<FolderRecord>(input.id))!;
}

export const findFoldersByWorkspace = (workspaceId: string) => findFoldersByWorkspaceStatement.all<FolderRecord>(workspaceId);

export const findChildFolder = (workspaceId: string, parentFolderId: string | null, name: string) => findChildFolderStatement.get<FolderRecord>(workspaceId, parentFolderId, name);

export async function renameFolder(folderId: string, name: string): Promise<FolderRecord | undefined> {
  await renameFolderStatement.run(name, folderId);
  return findFolderById(folderId);
}

export async function updateFolderVisibility(folderId: string, visibility: "public" | "private"): Promise<FolderRecord | undefined> {
  await updateFolderVisibilityStatement.run(visibility, folderId);
  return findFolderById(folderId);
}

export async function publishFolderAncestors(folderId: string): Promise<void> {
  await publishAncestorFoldersStatement.run(folderId);
}

export async function moveFolder(folderId: string, parentFolderId: string | null): Promise<FolderRecord | undefined> {
  await moveFolderStatement.run(parentFolderId, folderId);
  return findFolderById(folderId);
}

export async function softDeleteFolder(folderId: string): Promise<boolean> {
  const folder = await findFolderById(folderId);
  if (!folder) return false;
  await db.transaction(async () => {
    await softDeleteFolderFilesStatement.run(folderId);
    await softDeleteFolderStatement.run(folderId);
  });
  return true;
}
