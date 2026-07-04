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
  SELECT * FROM folders
  WHERE workspace_id = ? AND deleted_at IS NULL
  ORDER BY datetime(created_at) DESC, rowid DESC
`);
const findChildFolderStatement = db.prepare(`
  SELECT * FROM folders
  WHERE workspace_id = ?
    AND parent_folder_id IS ?
    AND name = ?
    AND deleted_at IS NULL
  LIMIT 1
`);
const renameFolderStatement = db.prepare(`
  UPDATE folders
  SET name = ?, updated_at = CURRENT_TIMESTAMP
  WHERE id = ? AND deleted_at IS NULL
`);
const updateFolderVisibilityStatement = db.prepare(`
  UPDATE folders
  SET visibility = ?, updated_at = CURRENT_TIMESTAMP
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
  SET visibility = 'public', updated_at = CURRENT_TIMESTAMP
  WHERE id IN (SELECT id FROM ancestors)
`);
const moveFolderStatement = db.prepare(`
  UPDATE folders
  SET parent_folder_id = ?, updated_at = CURRENT_TIMESTAMP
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
  SET deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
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
  SET deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
  WHERE folder_id IN (SELECT id FROM descendants) AND deleted_at IS NULL
`);

export function workspaceExists(workspaceId: string): boolean {
  return Boolean(findWorkspaceStatement.get(workspaceId));
}

export function findFolderById(folderId: string): FolderRecord | undefined {
  return findFolderStatement.get(folderId) as FolderRecord | undefined;
}

export function createFolder(input: CreateFolderInput & { id: string }): FolderRecord {
  insertFolderStatement.run(input);
  return findFolderByIdStatement.get(input.id) as FolderRecord;
}

export function findFoldersByWorkspace(workspaceId: string): FolderRecord[] {
  return findFoldersByWorkspaceStatement.all(workspaceId) as FolderRecord[];
}

export function findChildFolder(workspaceId: string, parentFolderId: string | null, name: string): FolderRecord | undefined {
  return findChildFolderStatement.get(workspaceId, parentFolderId, name) as FolderRecord | undefined;
}

export function renameFolder(folderId: string, name: string): FolderRecord | undefined {
  renameFolderStatement.run(name, folderId);
  return findFolderById(folderId);
}

export function updateFolderVisibility(folderId: string, visibility: "public" | "private"): FolderRecord | undefined {
  updateFolderVisibilityStatement.run(visibility, folderId);
  return findFolderById(folderId);
}

export function publishFolderAncestors(folderId: string): void {
  publishAncestorFoldersStatement.run(folderId);
}

export function moveFolder(folderId: string, parentFolderId: string | null): FolderRecord | undefined {
  moveFolderStatement.run(parentFolderId, folderId);
  return findFolderById(folderId);
}

export function softDeleteFolder(folderId: string): boolean {
  const folder = findFolderById(folderId);
  if (!folder) return false;
  const deleteTree = db.transaction(() => {
    softDeleteFolderFilesStatement.run(folderId);
    softDeleteFolderStatement.run(folderId);
  });
  deleteTree();
  return true;
}
