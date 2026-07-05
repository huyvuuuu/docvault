import type { Request, Response } from "express";
import { FolderError, createWorkspaceFolder, deleteWorkspaceFolder, ensureWorkspaceFolderPath, updateWorkspaceFolder } from "../service/folder.service";
import { getAuthenticatedUser } from "../middlewares/auth.middleware";
import { requireWorkspaceOwner } from "../service/permission.service";
import { findFolderById } from "../respository/folder.repository";

export function createFolder(request: Request, response: Response): void {
  try {
    const userId = getAuthenticatedUser(request).id;
    const workspaceId = Array.isArray(request.params.workspaceId)
      ? request.params.workspaceId[0]
      : request.params.workspaceId;
    requireWorkspaceOwner(userId, workspaceId);
    const folder = createWorkspaceFolder({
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

export function ensureFolderPath(request: Request, response: Response): void {
  try {
    const userId = getAuthenticatedUser(request).id;
    const workspaceId = Array.isArray(request.params.workspaceId)
      ? request.params.workspaceId[0]
      : request.params.workspaceId;
    requireWorkspaceOwner(userId, workspaceId);
    const folder = ensureWorkspaceFolderPath({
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

export function renameFolder(request: Request, response: Response): void {
  try {
    const folderId = Array.isArray(request.params.folderId) ? request.params.folderId[0] : request.params.folderId;
    const existing = findFolderById(folderId); if (existing) requireWorkspaceOwner(getAuthenticatedUser(request).id, existing.workspace_id);
    const folder = updateWorkspaceFolder(folderId, request.body);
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

export function deleteFolder(request: Request, response: Response): void {
  try {
    const folderId = Array.isArray(request.params.folderId) ? request.params.folderId[0] : request.params.folderId;
    const existing = findFolderById(folderId); if (existing) requireWorkspaceOwner(getAuthenticatedUser(request).id, existing.workspace_id);
    deleteWorkspaceFolder(folderId, getAuthenticatedUser(request).id);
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
