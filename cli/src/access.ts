import { createHmac, scryptSync, timingSafeEqual } from "node:crypto";
import { realpath } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { privateFolder, type Config, type Folder } from "./machine.js";
import { isActive } from "./path.js";

// Lỗi trả về cho người xem trên web, status giống mã lỗi HTTP
export class RequestError extends Error {
  constructor(public status: number, message: string, public reason?: "password") { super(message); }
}

const maxTries = 5;
const maxTriesOfAll = 30;
const tryWindow = 10 * 60_000;
let wrongTries: { userId: string; at: number }[] = [];

// 1. Kiểm tra mật khẩu người xem nhập, sai quá nhiều lần thì bắt chờ
export function checkPassword(config: Config, userId: string, password: string) {
  if (!config.passwordHash || !config.salt) return;
  wrongTries = wrongTries.filter((item) => item.at > Date.now() - tryWindow);
  if (wrongTries.length >= maxTriesOfAll || wrongTries.filter((item) => item.userId === userId).length >= maxTries) {
    throw new RequestError(429, "Too many wrong passwords. Try again in 10 minutes.");
  }
  const saved = Buffer.from(config.passwordHash, "hex");
  if (!timingSafeEqual(scryptSync(password, config.salt, saved.length), saved)) {
    wrongTries.push({ userId, at: Date.now() });
    throw new RequestError(403, "Wrong password. Check it with the owner.", "password");
  }
}

// 2. Quyền xem của một người, ký từ mật khẩu hiện tại nên đổi mật khẩu là quyền cũ hỏng
export function makeGrant(config: Config, userId: string): string {
  return createHmac("sha256", config.grantKey).update(`${userId}:${config.passwordHash ?? ""}`).digest("hex");
}

export function checkGrant(config: Config, userId: string, grant: unknown) {
  const right = Buffer.from(makeGrant(config, userId));
  const given = Buffer.from(typeof grant === "string" ? grant : "");
  if (given.length !== right.length || !timingSafeEqual(given, right)) {
    throw new RequestError(403, "The password of this computer changed. Enter it again.", "password");
  }
}

export const activeFolders = (config: Config) => (config.folders ?? []).filter((folder) => folder.read && isActive(folder));

// 3. path có nằm trong root không, Windows không phân biệt chữ hoa chữ thường
const key = (path: string) => (process.platform === "win32" ? path.toLowerCase() : path);
function inside(root: string, path: string): boolean {
  const start = key(root);
  return key(path) === start || key(path).startsWith(start.endsWith(sep) ? start : start + sep);
}

// 4. Thư mục chia sẻ chứa path, có nhiều cái lồng nhau thì lấy cái sát nhất
export function findShare(config: Config, path: string): Folder | undefined {
  return activeFolders(config)
    .filter((folder) => inside(folder.path, path))
    .sort((a, b) => b.path.length - a.path.length)[0];
}

// 5. Đổi đường dẫn người xem gửi tới thành đường dẫn thật, ngoài phạm vi chia sẻ thì từ chối
// Kiểm tra trước khi chạm vào ổ đĩa, rồi kiểm tra lại sau khi đi hết các lối tắt
export async function locate(config: Config, input: unknown): Promise<{ real: string; share: Folder }> {
  const denied = new RequestError(403, "This item is not shared, or the time is up.");
  if (typeof input !== "string" || input.includes("\0") || !isAbsolute(input)) throw denied;
  const path = resolve(input);
  const share = findShare(config, path);
  if (!share) throw denied;

  const realRoot = await realpath(share.path);
  const real = await realpath(path);
  if (!inside(realRoot, real) || inside(await realpath(privateFolder), real)) throw denied;

  // Lối tắt có thể dẫn sang một thư mục con có quyền khác, nên hỏi lại quyền theo đường dẫn thật
  const target = findShare(config, join(share.path, relative(realRoot, real)));
  if (!target) throw denied;
  return { real, share: target };
}
