import path from "node:path";
import { Readable } from "node:stream";
import { findAccess, listAccess, removeAccess, saveAccess } from "../respository/remote.repository";
import type { AuthUser } from "./auth.service";
import { wordPage } from "./preview.service";
import { askMachine, isOnline, RemoteError } from "./remote.service";

const chunkSize = 512 * 1024;
const maxWordSize = 20 * 1024 * 1024;
const maxUploadSize = 500 * 1024 * 1024;

export type RemoteItem = { path: string; name: string; kind: "folder" | "file"; size: number; modifiedAt: string; writable: boolean };
type RemoteFile = { name: string; size: number; version: string };

const viewer = (user: AuthUser) => ({ id: user.id, name: user.name, code: user.userCode });

function readCode(value: unknown): string {
  const code = typeof value === "string" ? value.trim().toUpperCase() : "";
  if (!/^[0-9A-F]{10}$/.test(code)) throw new RemoteError(400, "A computer code has 10 characters, like 3C7CCB4985.");
  return code;
}

// Hỏi máy với quyền đã lưu của người này, chưa từng được mở máy thì từ chối
async function ask<T>(user: AuthUser, codeInput: unknown, request: Record<string, unknown>, timeoutMs?: number): Promise<T> {
  const code = readCode(codeInput);
  const access = await findAccess(user.id, code);
  if (!access) throw new RemoteError(404, "Enter the code of this computer first.");
  return askMachine<T>(code, { ...request, user: viewer(user), grant: access.grant_key }, timeoutMs);
}

// Nhập mã, máy có mật khẩu thì trả needsPassword, đúng hết thì nhớ quyền cho lần sau
export async function connectMachine(user: AuthUser, codeInput: unknown, password: unknown) {
  const code = readCode(codeInput);
  if (!isOnline(code)) throw new RemoteError(404, "No connected computer has this code. Check it, or ask the owner to run “stargate”.");
  const result = await askMachine<{ needsPassword?: boolean; grant?: string }>(code, { action: "open", user: viewer(user), password: typeof password === "string" ? password : undefined });
  if (result.needsPassword) return { needsPassword: true };
  if (typeof result.grant !== "string") throw new RemoteError(502, "The other computer sent an unexpected answer.");
  await saveAccess(user.id, code, result.grant);
  return { needsPassword: false };
}

// Các máy người này đã mở, máy nào đang bật thì hỏi luôn còn hạn tới lúc nào
export async function listMachines(user: AuthUser) {
  const rows = await listAccess(user.id);
  return Promise.all(rows.map(async ({ code, name, grant_key }) => {
    const machine = { code, name, online: isOnline(code), needsPassword: false, expiresAt: null as string | null };
    if (!machine.online) return machine;
    try {
      const info = await askMachine<{ expiresAt: unknown }>(code, { action: "info", user: viewer(user), grant: grant_key }, 5000);
      machine.expiresAt = typeof info.expiresAt === "string" ? info.expiresAt : null;
    } catch (error) {
      if (error instanceof RemoteError && error.reason === "password") machine.needsPassword = true;
      else machine.online = false;
    }
    return machine;
  }));
}

export async function forgetMachine(user: AuthUser, code: unknown): Promise<void> {
  await removeAccess(user.id, readCode(code));
}

// Các mục trong một thư mục, không có path thì là các mục được chia sẻ
export async function listItems(user: AuthUser, code: unknown, folder: unknown) {
  const result = await ask<{ items?: unknown; truncated?: unknown }>(user, code, { action: "list", path: typeof folder === "string" ? folder : undefined });
  const items = Array.isArray(result.items) ? result.items.filter(isItem) : [];
  return { items, truncated: result.truncated === true };
}

function isItem(item: any): item is RemoteItem {
  return typeof item?.path === "string" && typeof item.name === "string" && (item.kind === "folder" || item.kind === "file") && typeof item.size === "number" && typeof item.modifiedAt === "string" && typeof item.writable === "boolean";
}

// Mở một file: đọc từng khúc 512 KB rồi chuyển tiếp ngay, nên file lớn cũng không nằm hết trong bộ nhớ server
export async function openFile(user: AuthUser, code: unknown, filePath: unknown) {
  const file = await ask<RemoteFile>(user, code, { action: "stat", path: filePath });
  if (typeof file.name !== "string" || !Number.isSafeInteger(file.size) || file.size < 0) throw new RemoteError(502, "The other computer sent an unexpected answer.");
  async function* chunks() {
    for (let offset = 0; offset < file.size;) {
      const length = Math.min(chunkSize, file.size - offset);
      const { data } = await ask<{ data: string }>(user, code, { action: "read", path: filePath, offset, length, version: file.version });
      const chunk = Buffer.from(String(data), "base64");
      if (chunk.length === 0 || chunk.length > length) throw new RemoteError(502, "The file could not be read completely.");
      offset += chunk.length;
      yield chunk;
    }
  }
  return { name: file.name, size: file.size, stream: Readable.from(chunks(), { objectMode: false }) };
}

// Bản xem trước: PDF thì trả nguyên file, Word thì đổi thành trang web
export async function previewFile(user: AuthUser, code: unknown, filePath: unknown) {
  const file = await openFile(user, code, filePath);
  const extension = path.extname(file.name).toLowerCase();
  if (extension === ".pdf") return { kind: "stream" as const, ...file };
  if (extension !== ".docx") throw new RemoteError(422, "This file has no preview. Download it to open it.");
  if (file.size > maxWordSize) throw new RemoteError(422, "This Word document is too large to preview. Download it to open it.");
  const parts: Buffer[] = [];
  for await (const chunk of file.stream) parts.push(chunk as Buffer);
  return { kind: "html" as const, html: await wordPage(Buffer.concat(parts)) };
}

// Gửi một file vào thư mục trên máy kia, nhận tới đâu chuyển tới đó
export async function sendFile(user: AuthUser, code: unknown, target: { folder: unknown; name: unknown; overwrite: boolean }, body: Readable, size: number): Promise<void> {
  const tooLarge = new RemoteError(413, "Files can be up to 500 MB.");
  if (size > maxUploadSize) throw tooLarge;
  const { uploadId } = await ask<{ uploadId: string }>(user, code, { action: "write-start", dir: target.folder, name: target.name, overwrite: target.overwrite });
  const push = (data: Buffer) => ask(user, code, { action: "write-chunk", uploadId, data: data.toString("base64") }, 60_000);
  try {
    let parts: Buffer[] = [];
    let held = 0;
    let total = 0;
    for await (const part of body) {
      total += part.length;
      if (total > maxUploadSize) throw tooLarge;
      parts.push(part);
      held += part.length;
      if (held >= chunkSize) { await push(Buffer.concat(parts)); parts = []; held = 0; }
    }
    if (held > 0) await push(Buffer.concat(parts));
    await ask(user, code, { action: "write-end", uploadId }, 60_000);
  } catch (error) {
    await ask(user, code, { action: "write-cancel", uploadId }).catch(() => undefined);
    throw error;
  }
}
