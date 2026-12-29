import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { lstat, mkdir, readdir, rename, rm, rmdir, stat } from "node:fs/promises";
import { hostname } from "node:os";
import { dirname, join, parse } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { ApiError, fetchTree, makeFolder, openFile, removeFile, removeFolder, reportDone, sendFile, type Tree } from "./api.js";
import { readKnown, saveKnown, type Known, type KnownFile, type Pair } from "./syncstore.js";
import { moveToTrash } from "./trash.js";

type LocalFile = { path: string; size: number; mtimeMs: number };
type RemoteFile = Tree["files"][number];
export type Progress = (done: number, total: number) => void;
/** again: còn việc phải làm lại sớm; problems: file nào chưa đồng bộ được và vì sao */
export type RunResult = { again: boolean; problems: string[]; files: number };

// Phải dừng cặp này và chờ người dùng xử lý, ví dụ thư mục trên máy không còn
export class PausedError extends Error {}

const maxFileSize = 100 * 1024 * 1024;
const transfersAtOnce = 3;
const temporaryPrefix = ".stargate-";
const junkNames = new Set(["desktop.ini", ".ds_store", "thumbs.db"]);
const ignoredFolders = new Set(["node_modules", ".git", ".svn", ".hg", "__pycache__"]);

// 1. Khóa để so tên hai bên: không phân biệt hoa thường, và chữ có dấu trên Mac với Windows ghi khác nhau
const keyOf = (path: string) => path.normalize("NFC").toLowerCase();
const parentOf = (key: string) => (key.includes("/") ? key.slice(0, key.lastIndexOf("/")) : "");
const isUnder = (key: string, folder: string) => key.startsWith(`${folder}/`);
const codeOf = (error: unknown) => (error as NodeJS.ErrnoException).code ?? "";

