import { db } from "../db/database";
import type { CreateFileInput, FileRecord } from "../types/file";

const findFilesByWorkspaceStatement = db.prepare(`
  SELECT * FROM files
  WHERE workspace_id = ? AND deleted_at IS NULL
  ORDER BY
    CASE file_type
      WHEN 'docx' THEN 1
      WHEN 'xlsx' THEN 2
      WHEN 'pptx' THEN 3
      WHEN 'pdf' THEN 4
      WHEN 'png' THEN 5
      WHEN 'jpg' THEN 5
      WHEN 'md' THEN 6
      WHEN 'zip' THEN 7
      ELSE 8
    END,
    datetime(created_at) DESC,
    rowid DESC
`);
const insertFileStatement = db.prepare(`
  INSERT INTO files (
    id, workspace_id, folder_id, name, file_type, mime_type,
    size_bytes, sort_order, storage_path, visibility, created_by
  ) VALUES (
    @id, @workspaceId, @folderId, @name, @fileType, @mimeType,
    @sizeBytes, @sortOrder, @storagePath, 'private', @createdBy
  )
`);

export function findFilesByWorkspace(workspaceId: string): FileRecord[] {
  return findFilesByWorkspaceStatement.all(workspaceId) as FileRecord[];
}

export function createFile(input: CreateFileInput): FileRecord {
  insertFileStatement.run(input);
  return db.prepare("SELECT * FROM files WHERE id = ?").get(input.id) as FileRecord;
}

const findFileByIdStatement = db.prepare("SELECT * FROM files WHERE id = ? AND deleted_at IS NULL");
const renameFileStatement = db.prepare(`
  UPDATE files
  SET name = ?, updated_at = CURRENT_TIMESTAMP
  WHERE id = ? AND deleted_at IS NULL
`);
const updateFileVisibilityStatement = db.prepare(`
  UPDATE files
  SET visibility = ?, updated_at = CURRENT_TIMESTAMP
  WHERE id = ? AND deleted_at IS NULL
`);
const softDeleteFileStatement = db.prepare(`
  UPDATE files
  SET deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
  WHERE id = ? AND deleted_at IS NULL
`);
const updatePreviewPathStatement = db.prepare("UPDATE files SET preview_path = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?");
const moveFileStatement = db.prepare("UPDATE files SET folder_id = ?, sort_order = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND deleted_at IS NULL");
const placementStatement = db.prepare("SELECT MAX(sort_order) AS max_order, MIN(sort_order) AS min_order FROM files WHERE workspace_id = ? AND folder_id IS ? AND file_type = ? AND deleted_at IS NULL AND id != ?");

export function findFileById(fileId: string): FileRecord | undefined {
  return findFileByIdStatement.get(fileId) as FileRecord | undefined;
}

export function renameFile(fileId: string, name: string): FileRecord | undefined {
  renameFileStatement.run(name, fileId);
  return findFileById(fileId);
}

export function updateFileVisibility(fileId: string, visibility: "public" | "private"): FileRecord | undefined {
  updateFileVisibilityStatement.run(visibility, fileId);
  return findFileById(fileId);
}

export function softDeleteFile(fileId: string): boolean {
  return softDeleteFileStatement.run(fileId).changes > 0;
}

export function updatePreviewPath(fileId: string, previewPath: string): void {
  updatePreviewPathStatement.run(previewPath, fileId);
}

export function moveFile(file: FileRecord, folderId: string | null, placement: "top" | "bottom"): FileRecord | undefined {
  const row = placementStatement.get(file.workspace_id, folderId, file.file_type, file.id) as { max_order: number | null; min_order: number | null };
  const sortOrder = placement === "top" ? (row.max_order ?? 0) + 1 : (row.min_order ?? 0) - 1;
  moveFileStatement.run(folderId, sortOrder, file.id);
  return findFileById(file.id);
}
