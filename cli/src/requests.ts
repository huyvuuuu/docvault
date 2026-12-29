import { randomUUID } from "node:crypto";
import { lstat, open, readdir, rename, rm, stat, type FileHandle } from "node:fs/promises";
import { basename, join } from "node:path";
import { activeFolders, checkGrant, checkPassword, findShare, locate, makeGrant, RequestError } from "./access.js";
import { readConfig, type Config } from "./machine.js";

type Request = { action: string; user: { id: string; name: string; code: string }; grant?: string; [key: string]: unknown };
type Upload = { userId: string; dir: string; name: string; overwrite: boolean; temporary: string; handle: FileHandle; lastUsed: number };

const maxItems = 5000;
const maxChunk = 1024 * 1024;
const uploads = new Map<string, Upload>();

// 1. Trả lời một yêu cầu của người xem, cấu hình đọc lại mỗi lần nên đổi quyền là có tác dụng ngay
export async function answer(request: Request): Promise<unknown> {
  const config = await readConfig();
  if (request.action === "open") return openMachine(config, request);
  checkGrant(config, request.user.id, request.grant);
  switch (request.action) {
    case "info": return { expiresAt: lastExpiry(config) };
    case "list": return list(config, request.path);
    case "stat": return about(config, request.path);
    case "read": return read(config, request);
    case "write-start": return startWrite(config, request);
    case "write-chunk": return writeChunk(request);
    case "write-end": return endWrite(config, request);
    case "write-cancel": return cancelWrite(request);
    default: throw new RequestError(400, "This version of the Stargate CLI cannot do that. Update it.");
  }
}

// 2. Người xem nhập mã, máy có mật khẩu mà họ chưa nhập thì báo cần mật khẩu
function openMachine(config: Config, { user, password }: Request) {
  if (config.passwordHash && typeof password !== "string") return { needsPassword: true };
  checkPassword(config, user.id, String(password ?? ""));
  if (activeFolders(config).length === 0) throw new RequestError(404, "This computer is not sharing anything right now.");
  console.log(`${new Date().toLocaleTimeString("vi-VN")} ${user.name} (${user.code}) đã mở máy này.`);
  return { grant: makeGrant(config, user.id), expiresAt: lastExpiry(config) };
}

// 3. Thời điểm mục cuối cùng hết hạn, không còn gì thì null
function lastExpiry(config: Config): string | null {
  return activeFolders(config).map((folder) => folder.expiresAt!).sort().at(-1) ?? null;
}

// 4. Không có path thì trả các mục được chia sẻ, có thì trả các mục bên trong thư mục đó
async function list(config: Config, path: unknown) {
  if (path === undefined) {
    const items = await Promise.all(activeFolders(config).map((folder) => describe(config, folder.path, basename(folder.path) || folder.path)));
    return { items: items.filter((item) => item !== null), truncated: false };
  }
  await locate(config, path);
  const folder = String(path);
  const entries = (await readdir(folder, { withFileTypes: true })).filter((entry) => entry.isDirectory() || entry.isFile());
  const items = await Promise.all(entries.slice(0, maxItems).map((entry) => describe(config, join(folder, entry.name), entry.name)));
  return { items: items.filter((item) => item !== null), truncated: entries.length > maxItems };
}

// 5. Thông tin một mục, không đọc được thì bỏ qua mục đó
async function describe(config: Config, path: string, name: string) {
  try {
    const info = await stat(path);
    return { path, name, kind: info.isDirectory() ? "folder" : "file", size: info.size, modifiedAt: info.mtime.toISOString(), writable: findShare(config, path)?.write ?? false };
  } catch {
    return null;
  }
}

async function about(config: Config, path: unknown) {
  const { real } = await locate(config, path);
  const info = await stat(real);
  if (!info.isFile()) throw new RequestError(400, "This is not a file.");
  return { name: basename(real), size: info.size, version: `${info.size}-${info.mtimeMs}` };
}

