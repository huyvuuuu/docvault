import { pipeline } from "node:stream/promises";
import type { Request, Response } from "express";
import { deleteWorkspaceFile, FileError, getDownloadableFile, getWorkspaceTree, updateWorkspaceFile, uploadWorkspaceFiles } from "../service/file.service";
import { getPreview, PreviewError } from "../service/preview.service";
import { storage, StorageNotFoundError, type StoredObject } from "../service/storage.service";
import { searchWorkspaceContent } from "../service/search.service";
import { getAuthenticatedUser } from "../middlewares/auth.middleware";
import { AuthError } from "../service/auth.service";
import { PermissionError, requireFileView, requireWorkspaceOwner, requireWorkspaceView } from "../service/permission.service";

// getWorkspaceId: lấy :workspaceId trên URL (là mảng thì lấy phần tử đầu)
function getWorkspaceId(request: Request): string {
  const value = request.params.workspaceId;
  return Array.isArray(value) ? value[0] : value;
}

// getRelativePaths: mảng → giữ các chuỗi; một chuỗi → bọc thành mảng; khác → mảng rỗng
function getRelativePaths(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string");
  return typeof value === "string" ? [value] : [];
}

// Lấy workspaceId; requireWorkspaceView trả mức quyền của người gọi
// Trả JSON cây; có phải chủ không quyết định có lấy file riêng tư hay không
// Lỗi → sendFileError
export async function getTree(request: Request, response: Response): Promise<void> {
  try {
    const workspaceId = getWorkspaceId(request); const access = await requireWorkspaceView(getAuthenticatedUser(request).id, workspaceId); response.json(await getWorkspaceTree(workspaceId, access === "owner"));
  } catch (error) {
    sendFileError(error, response);
  }
}

// Lấy userId; không phải chủ → 403
// Lấy uploads = request.files (multer đã để sẵn); parentFolderId rỗng thì null
// Gọi uploadWorkspaceFiles với workspace, thư mục cha, người tải, các file, đường dẫn tương đối
// Lấy lại cả cây, trả 201; lỗi → sendFileError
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

// updateFile: lấy fileId từ URL
// Tìm file (404 nếu không có), requireWorkspaceOwner trên workspace của nó
// updateWorkspaceFile(fileId, body), trả id, tên, quyền, thư mục, thứ tự
// Lỗi → sendFileError đổi thành mã HTTP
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

// deleteFile: tìm file, chỉ chủ
// deleteWorkspaceFile(fileId, người xoá), trả 204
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

// sendObject: biết kích thước thì đặt Content-Length; pipeline nối stream của kho vào response
async function sendObject(response: Response, object: StoredObject): Promise<void> {
  if (object.size !== undefined) response.setHeader("Content-Length", String(object.size));
  await pipeline(object.stream, response);
}

// failStream: đã gửi một phần → chỉ còn cách cắt kết nối
// Kho không còn file → 404; lỗi khác → sendFileError
// A failure after the first bytes were sent can only cut the connection.
function failStream(error: unknown, response: Response): void {
  if (response.headersSent) { response.destroy(error instanceof Error ? error : undefined); return; }
  if (error instanceof StorageNotFoundError) { response.status(404).json({ message: "File content is no longer available." }); return; }
  sendFileError(error, response);
}

// downloadFile: lấy fileId, tìm file (404 nếu không có)
// requireFileView kiểm tra quyền xem; view_only → 403
// Lấy stream từ kho; attachment(tên) để trình duyệt lưu thành file; đặt Content-Type
// Gửi stream; lỗi → failStream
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

// getFileMetadata: tìm file, kiểm tra quyền xem, trả nguyên dòng file dạng JSON
export async function getFileMetadata(request: Request, response: Response): Promise<void> {
  try {
    const fileId = Array.isArray(request.params.fileId) ? request.params.fileId[0] : request.params.fileId;
    const file = await getDownloadableFile(fileId);
    await requireFileView(getAuthenticatedUser(request).id, file.workspace_id, file.visibility);
    response.json(file);
  } catch (error) { sendFileError(error, response); }
}

// getFileContent: tìm file, kiểm tra quyền xem (không xét view_only)
// Lấy stream từ kho, đặt Content-Type, gửi bytes gốc
export async function getFileContent(request: Request, response: Response): Promise<void> {
  try {
    const fileId = Array.isArray(request.params.fileId) ? request.params.fileId[0] : request.params.fileId;
    const file = await getDownloadableFile(fileId); await requireFileView(getAuthenticatedUser(request).id, file.workspace_id, file.visibility);
    const object = await storage.getStream(file.storage_path);
    response.type(file.mime_type || file.name);
    await sendObject(response, object);
  } catch (error) { failStream(error, response); }
}

// getFilePreview: tìm file, kiểm tra quyền xem
// getPreview: là HTML → send; là stream → đặt Content-Type rồi gửi stream
// PreviewError → 422 kèm lời nhắn; lỗi khác → failStream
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

// sendFileError: FileError, PermissionError, AuthError → trả đúng mã của chúng kèm message
// Lỗi khác → 500
function sendFileError(error: unknown, response: Response): void {
  if (error instanceof FileError) {
    response.status(error.statusCode).json({ message: error.message });
    return;
  }
  if (error instanceof PermissionError || error instanceof AuthError) { response.status(error.statusCode).json({ message: error.message }); return; }
  response.status(500).json({ message: "Unable to process files." });
}

// searchContent: người gọi, chữ cần tìm từ ?q=, id workspace
// Trả kết quả của searchWorkspaceContent
export async function searchContent(request: Request, response: Response): Promise<void> {
  try {
    const userId = getAuthenticatedUser(request).id;
    const query = typeof request.query.q === "string" ? request.query.q : "";
    response.json(await searchWorkspaceContent(userId, getWorkspaceId(request), query));
  } catch (error) {
    sendFileError(error, response);
  }
}
