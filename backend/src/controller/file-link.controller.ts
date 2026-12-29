// Lấy stream, xác thực, service link, xem trước, kho file
import { pipeline } from "node:stream/promises";
import type { Request, Response } from "express";
import { getAuthenticatedUser } from "../middlewares/auth.middleware";
import { AuthError } from "../service/auth.service";
import { FileError } from "../service/file.service";
import { createBundle, describeLink, fileForLink, getLinkSettings, LinkError, resetLink, updateLinkSettings } from "../service/file-link.service";
import type { LinkKind } from "../respository/file-link.repository";
import { PermissionError } from "../service/permission.service";
import { getPreview, PreviewError } from "../service/preview.service";
import { storage, StorageNotFoundError } from "../service/storage.service";

// param: đọc một tham số URL
const param = (request: Request, name: string) => { const value = request.params[name]; return Array.isArray(value) ? value[0] : value; };
// sessionOf: header Bearer, hoặc ?session=, hoặc null (chưa đăng nhập)
// The person opening a link may be signed in (header, or ?session= for frames and downloads).
const sessionOf = (request: Request): string | null => {
  const header = request.header("authorization");
  if (header?.startsWith("Bearer ")) return header.slice(7);
  return typeof request.query.session === "string" && request.query.session ? request.query.session : null;
};

// fail: đã gửi dở → cắt kết nối
// LinkError → mã + lý do; PreviewError → 422; mất bytes → 404
// Lỗi file/quyền/đăng nhập → mã của nó; còn lại → 500
function fail(error: unknown, response: Response): void {
  if (response.headersSent) { response.destroy(error instanceof Error ? error : undefined); return; }
  if (error instanceof LinkError) { response.status(error.statusCode).json({ message: error.message, ...error.extra }); return; }
  if (error instanceof PreviewError) { response.status(422).json({ message: error.message }); return; }
  if (error instanceof StorageNotFoundError) { response.status(404).json({ message: "File content is no longer available." }); return; }
  if (error instanceof FileError || error instanceof PermissionError || error instanceof AuthError) { response.status(error.statusCode).json({ message: error.message }); return; }
  console.error(error);
  response.status(500).json({ message: "Unable to open the link." });
}

// kindOf: files → file, folders → folder, bundles → bundle, khác → 404
const kindOf = (request: Request): LinkKind => {
  const kind = param(request, "kind");
  if (kind === "files") return "file";
  if (kind === "folders") return "folder";
  if (kind === "bundles") return "bundle";
  throw new LinkError(404, "Not found.");
};
// postBundle: gom các mục đã chọn trong workspace của người đăng nhập
export async function postBundle(request: Request, response: Response) {
  try { const user = getAuthenticatedUser(request); response.status(201).json(await createBundle(user.id, user.workspaceId, request.body?.itemIds)); } catch (error) { fail(error, response); }
}
// getSettings: getLinkSettings với người đăng nhập
export async function getSettings(request: Request, response: Response) {
  try { response.json(await getLinkSettings(kindOf(request), param(request, "itemId"), getAuthenticatedUser(request).id)); } catch (error) { fail(error, response); }
}
// patchSettings: updateLinkSettings với body
export async function patchSettings(request: Request, response: Response) {
  try { response.json(await updateLinkSettings(kindOf(request), param(request, "itemId"), getAuthenticatedUser(request).id, request.body ?? {})); } catch (error) { fail(error, response); }
}
// postReset: resetLink
export async function postReset(request: Request, response: Response) {
  try { response.json(await resetLink(kindOf(request), param(request, "itemId"), getAuthenticatedUser(request).id)); } catch (error) { fail(error, response); }
}
// fileParam: ?file= (file trong link thư mục)
const fileParam = (request: Request) => (typeof request.query.file === "string" && request.query.file ? request.query.file : null);

// getShared: no-store, describeLink(token, phiên)
export async function getShared(request: Request, response: Response) {
  response.setHeader("Cache-Control", "no-store");
  try { response.json(await describeLink(param(request, "token"), sessionOf(request))); } catch (error) { fail(error, response); }
}
// getSharedContent: no-store, fileForLink
// Đòi tải mà link tắt tải → 403
// Lấy stream; tải thì đặt attachment; Content-Type, Content-Length
// pipeline về trình duyệt
export async function getSharedContent(request: Request, response: Response) {
  // A reset or expired link must stop working at once, so nothing is kept in caches.
  response.setHeader("Cache-Control", "no-store");
  try {
    const { file, canDownload } = await fileForLink(param(request, "token"), sessionOf(request), fileParam(request));
    const download = request.query.download === "1";
    if (download && !canDownload) throw new LinkError(403, "The owner turned off downloads for this link.");
    const object = await storage.getStream(file.storage_path);
    if (download) response.attachment(file.name);
    response.type(file.mime_type || file.name);
    if (object.size !== undefined) response.setHeader("Content-Length", String(object.size));
    await pipeline(object.stream, response);
  } catch (error) { fail(error, response); }
}
// getSharedPreview: no-store, fileForLink, getPreview
// HTML → send; stream → pipeline như 05
export async function getSharedPreview(request: Request, response: Response) {
  response.setHeader("Cache-Control", "no-store");
  try {
    const { file } = await fileForLink(param(request, "token"), sessionOf(request), fileParam(request));
    const preview = await getPreview(file);
    if (preview.kind === "html") { response.type("text/html").send(preview.html); return; }
    response.type(preview.contentType);
    if (preview.size !== undefined) response.setHeader("Content-Length", String(preview.size));
    await pipeline(preview.stream, response);
  } catch (error) { fail(error, response); }
}