// 6. Đọc một khúc của file, file bị đổi giữa chừng thì báo lỗi thay vì trả nội dung lẫn lộn
async function read(config: Config, { path, offset, length, version }: Request) {
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || Number(offset) < 0 || Number(length) < 1 || Number(length) > maxChunk) throw new RequestError(400, "Invalid read.");
  const { real } = await locate(config, path);
  const handle = await open(real, "r");
  try {
    const info = await handle.stat();
    if (`${info.size}-${info.mtimeMs}` !== version) throw new RequestError(409, "The file changed while it was being read. Try again.");
    const buffer = Buffer.alloc(Number(length));
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, Number(offset));
    return { data: buffer.subarray(0, bytesRead).toString("base64") };
  } finally {
    await handle.close();
  }
}

// 7. Nhận file: ghi vào file tạm trong cùng thư mục, đủ rồi mới đổi thành tên thật
async function startWrite(config: Config, { user, dir, name, overwrite }: Request) {
  const fileName = checkName(name);
  const { real } = await writableFolder(config, String(dir), fileName, overwrite === true);
  const id = randomUUID();
  const temporary = join(real, `.stargate-${id}.part`);
  uploads.set(id, { userId: user.id, dir: String(dir), name: fileName, overwrite: overwrite === true, temporary, handle: await open(temporary, "wx"), lastUsed: Date.now() });
  return { uploadId: id };
}

async function writeChunk(request: Request) {
  const upload = findUpload(request);
  const data = Buffer.from(String(request.data ?? ""), "base64");
  await upload.handle.writeFile(data);
  upload.lastUsed = Date.now();
  return {};
}

// 8. Hỏi lại quyền trước khi đặt tên thật, vì hạn có thể hết trong lúc gửi
async function endWrite(config: Config, request: Request) {
  const upload = findUpload(request);
  uploads.delete(String(request.uploadId));
  try {
    await upload.handle.close();
    const { real } = await writableFolder(config, upload.dir, upload.name, upload.overwrite);
    await rename(upload.temporary, join(real, upload.name));
  } catch (error) {
    await rm(upload.temporary, { force: true });
    throw error;
  }
  console.log(`${new Date().toLocaleTimeString("vi-VN")} ${request.user.name} (${request.user.code}) đã gửi vào: ${join(upload.dir, upload.name)}`);
  return {};
}

async function cancelWrite(request: Request) {
  findUpload(request);
  await dropUpload(String(request.uploadId));
  return {};
}

function findUpload({ uploadId, user }: Request): Upload {
  const upload = uploads.get(String(uploadId));
  if (!upload || upload.userId !== user.id) throw new RequestError(404, "This upload was stopped. Try again.");
  return upload;
}

async function dropUpload(id: string) {
  const upload = uploads.get(id);
  if (!upload) return;
  uploads.delete(id);
  await upload.handle.close().catch(() => undefined);
  await rm(upload.temporary, { force: true }).catch(() => undefined);
}

// 9. Bỏ các file gửi dở: khi mất kết nối thì bỏ hết, bình thường thì bỏ cái im quá 2 phút
export async function dropUploads(idleMs = 0) {
  const old = [...uploads].filter(([, upload]) => Date.now() - upload.lastUsed >= idleMs);
  await Promise.all(old.map(([id]) => dropUpload(id)));
}

// 10. Thư mục phải cho sửa, và file cùng tên chỉ bị thay khi người gửi đã đồng ý
async function writableFolder(config: Config, dir: string, name: string, overwrite: boolean) {
  const { real, share } = await locate(config, dir);
  const readOnly = new RequestError(403, "This folder is read only.");
  if (!share.write) throw readOnly;
  if (!(await stat(real)).isDirectory()) throw new RequestError(400, "This is not a folder.");
  if (!findShare(config, join(dir, name))?.write) throw readOnly;
  const old = await lstat(join(real, name)).catch(() => null);
  if (old && !old.isFile()) throw new RequestError(409, `${name} already exists and is not a file.`);
  if (old && !overwrite) throw new RequestError(409, `${name} already exists.`);
  return { real };
}

// 11. Tên file không được chứa đường dẫn hay ký tự đặc biệt của Windows
function checkName(name: unknown): string {
  const bad = typeof name !== "string" || name.length === 0 || name.length > 200 || /[<>:"/\\|?*\x00-\x1f]/.test(name) || /^\.+$|[. ]$/.test(name) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name);
  if (bad) throw new RequestError(400, "This file name cannot be used on the other computer.");
  return name;
}
