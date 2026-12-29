import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Transform, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { db } from "../db/database";
import { getOwnedWorkspaceId } from "../respository/auth.repository";
import {
  createSyncCode, findDeviceLink, findSyncCode, finishSyncCode, hasFileNamed, isFolderInside, listSyncDevices, openSyncCode, replaceFileContent, saveDeviceLink,
  touchDeviceLink, useSyncCode, type DeviceLink,
} from "../respository/device-sync.repository";
import { listFolderContents } from "../respository/file-link.repository";
import { createFile, findFileById, isStorageKeyInUse } from "../respository/file.repository";
import { createFolder, findChildFolder, findFolderById } from "../respository/folder.repository";
import { claimMachine } from "../respository/remote.repository";
import { ownsFolder } from "../respository/sync-link.repository";
import { findPersonById } from "../respository/team.repository";
import type { FileRecord } from "../types/file";
import { indexInBackground } from "./document-index.service";
import { deleteWorkspaceFile, getFileType } from "./file.service";
import { deleteWorkspaceFolder } from "./folder.service";
import { pokeMachine } from "./remote.service";
import { newStorageKey, storage } from "./storage.service";

export class DeviceError extends Error { constructor(public readonly statusCode: number, message: string) { super(message); } }

const maxFileSize = 100 * 1024 * 1024;
const uploadDirectory = path.join(os.tmpdir(), "docvault-uploads");
fs.mkdirSync(uploadDirectory, { recursive: true });

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
// Bỏ những chữ dễ nhìn nhầm như O và 0, I và 1
const codeLetters = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const readCode = (input: unknown) => hash(typeof input === "string" ? input.trim().toUpperCase() : "");
// Mỗi lần thay nội dung là một chỗ lưu mới, nên băm chỗ lưu là biết nội dung có đổi hay không
const versionOf = (file: FileRecord) => hash(file.storage_path).slice(0, 16);
const deviceIdOf = (machineCode: string) => `cli-${machineCode}`;

// Web xin mã; có folderId là nối với thư mục đã có, không có thì sẽ tạo thư mục mới
export async function makeSyncCode(userId: string, folderIdInput: unknown): Promise<{ code: string }> {
  const folderId = typeof folderIdInput === "string" && folderIdInput ? folderIdInput : null;
  if (folderId && !(await findFolderById(folderId) && await ownsFolder(userId, folderId))) throw new DeviceError(404, "Folder not found.");
  const code = Array.from({ length: 10 }, () => codeLetters[randomInt(codeLetters.length)]).join("");
  await createSyncCode(hash(code), userId, folderId);
  return { code };
}

// Web hỏi mã đã được dùng tới đâu
export async function syncCodeStatus(userId: string, code: unknown) {
  const row = await findSyncCode(readCode(code));
  if (!row || row.user_id !== userId) throw new DeviceError(404, "Code not found.");
  return { status: row.status !== "done" && !row.usable ? "expired" : row.status, folderId: row.result_folder_id, deviceId: row.result_device_id };
}

async function usableCode(code: unknown) {
  const codeHash = readCode(code);
  const row = await findSyncCode(codeHash);
  if (!row?.usable) throw new DeviceError(404, "This code is wrong, used or too old. Click Sync folder on the website again.");
  return { codeHash, ...row };
}

// CLI hỏi mã này của tài khoản nào, để người dùng xem trước khi đồng ý
export async function describeSyncCode(code: unknown) {
  const row = await usableCode(code);
  await openSyncCode(row.codeHash);
  const [person, folder] = await Promise.all([findPersonById(row.user_id), row.folder_id ? findFolderById(row.folder_id) : undefined]);
  if (row.folder_id && !folder) throw new DeviceError(404, "This folder was deleted from Stargate.");
  return { accountName: person?.name ?? "", accountCode: person?.user_code ?? "", folderName: folder?.name ?? null };
}

// CLI đổi mã lấy khóa; khóa chỉ mở được đúng một thư mục trên tài khoản
export async function claimSync(input: { code?: unknown; machine?: unknown; secret?: unknown; machineName?: unknown; localName?: unknown }) {
  const { codeHash, user_id: userId, folder_id: existingId } = await usableCode(input.code);
  const machine = typeof input.machine === "string" && /^[0-9A-F]{10}$/.test(input.machine) ? input.machine : null;
  const secret = typeof input.secret === "string" && /^[0-9a-f]{64}$/.test(input.secret) ? input.secret : null;
  const machineName = typeof input.machineName === "string" ? input.machineName.trim().slice(0, 60) : "";
  const localName = typeof input.localName === "string" ? input.localName.trim().slice(0, 200) : "";
  if (!machine || !secret || !machineName || !localName) throw new DeviceError(400, "Update the Stargate CLI and try again.");
  if (!await claimMachine(machine, hash(secret), machineName)) throw new DeviceError(403, "This code belongs to another computer.");

  const workspaceId = await getOwnedWorkspaceId(userId);
  const key = randomBytes(32).toString("hex");
  return db.transaction(async () => {
    if (!await useSyncCode(codeHash)) throw new DeviceError(409, "This code was just used. Click Sync folder on the website again.");
    let folder = existingId ? await findFolderById(existingId) : undefined;
    if (existingId && !folder) throw new DeviceError(404, "This folder was deleted from Stargate.");
    if (!folder) {
      // Đã có thư mục cùng tên thì thêm số phía sau
      let name = localName;
      for (let number = 2; await findChildFolder(workspaceId, null, name); number += 1) name = `${localName} (${number})`;
      folder = await createFolder({ id: randomUUID(), workspaceId, parentFolderId: null, name, createdBy: userId });
    }
    const id = randomUUID();
    await saveDeviceLink({ id, userId, deviceId: deviceIdOf(machine), deviceName: machineName, folderId: folder.id, localFolderName: localName, keyHash: hash(key) });
    await finishSyncCode(codeHash, folder.id, deviceIdOf(machine));
    return { id, key, folderName: folder.name };
  });
}

