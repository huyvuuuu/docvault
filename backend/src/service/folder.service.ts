// Lấy randomUUID, các hàm repository, kiểu dữ liệu
// Kiểu tham số: name và parentFolderId là unknown vì đến thẳng từ body, chưa kiểm tra
import { randomUUID } from "node:crypto";
import { createFolder, findChildFolder, findFolderById, findFoldersByWorkspace, moveFolder, renameFolder, softDeleteFolder, updateFolderVisibility, workspaceExists } from "../respository/folder.repository";
import type { FolderRecord } from "../types/folder";
import { createTrashItem } from "../respository/trash.repository";

type CreateFolderParams = {
  workspaceId: string;
  name: unknown;
  parentFolderId: unknown;
  userId: string;
};

// name không phải chuỗi hoặc toàn khoảng trắng → 400
// Không có workspace → 404
// parentFolderId rỗng → null (gốc); có thì phải tồn tại và thuộc đúng workspace, không → 400
export async function createWorkspaceFolder({ workspaceId, name, parentFolderId, userId }: CreateFolderParams): Promise<FolderRecord> {
  if (typeof name !== "string" || !name.trim()) {
    throw new FolderError(400, "Folder name is required.");
  }

  if (!(await workspaceExists(workspaceId))) {
    throw new FolderError(404, "Workspace not found.");
  }

  const cleanParentFolderId = typeof parentFolderId === "string" && parentFolderId ? parentFolderId : null;
  if (cleanParentFolderId) {
    const parentFolder = await findFolderById(cleanParentFolderId);
    if (!parentFolder || parentFolder.workspace_id !== workspaceId) {
      throw new FolderError(400, "Parent folder does not belong to this workspace.");
    }
  }

  // Gọi repository tạo thư mục: id mới do server sinh, tên đã trim, thư mục cha đã kiểm tra
  return createFolder({
    id: randomUUID(),
    workspaceId,
    parentFolderId: cleanParentFolderId,
    name: name.trim(),
    createdBy: userId,
  });
}

// ensureWorkspaceFolderPath: workspace phải tồn tại
// Có thư mục cha thì nó phải cùng workspace, không thì 400
// Đường dẫn rỗng → trả thư mục cha (hoặc null)
export async function ensureWorkspaceFolderPath({
  workspaceId,
  relativePath,
  parentFolderId,
  userId,
}: {
  workspaceId: string;
  relativePath: unknown;
  parentFolderId: unknown;
  userId: string;
}): Promise<FolderRecord | null> {
  if (!(await workspaceExists(workspaceId))) {
    throw new FolderError(404, "Workspace not found.");
  }

  const cleanParentFolderId = typeof parentFolderId === "string" && parentFolderId ? parentFolderId : null;
  if (cleanParentFolderId) {
    const parentFolder = await findFolderById(cleanParentFolderId);
    if (!parentFolder || parentFolder.workspace_id !== workspaceId) {
      throw new FolderError(400, "Parent folder does not belong to this workspace.");
    }
  }

  if (typeof relativePath !== "string" || !relativePath.trim()) {
    return cleanParentFolderId ? (await findFolderById(cleanParentFolderId)) ?? null : null;
  }

  // Đổi \ thành /, tách theo /, bỏ đoạn rỗng
  // Mỗi đoạn: findChildFolder cùng tên dưới cha hiện tại; chưa có thì createFolder
  // Đi xuống thư mục vừa tìm/tạo; trả thư mục cuối
  const segments = relativePath
    .replaceAll("\\", "/")
    .split("/")
    .map((segment) => segment.trim())
    .filter(Boolean);

  let currentParentId: string | null = cleanParentFolderId;
  let lastFolder: FolderRecord | null = null;

  for (const segment of segments) {
    const existing = await findChildFolder(workspaceId, currentParentId, segment);
    lastFolder = existing ?? await createFolder({
      id: randomUUID(),
      workspaceId,
      parentFolderId: currentParentId,
      name: segment,
      createdBy: userId,
    });
    currentParentId = lastFolder.id;
  }

  return lastFolder;
}

