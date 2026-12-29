// Lấy db và các kiểu dữ liệu
import { db } from "../db/database";
import type { CreateFileInput, FileRecord } from "../types/file";

// Câu SQL lấy mọi file của workspace, chưa xoá
// Thêm cột link_on: có link công khai còn hạn không
// Sắp theo loại file (docx, xlsx, pptx, pdf…), rồi mới nhất trước, trùng thì theo seq
const findFilesByWorkspaceStatement = db.prepare(`
  SELECT files.*, EXISTS (
    SELECT 1 FROM file_links l WHERE l.file_id = files.id AND l.access = 'anyone' AND (l.expires_at IS NULL OR l.expires_at > now())
  ) OR EXISTS (
    SELECT 1 FROM link_bundle_items i JOIN bundle_links l ON l.bundle_id = i.bundle_id
    WHERE i.file_id = files.id AND l.access = 'anyone' AND (l.expires_at IS NULL OR l.expires_at > now())
  ) AS link_on
  FROM files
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
    created_at DESC,
    seq DESC
`);
// Câu SQL thêm một file, giá trị lấy theo @tên; visibility luôn 'private'
// Câu SQL lấy file theo id
const insertFileStatement = db.prepare(`
  INSERT INTO files (
    id, workspace_id, folder_id, name, file_type, mime_type,
    size_bytes, sort_order, storage_path, visibility, created_by
  ) VALUES (
    @id, @workspaceId, @folderId, @name, @fileType, @mimeType,
    @sizeBytes, @sortOrder, @storagePath, 'private', @createdBy
  )
`);
const selectFileStatement = db.prepare("SELECT * FROM files WHERE id = ?");
// Câu SQL lấy file theo id, chưa xoá
const findFileByIdStatement = db.prepare("SELECT * FROM files WHERE id = ? AND deleted_at IS NULL");
// SQL đổi tên file chưa xoá, cập nhật updated_at
const renameFileStatement = db.prepare(`
  UPDATE files
  SET name = ?, updated_at = now()
  WHERE id = ? AND deleted_at IS NULL
`);
// SQL đổi visibility của file chưa xoá
const updateFileVisibilityStatement = db.prepare(`
  UPDATE files
  SET visibility = ?, updated_at = now()
  WHERE id = ? AND deleted_at IS NULL
`);
// SQL xoá mềm: đặt deleted_at = now() cho file chưa xoá
const softDeleteFileStatement = db.prepare(`
  UPDATE files
  SET deleted_at = now(), updated_at = now()
  WHERE id = ? AND deleted_at IS NULL
`);
// SQL chuyển file: đổi folder_id và sort_order
const moveFileStatement = db.prepare("UPDATE files SET folder_id = ?, sort_order = ?, updated_at = now() WHERE id = ? AND deleted_at IS NULL");
// SQL hỏi MAX/MIN sort_order của file cùng workspace, cùng thư mục (kể cả NULL), cùng loại, trừ chính nó
const placementStatement = db.prepare("SELECT MAX(sort_order) AS max_order, MIN(sort_order) AS min_order FROM files WHERE workspace_id = ? AND folder_id IS NOT DISTINCT FROM ? AND file_type = ? AND deleted_at IS NULL AND id != ?");
// SQL đếm số dòng files dùng một storage_path
const countByStorageStatement = db.prepare("SELECT COUNT(*) AS count FROM files WHERE storage_path = ?");

// findFilesByWorkspace: chạy câu lấy mọi file
export const findFilesByWorkspace = (workspaceId: string) => findFilesByWorkspaceStatement.all<FileRecord>(workspaceId);

// createFile: chạy INSERT, rồi đọc lại dòng vừa thêm (có created_at, seq do database điền) và trả về
export async function createFile(input: CreateFileInput): Promise<FileRecord> {
  await insertFileStatement.run(input);
  return (await selectFileStatement.get<FileRecord>(input.id))!;
}

// findFileById: chạy câu trên
export const findFileById = (fileId: string) => findFileByIdStatement.get<FileRecord>(fileId);

// renameFile: chạy UPDATE rồi đọc lại file
export async function renameFile(fileId: string, name: string): Promise<FileRecord | undefined> {
  await renameFileStatement.run(name, fileId);
  return findFileById(fileId);
}

// updateFileVisibility: chạy UPDATE rồi đọc lại
export async function updateFileVisibility(fileId: string, visibility: "public" | "private"): Promise<FileRecord | undefined> {
  await updateFileVisibilityStatement.run(visibility, fileId);
  return findFileById(fileId);
}

// softDeleteFile: true nếu có dòng bị đổi
export async function softDeleteFile(fileId: string): Promise<boolean> {
  return (await softDeleteFileStatement.run(fileId)).changes > 0;
}

// moveFile: lấy MAX/MIN, top → MAX + 1, bottom → MIN − 1
// UPDATE folder_id và sort_order, đọc lại
export async function moveFile(file: FileRecord, folderId: string | null, placement: "top" | "bottom"): Promise<FileRecord | undefined> {
  const row = (await placementStatement.get<{ max_order: number | null; min_order: number | null }>(file.workspace_id, folderId, file.file_type, file.id))!;
  const sortOrder = placement === "top" ? (row.max_order ?? 0) + 1 : (row.min_order ?? 0) - 1;
  await moveFileStatement.run(folderId, sortOrder, file.id);
  return findFileById(file.id);
}

// isStorageKeyInUse: còn dòng files nào trỏ tới object này không
// Sent files are copies that share one stored object, so an object may be deleted only when nothing points at it.
export async function isStorageKeyInUse(storageKey: string): Promise<boolean> {
  return ((await countByStorageStatement.get<{ count: number }>(storageKey))?.count ?? 0) > 0;
}
