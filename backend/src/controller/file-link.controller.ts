import { pipeline } from "node:stream/promises";
import type { Request, Response } from "express";
import { getAuthenticatedUser } from "../middlewares/auth.middleware";
import { AuthError } from "../service/auth.service";
import { FileError } from "../service/file.service";
import { describeLink, fileForLink, getLinkSettings, LinkError, resetLink, updateLinkSettings } from "../service/file-link.service";
import type { LinkKind } from "../respository/file-link.repository";
import { PermissionError } from "../service/permission.service";
import { getPreview, PreviewError } from "../service/preview.service";
import { storage, StorageNotFoundError } from "../service/storage.service";

const param = (request: Request, name: string) => { const value = request.params[name]; return Array.isArray(value) ? value[0] : value; };
// The person opening a link may be signed in (header, or ?session= for frames and downloads).
const sessionOf = (request: Request): string | null => {
  const header = request.header("authorization");
  if (header?.startsWith("Bearer ")) return header.slice(7);
  return typeof request.query.session === "string" && request.query.session ? request.query.session : null;
};

function fail(error: unknown, response: Response): void {
  if (response.headersSent) { response.destroy(error instanceof Error ? error : undefined); return; }
  if (error instanceof LinkError) { response.status(error.statusCode).json({ message: error.message, ...error.extra }); return; }
  if (error instanceof PreviewError) { response.status(422).json({ message: error.message }); return; }
  if (error instanceof StorageNotFoundError) { response.status(404).json({ message: "File content is no longer available." }); return; }
  if (error instanceof FileError || error instanceof PermissionError || error instanceof AuthError) { response.status(error.statusCode).json({ message: error.message }); return; }
  console.error(error);
  response.status(500).json({ message: "Unable to open the link." });
}

const kindOf = (request: Request): LinkKind => {
  const kind = param(request, "kind");
  if (kind === "files") return "file";
  if (kind === "folders") return "folder";
  throw new LinkError(404, "Not found.");
};
export async function getSettings(request: Request, response: Response) {
  try { response.json(await getLinkSettings(kindOf(request), param(request, "itemId"), getAuthenticatedUser(request).id)); } catch (error) { fail(error, response); }
}
export async function patchSettings(request: Request, response: Response) {
  try { response.json(await updateLinkSettings(kindOf(request), param(request, "itemId"), getAuthenticatedUser(request).id, request.body ?? {})); } catch (error) { fail(error, response); }
}
export async function postReset(request: Request, response: Response) {
  try { response.json(await resetLink(kindOf(request), param(request, "itemId"), getAuthenticatedUser(request).id)); } catch (error) { fail(error, response); }
}
const fileParam = (request: Request) => (typeof request.query.file === "string" && request.query.file ? request.query.file : null);

export async function getShared(request: Request, response: Response) {
  response.setHeader("Cache-Control", "no-store");
  try { response.json(await describeLink(param(request, "token"), sessionOf(request))); } catch (error) { fail(error, response); }
}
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