// Khóa sai hoặc liên kết đã bị gỡ → 401, CLI sẽ ngừng hẳn; thư mục đang trong Trash → 410, CLI tạm dừng
export async function requireDevice(key: string): Promise<DeviceLink> {
  const link = key ? await findDeviceLink(hash(key)) : undefined;
  if (!link) throw new DeviceError(401, "This folder is no longer synced on this computer.");
  if (link.folder_deleted) throw new DeviceError(410, "This folder is in Trash on Stargate.");
  return link;
}

// Tên dùng được trên mọi hệ điều hành
function safeName(name: string): string {
  const clean = name.normalize("NFC").replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").slice(0, 200).replace(/[. ]+$/, "") || "_";
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(clean) ? `_${clean}` : clean;
}

// Đặt tên cho các mục trong cùng một thư mục sao cho không trùng nhau, vì trên web được phép trùng còn trên máy thì không
function uniqueNames(items: { id: string; name: string }[]): Map<string, string> {
  const taken = new Set<string>();
  const names = new Map<string, string>();
  const take = (id: string, name: string) => {
    if (taken.has(name.toLowerCase())) return false;
    taken.add(name.toLowerCase());
    names.set(id, name);
    return true;
  };
  const rest = items.filter((item) => !(safeName(item.name) === item.name.normalize("NFC") && take(item.id, safeName(item.name))));
  for (const item of rest) {
    const name = safeName(item.name);
    const { name: stem, ext } = path.parse(name);
    for (let number = 1; !take(item.id, number === 1 ? name : `${stem} (${number})${ext}`); number += 1);
  }
  return names;
}

// Mọi thư mục và file bên trong, kèm đường dẫn tính từ thư mục đồng bộ
export async function deviceTree(link: DeviceLink) {
  const { folders, files } = await listFolderContents(link.folder_id);
  const oldestFirst = <T extends { id: string; created_at: string }>(list: T[]) => [...list].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  const byParent = new Map<string, { folders: typeof folders; files: typeof files }>(folders.map((folder) => [folder.id, { folders: [], files: [] }]));
  for (const folder of oldestFirst(folders)) if (folder.id !== link.folder_id) byParent.get(folder.parent_folder_id ?? "")?.folders.push(folder);
  for (const file of oldestFirst(files)) byParent.get(file.folder_id ?? "")?.files.push(file);

  const result = {
    folderName: link.folder_name,
    rootId: link.folder_id,
    folders: [] as { id: string; path: string }[],
    files: [] as { id: string; path: string; size: number; version: string }[],
  };
  const visit = (folderId: string, prefix: string) => {
    const inside = byParent.get(folderId)!;
    const names = uniqueNames([...inside.folders, ...inside.files]);
    for (const file of inside.files) result.files.push({ id: file.id, path: prefix + names.get(file.id), size: Number(file.size_bytes), version: versionOf(file) });
    for (const folder of inside.folders) {
      const folderPath = prefix + names.get(folder.id);
      result.folders.push({ id: folder.id, path: folderPath });
      visit(folder.id, `${folderPath}/`);
    }
  };
  visit(link.folder_id, "");
  return result;
}

async function requireFolder(link: DeviceLink, folderId: unknown): Promise<string> {
  if (typeof folderId !== "string" || !await isFolderInside(folderId, link.folder_id)) throw new DeviceError(404, "Folder not found.");
  return folderId;
}

export async function requireDeviceFile(link: DeviceLink, fileId: unknown): Promise<FileRecord> {
  const file = typeof fileId === "string" ? await findFileById(fileId) : undefined;
  if (!file?.folder_id || !await isFolderInside(file.folder_id, link.folder_id)) throw new DeviceError(404, "File not found.");
  return file;
}

function readName(input: unknown): string {
  const name = typeof input === "string" ? input.normalize("NFC") : "";
  if (!name || safeName(name) !== name) throw new DeviceError(400, "This name cannot be used.");
  return name;
}