// 2. Tên dùng được trên mọi hệ điều hành, tên khác thì bỏ qua
const isSafeName = (name: string) => name.length > 0 && name.length <= 200 && !/[<>:"/\\|?*\x00-\x1f]/.test(name) && !/[. ]$/.test(name) && !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name);
const isIgnored = (name: string) => {
  const lower = name.toLowerCase();
  return junkNames.has(lower) || ignoredFolders.has(lower) || lower.startsWith("~$") || lower.startsWith(temporaryPrefix) || lower.endsWith(".tmp") || lower.endsWith(".crdownload");
};

// 3. Những mục không được đụng vào ở cả hai phía, kể cả mọi thứ bên trong
class Blocked {
  private keys = new Set<string>();
  add(key: string) { this.keys.add(key); }
  has(key: string): boolean {
    for (let at = key; at; at = parentOf(at)) if (this.keys.has(at)) return true;
    return false;
  }
  // Thư mục chỉ còn file rác của hệ điều hành thì vẫn coi như trống
  hasUnder(folder: string) { return [...this.keys].some((key) => isUnder(key, folder) && !junkNames.has(key.slice(key.lastIndexOf("/") + 1))); }
}

async function hashFile(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

// 4. Làm nhiều việc cùng lúc nhưng có giới hạn; có lỗi nặng thì dừng, chờ việc đang làm dở xong
async function runTasks(tasks: (() => Promise<void>)[]) {
  const waiting = [...tasks];
  const worker = async () => {
    for (let task = waiting.shift(); task; task = waiting.shift()) {
      try { await task(); } catch (error) { waiting.length = 0; throw error; }
    }
  };
  const failed = (await Promise.allSettled(Array.from({ length: transfersAtOnce }, worker))).find((result) => result.status === "rejected");
  if (failed) throw failed.reason;
}

// 5. Đồng bộ một cặp thư mục một lượt
// So ba bên: máy này, server, và lần trước hai bên giống nhau như thế nào
export async function syncOnce(pair: Pair, onProgress: Progress): Promise<RunResult> {
  const root = pair.path;
  const known: Known = (await readKnown(pair.id)) ?? { inode: "", files: {}, folders: {} };
  const blocked = new Blocked();
  const problems = new Map<string, string>();
  let again = false;

  // 6. Thư mục trên máy không còn thì dừng, không bao giờ hiểu nhầm là người dùng đã xóa hết file
  const rootInfo = await stat(root, { bigint: true }).catch(() => null);
  if (!rootInfo?.isDirectory()) throw new PausedError(`The folder is not there any more: ${root}`);

  const tree = await fetchTree(pair.key);
  const local = { files: new Map<string, LocalFile>(), folders: new Map<string, string>() };
  await scan("");

  // 7. Cùng đường dẫn nhưng là thư mục khác (ổ đĩa chưa gắn, thư mục bị thay) mà lại thiếu file thì cũng dừng
  const inode = String(rootInfo.ino);
  if (known.inode && known.inode !== inode && Object.keys(known.files).some((key) => !local.files.has(key) && !blocked.has(key))) {
    throw new PausedError(`This is not the folder that was synced before: ${root}`);
  }
  known.inode = inode;

  const remote = { files: new Map<string, RemoteFile>(), folders: new Map<string, { id: string; path: string }>() };
  const readRemote = <T extends { path: string }>(items: T[], into: Map<string, T>) => {
    for (const item of items) {
      const names = item.path.split("/");
      const key = keyOf(item.path);
      if (names.some((name) => !isSafeName(name) || isIgnored(name))) blocked.add(key);
      else into.set(key, item);
    }
  };
  readRemote(tree.folders, remote.folders);
  readRemote(tree.files, remote.files);
  // Một bên là file, bên kia là thư mục cùng tên thì không tự quyết được
  for (const key of local.files.keys()) if (remote.folders.has(key)) clash(key);
  for (const key of local.folders.keys()) if (remote.files.has(key)) clash(key);

  await deleteFoldersOnServer();
  await deleteFoldersHere();

  // 8. Tạo thư mục còn thiếu ở mỗi bên, cha trước con sau
  for (const [key, { path }] of [...remote.folders].sort(([a], [b]) => a.length - b.length)) {
    if (local.folders.has(key) || blocked.has(key)) continue;
    await mkdir(join(root, localPath(path)), { recursive: true });
    local.folders.set(key, localPath(path));
  }
  const folderIds = new Map<string, Promise<string>>([["", Promise.resolve(tree.rootId)], ...[...remote.folders].map(([key, { id }]) => [key, Promise.resolve(id)] as [string, Promise<string>])]);
  for (const key of [...local.folders.keys()].sort((a, b) => a.length - b.length)) {
    // Thư mục trên web đã xóa nhưng ở đây còn giữ lại thì không tạo lại trên web
    if (!remote.folders.has(key) && !known.folders[key] && !blocked.has(key)) await serverFolder(key);
  }

  // 9. Xét từng file xem phải làm gì
  const toTrash: string[] = [];
  const tasks: (() => Promise<void>)[] = [];
  let done = 0;
  let lastSave = Date.now();
  const add = (key: string, work: () => Promise<void>) => tasks.push(async () => {
    await guard(key, work);
    onProgress(++done, tasks.length);
    // Lưu dần để tắt máy giữa chừng thì lần sau làm tiếp, không phải làm lại từ đầu
    if (Date.now() - lastSave > 5000) { lastSave = Date.now(); await saveKnown(pair.id, known); }
  });
  for (const key of new Set([...local.files.keys(), ...remote.files.keys(), ...Object.keys(known.files)])) {
    if (blocked.has(key)) continue;
    const here = local.files.get(key);
    const there = remote.files.get(key);
    const before = known.files[key];
    if (!here && !there) { delete known.files[key]; continue; }
    const serverChanged = there !== undefined && there.version !== before?.version;
    const looksSame = here !== undefined && before !== undefined && here.size === before.size && here.mtimeMs === before.mtimeMs;
    if (looksSame && there && !serverChanged) continue;

    add(key, async () => {
      const changedHere = here !== undefined && !looksSame && await isChanged(key, here, before);
      if (here && there) {
        if (!serverChanged) { if (changedHere) await upload(key, here, there); }
        else if (before && !changedHere) await download(key, there, here);
        else await bothChanged(key, here, there);
      } else if (here) {
        // Trên web đã xóa: ở đây không sửa gì thì xóa theo, có sửa thì giữ và gửi lên lại
        if (before && !changedHere) toTrash.push(key);
        else await upload(key, here);
      } else if (there) {
        // Ở đây đã xóa: trên web không đổi gì thì xóa theo, có đổi thì tải về lại
        if (before && !serverChanged) { await removeFile(pair.key, there.id, there.version); delete known.files[key]; }
        else await download(key, there);
      }
    });
  }
  if (tasks.length) onProgress(0, tasks.length);
  try {
    await runTasks(tasks);
    await trashFiles();
    await cleanFolders();
  } finally {
    await saveKnown(pair.id, known);
  }
  const files = Object.keys(known.files).length;
  await reportDone(pair.key, files, Object.keys(known.folders).length);
  return { again, problems: [...problems.values()], files };

  // 10. Đọc mọi file và thư mục trên máy này
  async function scan(folder: string) {
    let entries;
    try {
      entries = await readdir(join(root, folder), { withFileTypes: true });
    } catch (error) {
      if (!folder) throw new PausedError(`The folder cannot be read: ${root}`);
      // Không đọc được thì không biết bên trong có gì, nên không đụng vào
      blocked.add(keyOf(folder));
      if (codeOf(error) !== "ENOENT") problems.set(folder, `${folder}: this folder cannot be read.`);
      else again = true;
      return;
    }
    for (const entry of entries) {
      const path = folder ? `${folder}/${entry.name}` : entry.name;
      const key = keyOf(path);
      // File tải dở do tắt máy giữa chừng, để quá một ngày thì dọn
      if (entry.name.startsWith(temporaryPrefix) && entry.name.endsWith(".part")) {
        const info = await lstat(join(root, path)).catch(() => null);
        if (info && Date.now() - info.mtimeMs > 24 * 60 * 60_000) await rm(join(root, path), { force: true });
      }
      if (isIgnored(entry.name) || (!entry.isDirectory() && !entry.isFile())) { blocked.add(key); continue; }
      if (!isSafeName(entry.name) || local.files.has(key) || local.folders.has(key)) {
        blocked.add(key);
        problems.set(path, `${path}: this name cannot be synced. Rename it.`);
        continue;
      }
      if (entry.isDirectory()) { local.folders.set(key, path); await scan(path); continue; }
      const info = await lstat(join(root, path)).catch(() => null);
      if (!info) { again = true; blocked.add(key); continue; }
      if (info.size > maxFileSize) { blocked.add(key); problems.set(path, `${path}: files over 100 MB are not synced.`); continue; }
      // Vừa mới ghi xong thì chờ thêm một chút, có thể chương trình khác còn đang ghi
      if (Math.abs(Date.now() - info.mtimeMs) < 1500) { again = true; blocked.add(key); continue; }
      local.files.set(key, { path, size: info.size, mtimeMs: info.mtimeMs });
    }
  }

  function clash(key: string) {
    blocked.add(key);
    problems.set(key, `${key}: this is a file on one side and a folder on the other. Rename one of them.`);
  }

  // 11. Đường dẫn trên máy: thư mục cha đã có thì giữ đúng cách viết hoa thường của máy
  function localPath(path: string): string {
    const slash = path.lastIndexOf("/");
    if (slash < 0) return path;
    const parent = path.slice(0, slash);
    return `${local.folders.get(keyOf(parent)) ?? localPath(parent)}/${path.slice(slash + 1)}`;
  }

  // 12. Giờ sửa khác nhưng nội dung y hệt thì không tính là đổi
  async function isChanged(key: string, here: LocalFile, before?: KnownFile): Promise<boolean> {
    if (!before || here.size !== before.size) return true;
    if (here.mtimeMs === before.mtimeMs) return false;
    if (await hashFile(join(root, here.path)) !== before.hash) return true;
    known.files[key] = { ...before, mtimeMs: here.mtimeMs };
    return false;
  }

  // 13. Lỗi của riêng một file thì ghi lại và làm tiếp file khác, lỗi mạng hay mất quyền thì dừng cả lượt
  async function guard(key: string, work: () => Promise<void>) {
    try {
      await work();
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 404 || error.status === 409) { again = true; return; }
        if (error.status === 400 || error.status === 413) { problems.set(key, `${key}: ${error.message}`); return; }
      }
      const code = codeOf(error);
      if (code === "ENOENT") { again = true; return; }
      if (code === "ENOSPC") throw new Error("This computer has no space left.");
      if (!["EBUSY", "EPERM", "EACCES", "ENAMETOOLONG"].includes(code)) throw error;
      problems.set(key, `${key}: ${code === "ENAMETOOLONG" ? "the path is too long for this computer." : "the file is open in another program, or access was denied."}`);
    }
  }

  // 14. Id của thư mục trên server, chưa có thì tạo; nhiều file cùng cần thì chỉ tạo một lần
  function serverFolder(key: string): Promise<string> {
    let id = folderIds.get(key);
    if (!id) {
      const path = local.folders.get(key)!;
      id = serverFolder(parentOf(key)).then((parentId) => makeFolder(pair.key, parentId, path.slice(path.lastIndexOf("/") + 1).normalize("NFC")));
      folderIds.set(key, id);
      remote.folders.set(key, { id: "", path });
    }
    return id;
  }

  async function upload(key: string, here: LocalFile, there?: RemoteFile) {
    const path = join(root, here.path);
    const info = await stat(path);
    let hash = createHash("sha256");
    const target: Record<string, string> = there ? { fileId: there.id, version: there.version } : { folderId: await serverFolder(parentOf(key)), name: here.path.slice(here.path.lastIndexOf("/") + 1) };
    const { version } = await sendFile(pair.key, target, { path, size: info.size, onData: (chunk) => hash.update(chunk), restart: () => { hash = createHash("sha256"); } });
    // Ghi giờ sửa lúc trước khi gửi: file bị sửa trong lúc gửi thì lần sau sẽ nhận ra
    known.files[key] = { version, size: info.size, mtimeMs: info.mtimeMs, hash: hash.digest("hex") };
  }

  // 15. Tải về file tạm, đủ rồi mới thay file thật, và chỉ thay khi file thật vẫn như lúc quét
  async function fetchToTemporary(there: RemoteFile, folder: string) {
    const temporary = join(folder, `${temporaryPrefix}${randomUUID()}.part`);
    const hash = createHash("sha256");
    let size = 0;
    const measure = new Transform({ transform(chunk, _encoding, next) { hash.update(chunk); size += chunk.length; next(null, chunk); } });
    try {
      const response = await openFile(pair.key, there.id);
      await pipeline(response.body ? Readable.fromWeb(response.body as any) : Readable.from([]), measure, createWriteStream(temporary, { flags: "wx" }));
      if (size !== there.size) throw new ApiError(409, "The file changed while it was being downloaded.");
      return { temporary, hash: hash.digest("hex") };
    } catch (error) {
      await rm(temporary, { force: true });
      throw error;
    }
  }

  async function place(key: string, there: RemoteFile, path: string, fetched: { temporary: string; hash: string }, here?: LocalFile) {
    const target = join(root, path);
    try {
      const now = await lstat(target).catch(() => null);
      if (here ? now?.size !== here.size || now.mtimeMs !== here.mtimeMs : now !== null) { again = true; return; }
      await rename(fetched.temporary, target);
    } finally {
      await rm(fetched.temporary, { force: true });
    }
    const info = await stat(target);
    known.files[key] = { version: there.version, size: info.size, mtimeMs: info.mtimeMs, hash: fetched.hash };
  }

  async function download(key: string, there: RemoteFile, here?: LocalFile) {
    const path = here?.path ?? localPath(there.path);
    await place(key, there, path, await fetchToTemporary(there, dirname(join(root, path))), here);
  }

  // 16. Hai bên cùng đổi: nội dung giống nhau thì thôi, khác thì giữ cả hai
  async function bothChanged(key: string, here: LocalFile, there: RemoteFile) {
    const path = join(root, here.path);
    const fetched = await fetchToTemporary(there, dirname(path));
    try {
      if (here.size === there.size && await hashFile(path) === fetched.hash) {
        known.files[key] = { version: there.version, size: here.size, mtimeMs: here.mtimeMs, hash: fetched.hash };
        return;
      }
      const { dir, name, ext } = parse(here.path);
      const label = `${name} (${hostname().replace(/[^\p{L}\p{N}_-]/gu, "") || "computer"} copy ${new Date().toISOString().slice(0, 10)}`;
      let copy = "";
      for (let number = 1; ; number++) {
        copy = `${dir ? `${dir}/` : ""}${label}${number === 1 ? "" : ` ${number}`})${ext}`;
        if (!remote.files.has(keyOf(copy)) && !await lstat(join(root, copy)).catch(() => null)) break;
      }
      await rename(path, join(root, copy));
      problems.set(key, `${here.path}: changed on both sides, so both were kept.`);
      // Bản của máy này mang tên mới, lượt sau sẽ được gửi lên như một file mới
      again = true;
      await place(key, there, here.path, fetched);
    } finally {
      await rm(fetched.temporary, { force: true });
    }
  }

  // 17. Thư mục xóa trên máy: xóa cả cụm trên web, miễn là mọi file bên trong đều là bản máy này đã biết
  async function deleteFoldersOnServer() {
    const gone = Object.keys(known.folders).filter((key) => remote.folders.has(key) && !local.folders.has(key) && !blocked.has(key)).sort((a, b) => a.length - b.length);
    for (const key of gone) {
      if (!remote.folders.has(key)) continue;
      const inside = [...remote.files].filter(([file]) => isUnder(file, key));
      if (blocked.hasUnder(key) || inside.some(([file, { version }]) => known.files[file]?.version !== version)) continue;
      try {
        await removeFolder(pair.key, remote.folders.get(key)!.id, inside.map(([, { version }]) => version));
      } catch (error) {
        if (!(error instanceof ApiError) || (error.status !== 404 && error.status !== 409)) throw error;
        again = true;
        blocked.add(key);
        continue;
      }
      forget(key);
    }
  }

  // 18. Thư mục xóa trên web: đưa cả cụm vào Thùng rác, miễn là ở đây không có gì mới bên trong
  async function deleteFoldersHere() {
    const gone = Object.keys(known.folders).filter((key) => local.folders.has(key) && !remote.folders.has(key) && !blocked.has(key)).sort((a, b) => a.length - b.length);
    const chosen: string[] = [];
    next: for (const key of gone) {
      if (chosen.some((folder) => isUnder(key, folder)) || blocked.hasUnder(key)) continue;
      if ([...local.folders.keys()].some((folder) => isUnder(folder, key) && !known.folders[folder])) continue;
      for (const [file, here] of local.files) {
        if (isUnder(file, key) && (!known.files[file] || await isChanged(file, here, known.files[file]))) continue next;
      }
      chosen.push(key);
    }
    if (!chosen.length) return;
    const left = await moveToTrash(chosen.map((key) => join(root, local.folders.get(key)!)));
    for (const key of chosen) {
      if (left.includes(join(root, local.folders.get(key)!))) { blocked.add(key); problems.set(key, `${key}: could not be moved to the recycle bin.`); }
      else forget(key);
    }
  }

  function forget(folder: string) {
    for (const map of [remote.files, remote.folders, local.files, local.folders] as Map<string, unknown>[]) for (const key of [...map.keys()]) if (key === folder || isUnder(key, folder)) map.delete(key);
    for (const list of [known.files, known.folders] as Record<string, unknown>[]) for (const key of Object.keys(list)) if (key === folder || isUnder(key, folder)) delete list[key];
  }

  // 19. Xóa file theo web, xem lại lần cuối là file vẫn chưa bị sửa
  async function trashFiles() {
    const ready: string[] = [];
    for (const key of toTrash) {
      const here = local.files.get(key)!;
      const now = await lstat(join(root, here.path)).catch(() => null);
      if (now && now.size === here.size && now.mtimeMs === here.mtimeMs) ready.push(key);
      else again = true;
    }
    if (!ready.length) return;
    const left = await moveToTrash(ready.map((key) => join(root, local.files.get(key)!.path)));
    for (const key of ready) {
      if (left.includes(join(root, local.files.get(key)!.path))) problems.set(key, `${key}: could not be moved to the recycle bin.`);
      else { delete known.files[key]; local.files.delete(key); }
    }
  }

  // 20. Nhớ các thư mục hai bên đều có; thư mục web đã xóa mà ở đây đã trống thì bỏ nốt
  async function cleanFolders() {
    for (const [key, path] of [...local.folders].sort(([a], [b]) => b.length - a.length)) {
      if (blocked.has(key)) continue;
      if (remote.folders.has(key)) { known.folders[key] = path; continue; }
      if (await rmdir(join(root, path)).then(() => true, () => false)) delete known.folders[key];
    }
    for (const key of Object.keys(known.folders)) if (!local.folders.has(key) && !blocked.has(key)) delete known.folders[key];
  }
}
