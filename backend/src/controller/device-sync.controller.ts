import type { NextFunction, Request, Response } from "express";
import { pipeline } from "node:stream/promises";
import { getAuthenticatedUser } from "../middlewares/auth.middleware";
import type { DeviceLink } from "../respository/device-sync.repository";
import { deleteSyncLink } from "../respository/sync-link.repository";
import { AuthError } from "../service/auth.service";
import {
  addDeviceFolder, claimSync, deleteDeviceFile, deleteDeviceFolder, describeSyncCode, DeviceError, deviceTree, finishDeviceSync, makeSyncCode,
  notifyDevices, requireDevice, requireDeviceFile, saveDeviceFile, syncCodeStatus,
} from "../service/device-sync.service";
import { FileError } from "../service/file.service";
import { FolderError } from "../service/folder.service";
import { storage, StorageNotFoundError } from "../service/storage.service";

function fail(error: unknown, response: Response): void {
  if (response.headersSent) { response.destroy(); return; }
  if (error instanceof DeviceError || error instanceof AuthError || error instanceof FileError || error instanceof FolderError) { response.status(error.statusCode).json({ message: error.message }); return; }
  if (error instanceof StorageNotFoundError) { response.status(404).json({ message: "File content is no longer available." }); return; }
  console.error("Device sync failed:", error);
  response.status(500).json({ message: "Sync request failed." });
}

// Chạy một việc, trả kết quả dạng JSON, lỗi thì đổi thành mã HTTP
const handle = (work: (request: Request) => Promise<unknown>) => async (request: Request, response: Response) => {
  try { response.json(await work(request) ?? {}); } catch (error) { fail(error, response); }
};
const poke = (userId: string, exceptDeviceId?: string) => void notifyDevices(userId, exceptDeviceId).catch((error: unknown) => console.error("Unable to notify computers:", error));

// Dành cho trang web, người dùng đã đăng nhập
export const postCode = handle((request) => makeSyncCode(getAuthenticatedUser(request).id, request.body?.folderId));
export const getCode = handle((request) => syncCodeStatus(getAuthenticatedUser(request).id, request.params.code));

// Dành cho CLI chưa có khóa
export const checkCode = handle((request) => describeSyncCode(request.body?.code));
export const claim = handle((request) => claimSync(request.body ?? {}));

// Dành cho CLI đã có khóa: khóa ở header, sai thì dừng
// Việc nào làm thay đổi file thì báo cho các máy khác của người đó
const device = (work: (link: DeviceLink, request: Request, response: Response) => Promise<unknown>, changes = false) => async (request: Request, response: Response) => {
  try {
    const header = request.header("authorization") ?? "";
    const link = await requireDevice(header.startsWith("Bearer ") ? header.slice(7) : "");
    const result = await work(link, request, response);
    if (!response.headersSent) response.json(result ?? {});
    if (changes) poke(link.user_id, link.device_id);
  } catch (error) { fail(error, response); }
};
export const getTree = device((link) => deviceTree(link));
export const postFolder = device((link, request) => addDeviceFolder(link, request.body?.parentId, request.body?.name), true);
export const deleteFolder = device((link, request) => deleteDeviceFolder(link, request.params.folderId, request.body?.known), true);
export const putFile = device((link, request) => saveDeviceFile(link, { ...request.query, size: Number(request.query.size ?? NaN) }, request), true);
export const deleteFile = device((link, request) => deleteDeviceFile(link, request.params.fileId, request.query.version), true);
export const postDone = device((link, request) => finishDeviceSync(link, request.body?.files, request.body?.folders));
export const deleteLink = device((link) => deleteSyncLink(link.user_id, link.id));
export const getFile = device(async (link, request, response) => {
  const object = await storage.getStream((await requireDeviceFile(link, request.params.fileId)).storage_path);
  response.type("application/octet-stream");
  if (object.size !== undefined) response.setHeader("Content-Length", String(object.size));
  await pipeline(object.stream, response);
});

// Sau mỗi thay đổi thành công trên web thì báo cho các máy đang đồng bộ của người đó
export function pokeAfterChange(request: Request, response: Response, next: NextFunction): void {
  if (request.method !== "GET") {
    response.on("finish", () => {
      if (response.statusCode >= 300) return;
      try { poke(getAuthenticatedUser(request).id); } catch { /* không đăng nhập thì không có máy nào để báo */ }
    });
  }
  next();
}