export async function addDeviceFolder(link: DeviceLink, parentId: unknown, nameInput: unknown): Promise<{ id: string }> {
  const parentFolderId = await requireFolder(link, parentId);
  const name = readName(nameInput);
  const existing = await findChildFolder(link.workspace_id, parentFolderId, name);
  return { id: (existing ?? await createFolder({ id: randomUUID(), workspaceId: link.workspace_id, parentFolderId, name, createdBy: link.user_id })).id };
}

// Nhận bytes vào file tạm, thiếu hoặc thừa so với kích thước đã báo thì bỏ
async function receive(body: Readable, size: number): Promise<string> {
  if (!Number.isSafeInteger(size) || size < 0) throw new DeviceError(400, "Invalid size.");
  if (size > maxFileSize) throw new DeviceError(413, "Files can be up to 100 MB.");
  const temporary = path.join(uploadDirectory, randomUUID());
  let received = 0;
  const counter = new Transform({
    transform(chunk, _encoding, done) {
      received += chunk.length;
      done(received > size ? new DeviceError(400, "The file changed while it was being sent.") : null, chunk);
    },
  });
  try {
    await pipeline(body, counter, fs.createWriteStream(temporary));
    if (received !== size) throw new DeviceError(400, "The file was not sent completely.");
    return temporary;
  } catch (error) {
    await fs.promises.rm(temporary, { force: true });
    throw error;
  }
}

// Lưu một file từ máy: có fileId là thay nội dung file đó, không có thì thêm file mới vào folderId
export async function saveDeviceFile(link: DeviceLink, input: { fileId?: unknown; version?: unknown; folderId?: unknown; name?: unknown; size: number }, body: Readable) {
  const changed = new DeviceError(409, "This file changed on Stargate.");
  const old = input.fileId ? await requireDeviceFile(link, input.fileId) : null;
  if (old && versionOf(old) !== input.version) throw changed;
  const folderId = old ? old.folder_id! : await requireFolder(link, input.folderId);
  const name = old ? old.name : readName(input.name);

  const temporary = await receive(body, input.size);
  const storageKey = newStorageKey();
  let saved = false;
  let file: FileRecord | undefined;
  try {
    await storage.putFile(storageKey, temporary);
    if (old) {
      if (!await replaceFileContent({ fileId: old.id, oldPath: old.storage_path, newPath: storageKey, size: input.size })) throw changed;
      saved = true;
      file = await findFileById(old.id);
      // File gửi cho người khác dùng chung chỗ lưu, còn ai dùng thì giữ lại
      if (!await isStorageKeyInUse(old.storage_path)) await storage.remove(old.storage_path).catch((error: unknown) => console.warn("Unable to delete the old version:", error));
    } else {
      // Máy khác vừa gửi lên file cùng tên thì để CLI xem lại, không tạo hai file trùng
      if (await hasFileNamed(folderId, name)) throw changed;
      file = await createFile({
        id: randomUUID(), workspaceId: link.workspace_id, folderId, name, fileType: getFileType(name), mimeType: null,
        sizeBytes: input.size, sortOrder: Date.now(), storagePath: storageKey, createdBy: link.user_id,
      });
      saved = true;
    }
  } finally {
    await fs.promises.rm(temporary, { force: true });
    if (!saved) await storage.remove(storageKey).catch(() => undefined);
  }
  if (!file) throw changed;
  indexInBackground(file);
  return { id: file.id, version: versionOf(file) };
}

// File xóa trên máy thì vào Trash, trừ khi trên web nó vừa đổi nội dung
export async function deleteDeviceFile(link: DeviceLink, fileId: unknown, version: unknown): Promise<void> {
  const file = await requireDeviceFile(link, fileId);
  if (versionOf(file) !== version) throw new DeviceError(409, "This file changed on Stargate.");
  await deleteWorkspaceFile(file.id, link.user_id);
}

// Thư mục xóa trên máy thì cả thư mục vào Trash; có file mà máy đó chưa từng thấy thì không xóa
export async function deleteDeviceFolder(link: DeviceLink, folderIdInput: unknown, knownInput: unknown): Promise<void> {
  const folderId = await requireFolder(link, folderIdInput);
  if (folderId === link.folder_id) throw new DeviceError(400, "The synced folder itself cannot be deleted here.");
  const known = new Set(Array.isArray(knownInput) ? knownInput : []);
  const { files } = await listFolderContents(folderId);
  if (files.some((file) => !known.has(versionOf(file)))) throw new DeviceError(409, "This folder changed on Stargate.");
  await deleteWorkspaceFolder(folderId, link.user_id);
}

export const finishDeviceSync = (link: DeviceLink, files: unknown, folders: unknown) => {
  const count = (value: unknown) => (Number.isInteger(value) && Number(value) >= 0 ? Number(value) : 0);
  return touchDeviceLink(link.id, count(files), count(folders));
};

// Báo các máy của người này là có thay đổi, trừ máy vừa tự thay đổi
export async function notifyDevices(userId: string, exceptDeviceId?: string): Promise<void> {
  for (const deviceId of await listSyncDevices(userId)) if (deviceId !== exceptDeviceId) pokeMachine(deviceId.slice("cli-".length));
}