// Lớp lỗi FolderError: lỗi thường có thêm statusCode
export class FolderError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

// renameWorkspaceFolder: tên phải là chuỗi không rỗng, không thì 400
// renameFolder; không thấy → 404
export async function renameWorkspaceFolder(folderId: string, name: unknown): Promise<FolderRecord> {
  if (typeof name !== "string" || !name.trim()) {
    throw new FolderError(400, "Folder name is required.");
  }

  const folder = await renameFolder(folderId, name.trim());
  if (!folder) {
    throw new FolderError(404, "Folder not found.");
  }
  return folder;
}

// updateWorkspaceFolder: có name → đổi tên
export async function updateWorkspaceFolder(folderId: string, input: { name?: unknown; visibility?: unknown; parentFolderId?: unknown }): Promise<FolderRecord> {
  if (typeof input.name === "string") return renameWorkspaceFolder(folderId, input.name);
  // Có visibility hợp lệ → updateFolderVisibility; không thấy → 404
  if (input.visibility === "public" || input.visibility === "private") {
    const folder = await updateFolderVisibility(folderId, input.visibility);
    if (!folder) throw new FolderError(404, "Folder not found.");
    return folder;
  }
  // Có parentFolderId → di chuyển: đọc thư mục
  // Đích là chính nó → 400
  // Đích phải cùng workspace → 400
  // Đích nằm trong con cháu → 400 (chặn vòng lặp)
  // moveFolder
  if (input.parentFolderId === null || typeof input.parentFolderId === "string") {
    const folder = await findFolderById(folderId);
    if (!folder) throw new FolderError(404, "Folder not found.");

    const parentFolderId = typeof input.parentFolderId === "string" && input.parentFolderId ? input.parentFolderId : null;
    if (parentFolderId === folder.id) throw new FolderError(400, "A folder cannot be moved into itself.");

    if (parentFolderId) {
      const parent = await findFolderById(parentFolderId);
      if (!parent || parent.workspace_id !== folder.workspace_id) {
        throw new FolderError(400, "Destination folder does not belong to this workspace.");
      }

      const descendants = await collectDescendantFolderIds(folder.id, folder.workspace_id);
      if (descendants.has(parentFolderId)) {
        throw new FolderError(400, "A folder cannot be moved into one of its child folders.");
      }
    }

    const moved = await moveFolder(folder.id, parentFolderId);
    if (!moved) throw new FolderError(404, "Folder not found.");
    return moved;
  }
  // Không có trường nào hợp lệ → 400
  throw new FolderError(400, "Provide a folder name, visibility, or parent folder.");
}

// deleteWorkspaceFolder: softDeleteFolder; không được → 404
// createTrashItem kiểu folder
export async function deleteWorkspaceFolder(folderId: string, userId: string): Promise<void> {
  const folder = await findFolderById(folderId);
  if (!folder || !(await softDeleteFolder(folderId))) throw new FolderError(404, "Folder not found.");
  await createTrashItem(folder.workspace_id, "folder", folder.id, userId);
}

// collectDescendantFolderIds: đọc mọi thư mục của workspace
// Map cha → danh sách con
// visit đệ quy từ thư mục gốc, gom id con cháu vào Set
async function collectDescendantFolderIds(folderId: string, workspaceId: string): Promise<Set<string>> {
  const folders = await findFoldersByWorkspace(workspaceId);
  const children = new Map<string | null, FolderRecord[]>();
  folders.forEach((folder) => {
    children.set(folder.parent_folder_id, [...(children.get(folder.parent_folder_id) ?? []), folder]);
  });

  const ids = new Set<string>();
  const visit = (id: string) => {
    (children.get(id) ?? []).forEach((child) => {
      ids.add(child.id);
      visit(child.id);
    });
  };
  visit(folderId);
  return ids;
}
