import { pipeline } from "node:stream/promises";
import type { Request, Response } from "express";
import { deleteWorkspaceFile, FileError, getDownloadableFile, getWorkspaceTree, updateWorkspaceFile, uploadWorkspaceFiles } from "../service/file.service";
import { getPreview, PreviewError } from "../service/preview.service";
import { storage, StorageNotFoundError, type StoredObject } from "../service/storage.service";
import { searchWorkspaceContent } from "../service/search.service";
import { getAuthenticatedUser } from "../middlewares/auth.middleware";
import { AuthError } from "../service/auth.service";
import { PermissionError, requireFileView, requireWorkspaceOwner, requireWorkspaceView } from "../service/permission.service";

function getWorkspaceId(request: Request): string {
  const value = request.params.workspaceId;
  return Array.isArray(value) ? value[0] : value;
}

function getRelativePaths(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string");
  return typeof value === "string" ? [value] : [];
}

export async function getTree(request: Request, response: Response): Promise<void> {
  try {
    const workspaceId = getWorkspaceId(request); const access = await requireWorkspaceView(getAuthenticatedUser(request).id, workspaceId); response.json(await getWorkspaceTree(workspaceId, access === "owner"));
  } catch (error) {
    sendFileError(error, response);
  }
}

export async function uploadFiles(request: Request, response: Response): Promise<void> {
  try {
    const userId = getAuthenticatedUser(request).id;
    await requireWorkspaceOwner(userId, getWorkspaceId(request));
    const uploads = Array.isArray(request.files) ? request.files : [];
    const parentFolderId = typeof request.body.parentFolderId === "string" && request.body.parentFolderId ? request.body.parentFolderId : null;

    await uploadWorkspaceFiles({
      workspaceId: getWorkspaceId(request),
      parentFolderId,
      userId,
      uploads,
      relativePaths: getRelativePaths(request.body.relativePaths),
    });

    response.status(201).json(await getWorkspaceTree(getWorkspaceId(request)));
  } catch (error) {
    sendFileError(error, response);
  }
}

export async function updateFile(request: Request, response: Response): Promise<void> {
  try {
    const fileId = Array.isArray(request.params.fileId) ? request.params.fileId[0] : request.params.fileId;
    await requireWorkspaceOwner(getAuthenticatedUser(request).id, (await getDownloadableFile(fileId)).workspace_id);
    const file = await updateWorkspaceFile(fileId, request.body);
    response.json({ id: file.id, name: file.name, visibility: file.visibility, folderId: file.folder_id, sortOrder: file.sort_order });
  } catch (error) {
    sendFileError(error, response);
  }
}

export async function deleteFile(request: Request, response: Response): Promise<void> {
  try {
    const fileId = Array.isArray(request.params.fileId) ? request.params.fileId[0] : request.params.fileId;
    await requireWorkspaceOwner(getAuthenticatedUser(request).id, (await getDownloadableFile(fileId)).workspace_id);
    await deleteWorkspaceFile(fileId, getAuthenticatedUser(request).id);
    response.status(204).end();
  } catch (error) {
    sendFileError(error, response);
  }
}

async function sendObject(response: Response, object: StoredObject): Promise<void> {
  if (object.size !== undefined) response.setHeader("Content-Length", String(object.size));
  await pipeline(object.stream, response);
}

// A failure after the first bytes were sent can only cut the connection.
function failStream(error: unknown, response: Response): void {
  if (response.headersSent) { response.destroy(error instanceof Error ? error : undefined); return; }
  if (error instanceof StorageNotFoundError) { response.status(404).json({ message: "File content is no longer available." }); return; }
  sendFileError(error, response);
}

export async function downloadFile(request: Request, response: Response): Promise<void> {
  try {
    const fileId = Array.isArray(request.params.fileId) ? request.params.fileId[0] : request.params.fileId;
    const file = await getDownloadableFile(fileId);
    const permission = await requireFileView(getAuthenticatedUser(request).id, file.workspace_id, file.visibility);
    if (permission === "view_only") throw new PermissionError(403, "Download permission is required.");
    const object = await storage.getStream(file.storage_path);
    response.attachment(file.name);
    if (file.mime_type) response.type(file.mime_type);
    await sendObject(response, object);
  } catch (error) {
    failStream(error, response);
  }
}

export async function getFileMetadata(request: Request, response: Response): Promise<void> {
  try {
    const fileId = Array.isArray(request.params.fileId) ? request.params.fileId[0] : request.params.fileId;
    const file = await getDownloadableFile(fileId);
    await requireFileView(getAuthenticatedUser(request).id, file.workspace_id, file.visibility);
    response.json(file);
  } catch (error) { sendFileError(error, response); }
}

export async function getFileContent(request: Request, response: Response): Promise<void> {
  try {
    const fileId = Array.isArray(request.params.fileId) ? request.params.fileId[0] : request.params.fileId;
    const file = await getDownloadableFile(fileId); await requireFileView(getAuthenticatedUser(request).id, file.workspace_id, file.visibility);
    const object = await storage.getStream(file.storage_path);
    response.type(file.mime_type || file.name);
    await sendObject(response, object);
  } catch (error) { failStream(error, response); }
}

export async function getFilePreview(request: Request, response: Response): Promise<void> {
  try {
    const fileId = Array.isArray(request.params.fileId) ? request.params.fileId[0] : request.params.fileId;
    const file = await getDownloadableFile(fileId); await requireFileView(getAuthenticatedUser(request).id, file.workspace_id, file.visibility);
    const preview = await getPreview(file);
    if (preview.kind === "html") { response.type("text/html").send(preview.html); return; }
    response.type(preview.contentType);
    await sendObject(response, preview);
  } catch (error) {
    if (error instanceof PreviewError) { response.status(422).json({ message: error.message }); return; }
    failStream(error, response);
  }
}

function sendFileError(error: unknown, response: Response): void {
  if (error instanceof FileError) {
    response.status(error.statusCode).json({ message: error.message });
    return;
  }
  if (error instanceof PermissionError || error instanceof AuthError) { response.status(error.statusCode).json({ message: error.message }); return; }
  response.status(500).json({ message: "Unable to process files." });
}

export async function searchContent(request: Request, response: Response): Promise<void> {
  try {
    const userId = getAuthenticatedUser(request).id;
    const query = typeof request.query.q === "string" ? request.query.q : "";
    response.json(await searchWorkspaceContent(userId, getWorkspaceId(request), query));
  } catch (error) {
    sendFileError(error, response);
  }
}
