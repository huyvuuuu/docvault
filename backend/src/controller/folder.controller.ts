import type { Request, Response } from "express";
import { FolderError, createWorkspaceFolder, deleteWorkspaceFolder, ensureWorkspaceFolderPath, updateWorkspaceFolder } from "../service/folder.service";
import { getAuthenticatedUser } from "../middlewares/auth.middleware";
import { requireWorkspaceOwner } from "../service/permission.service";
import { findFolderById } from "../respository/folder.repository";

export async function createFolder(request: Request, response: Response): Promise<void> {
  try {
    const userId = getAuthenticatedUser(request).id;
    const workspaceId = Array.isArray(request.params.workspaceId)
      ? request.params.workspaceId[0]
      : request.params.workspaceId;
    await requireWorkspaceOwner(userId, workspaceId);
    const folder = await createWorkspaceFolder({
      workspaceId,
      name: request.body.name,
      parentFolderId: request.body.parentFolderId,
      userId,
    });

    response.status(201).json({
      id: folder.id,
      name: folder.name,
      parentFolderId: folder.parent_folder_id,
      date: formatDisplayDate(folder.created_at),
      visibility: folder.visibility,
      defaultOpen: false,
      files: [],
      children: [],
    });
  } catch (error) {
    if (error instanceof FolderError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }

    response.status(500).json({ message: "Unable to create folder." });
  }
}

export async function ensureFolderPath(request: Request, response: Response): Promise<void> {
  try {
    const userId = getAuthenticatedUser(request).id;
    const workspaceId = Array.isArray(request.params.workspaceId)
      ? request.params.workspaceId[0]
      : request.params.workspaceId;
    await requireWorkspaceOwner(userId, workspaceId);
    const folder = await ensureWorkspaceFolderPath({
      workspaceId,
      relativePath: request.body.relativePath,
      parentFolderId: request.body.parentFolderId,
      userId,
    });

    if (!folder) {
      response.status(204).end();
      return;
    }

    response.status(201).json({
      id: folder.id,
      name: folder.name,
      parentFolderId: folder.parent_folder_id,
      date: formatDisplayDate(folder.created_at),
      visibility: folder.visibility,
      defaultOpen: false,
      files: [],
      children: [],
    });
  } catch (error) {
    if (error instanceof FolderError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }

    response.status(500).json({ message: "Unable to sync folder." });
  }
}

export async function renameFolder(request: Request, response: Response): Promise<void> {
  try {
    const folderId = Array.isArray(request.params.folderId) ? request.params.folderId[0] : request.params.folderId;
    const existing = await findFolderById(folderId); if (existing) await requireWorkspaceOwner(getAuthenticatedUser(request).id, existing.workspace_id);
    const folder = await updateWorkspaceFolder(folderId, request.body);
    response.json({
      id: folder.id,
      name: folder.name,
      date: formatDisplayDate(folder.created_at),
      visibility: folder.visibility,
    });
  } catch (error) {
    if (error instanceof FolderError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    response.status(500).json({ message: "Unable to rename folder." });
  }
}

export async function deleteFolder(request: Request, response: Response): Promise<void> {
  try {
    const folderId = Array.isArray(request.params.folderId) ? request.params.folderId[0] : request.params.folderId;
    const existing = await findFolderById(folderId); if (existing) await requireWorkspaceOwner(getAuthenticatedUser(request).id, existing.workspace_id);
    await deleteWorkspaceFolder(folderId, getAuthenticatedUser(request).id);
    response.status(204).end();
  } catch (error) {
    if (error instanceof FolderError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    response.status(500).json({ message: "Unable to delete folder." });
  }
}

function formatDisplayDate(value: string): string {
  const [year, month, day] = value.slice(0, 10).split("-");
  return `${Number(day)}/${Number(month)}/${year}`;
}
