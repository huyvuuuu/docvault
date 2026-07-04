import fs from "node:fs";
import path from "node:path";
import type { Request, Response } from "express";
import { deleteWorkspaceFile, FileError, getDownloadableFile, getWorkspaceTree, updateWorkspaceFile, uploadWorkspaceFiles } from "../service/file.service";
import { getPreviewPath, PreviewError } from "../service/preview.service";
import { getAuthenticatedUser } from "../middlewares/auth.middleware";
import { PermissionError, requireFileView, requireWorkspaceOwner, requireWorkspaceView } from "../service/permission.service";

function getWorkspaceId(request: Request): string {
  const value = request.params.workspaceId;
  return Array.isArray(value) ? value[0] : value;
}

function getRelativePaths(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string");
  return typeof value === "string" ? [value] : [];
}

export function getTree(request: Request, response: Response): void {
  try {
    const workspaceId = getWorkspaceId(request); const access = requireWorkspaceView(getAuthenticatedUser(request).id, workspaceId); response.json(getWorkspaceTree(workspaceId, access === "owner"));
  } catch (error) {
    sendFileError(error, response);
  }
}

export async function uploadFiles(request: Request, response: Response): Promise<void> {
  try {
    const userId = getAuthenticatedUser(request).id;
    requireWorkspaceOwner(userId, getWorkspaceId(request));
    const uploads = Array.isArray(request.files) ? request.files : [];
    const parentFolderId = typeof request.body.parentFolderId === "string" && request.body.parentFolderId ? request.body.parentFolderId : null;

    await uploadWorkspaceFiles({
      workspaceId: getWorkspaceId(request),
      parentFolderId,
      userId,
      uploads,
      relativePaths: getRelativePaths(request.body.relativePaths),
    });

    response.status(201).json(getWorkspaceTree(getWorkspaceId(request)));
  } catch (error) {
    sendFileError(error, response);
  }
}

export function updateFile(request: Request, response: Response): void {
  try {
    const fileId = Array.isArray(request.params.fileId) ? request.params.fileId[0] : request.params.fileId;
    requireWorkspaceOwner(getAuthenticatedUser(request).id, getDownloadableFile(fileId).workspace_id);
    const file = updateWorkspaceFile(fileId, request.body);
    response.json({ id: file.id, name: file.name, visibility: file.visibility, folderId: file.folder_id, sortOrder: file.sort_order });
  } catch (error) {
    sendFileError(error, response);
  }
}

export function deleteFile(request: Request, response: Response): void {
  try {
    const fileId = Array.isArray(request.params.fileId) ? request.params.fileId[0] : request.params.fileId;
    requireWorkspaceOwner(getAuthenticatedUser(request).id, getDownloadableFile(fileId).workspace_id);
    deleteWorkspaceFile(fileId, getAuthenticatedUser(request).id);
    response.status(204).end();
  } catch (error) {
    sendFileError(error, response);
  }
}

export function downloadFile(request: Request, response: Response): void {
  try {
    const fileId = Array.isArray(request.params.fileId) ? request.params.fileId[0] : request.params.fileId;
    const file = getDownloadableFile(fileId);
    const permission = requireFileView(getAuthenticatedUser(request).id, file.workspace_id, file.visibility);
    if (permission === "view_only") throw new PermissionError(403, "Download permission is required.");
    if (!fs.existsSync(file.storage_path)) {
      throw new FileError(404, "File content is no longer available.");
    }
    response.download(path.resolve(file.storage_path), file.name);
  } catch (error) {
    sendFileError(error, response);
  }
}

export function getFileMetadata(request: Request, response: Response): void {
  try {
    const fileId = Array.isArray(request.params.fileId) ? request.params.fileId[0] : request.params.fileId;
    const file = getDownloadableFile(fileId);
    requireFileView(getAuthenticatedUser(request).id, file.workspace_id, file.visibility);
    response.json(file);
  } catch (error) { sendFileError(error, response); }
}

export function getFileContent(request: Request, response: Response): void {
  try {
    const fileId = Array.isArray(request.params.fileId) ? request.params.fileId[0] : request.params.fileId;
    const file = getDownloadableFile(fileId); requireFileView(getAuthenticatedUser(request).id, file.workspace_id, file.visibility);
    if (!fs.existsSync(file.storage_path)) throw new FileError(404, "File content is no longer available.");
    if (file.mime_type) response.type(file.mime_type);
    response.sendFile(path.resolve(file.storage_path));
  } catch (error) { sendFileError(error, response); }
}

export function getFilePreview(request: Request, response: Response): void {
  try {
    const fileId = Array.isArray(request.params.fileId) ? request.params.fileId[0] : request.params.fileId;
    const file = getDownloadableFile(fileId); requireFileView(getAuthenticatedUser(request).id, file.workspace_id, file.visibility); const previewPath = getPreviewPath(file);
    response.type("application/pdf");
    response.sendFile(path.resolve(previewPath));
  } catch (error) {
    if (error instanceof PreviewError) { response.status(422).json({ message: error.message }); return; }
    sendFileError(error, response);
  }
}

function sendFileError(error: unknown, response: Response): void {
  if (error instanceof FileError) {
    response.status(error.statusCode).json({ message: error.message });
    return;
  }
  if (error instanceof PermissionError) { response.status(error.statusCode).json({ message: error.message }); return; }
  response.status(500).json({ message: "Unable to process files." });
}
