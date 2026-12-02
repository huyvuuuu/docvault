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

  return createFolder({
    id: randomUUID(),
    workspaceId,
    parentFolderId: cleanParentFolderId,
    name: name.trim(),
    createdBy: userId,
  });
}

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

export class FolderError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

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

export async function updateWorkspaceFolder(folderId: string, input: { name?: unknown; visibility?: unknown; parentFolderId?: unknown }): Promise<FolderRecord> {
  if (typeof input.name === "string") return renameWorkspaceFolder(folderId, input.name);
  if (input.visibility === "public" || input.visibility === "private") {
    const folder = await updateFolderVisibility(folderId, input.visibility);
    if (!folder) throw new FolderError(404, "Folder not found.");
    return folder;
  }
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
  throw new FolderError(400, "Provide a folder name, visibility, or parent folder.");
}

export async function deleteWorkspaceFolder(folderId: string, userId: string): Promise<void> {
  const folder = await findFolderById(folderId);
  if (!folder || !(await softDeleteFolder(folderId))) throw new FolderError(404, "Folder not found.");
  await createTrashItem(folder.workspace_id, "folder", folder.id, userId);
}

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
