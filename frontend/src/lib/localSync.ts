import { apiFetch } from "./api";

type TreeFile = { id: string; name: string };
type TreeFolder = { id?: string; name: string; files?: TreeFile[]; children?: TreeFolder[] };
type Tree = { folders?: TreeFolder[]; rootFiles?: TreeFile[] };

// What the last sync saw inside the linked folder: canonical key -> path relative to the linked folder.
export type SyncState = { files: Record<string, string>; folders: Record<string, string> };
export type SyncResult = {
  state: SyncState;
  downloaded: number;
  uploaded: number;
  removed: number;
  /** Items deleted on this computer that this run moved to Trash in Stargate. */
  trashed: number;
  /** Files left out because they are over the 100 MB limit. */
  skipped: number;
  /** True when this run created the workspace folder, so the tree needs a refresh. */
  created: boolean;
  /** Id of the workspace folder this local folder is linked to. */
  folderId: string;
  /** Ids of the linked folder and every folder inside it. */
  syncedFolderIds: string[];
};

export const emptySyncState: SyncState = { files: {}, folders: {} };

/** The linked folder itself no longer exists on this computer (deleted, or moved away). */
export class LocalFolderGoneError extends Error {
  constructor(name: string) { super(`"${name}" no longer exists on this computer.`); }
}

// Moves a workspace folder, and everything in it, to Trash.
export async function trashServerFolder(folderId: string, token: string): Promise<void> {
  const response = await apiFetch(`/api/workspaces/folders/${folderId}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok && response.status !== 404) throw new Error(await readError(response, "Unable to move the folder to Trash"));
}

// Bỏ qua file rác hệ thống và thư mục như .git, node_modules
const ignoredNames = new Set(["desktop.ini", ".DS_Store", "Thumbs.db"]);
const ignoredDirectories = new Set(["node_modules", ".git", ".svn", ".hg", "__pycache__"]);
const shouldIgnore = (name: string, kind: "file" | "directory") =>
  (kind === "directory" ? ignoredDirectories.has(name) : ignoredNames.has(name) || name.startsWith("~$") || name.endsWith(".tmp") || name.endsWith(".crdownload"));

// Giới hạn: 100 MB một file, 8 file hoặc 40 MB một lô
// One request carries a handful of files from the same folder; the server accepts 100 MB per file.
const maxUploadBytes = 100 * 1024 * 1024;
const batchFileLimit = 8;
const batchByteLimit = 40 * 1024 * 1024;

export type SyncProgress = { phase: "downloading" | "uploading"; done: number };

// safeSegment: thay ký tự cấm trên ổ đĩa bằng _
// canonical: khoá so sánh viết thường
// Server names can contain characters a local file system does not allow.
const forbiddenChars = '<>:"/\\|?*';
const safeSegment = (name: string) => [...name].map((char) => (char.charCodeAt(0) < 32 || forbiddenChars.includes(char) ? "_" : char)).join("").replace(/[. ]+$/, "") || "_";
const canonical = (path: string) => path.toLowerCase();

// readError: lấy message của server, hoặc câu mặc định + mã
async function readError(response: Response, fallback: string): Promise<string> {
  const body = (await response.json().catch(() => ({}))) as { message?: string };
  return body.message ?? `${fallback} (${response.status})`;
}

// isNotFound: lỗi "không có" của File System Access API
const isNotFound = (error: unknown) => error instanceof DOMException && (error.name === "NotFoundError" || error.name === "TypeMismatchError");

// directoryAt: đi xuống theo từng đoạn, có thể tạo
async function directoryAt(root: FileSystemDirectoryHandle, segments: string[], create: boolean): Promise<FileSystemDirectoryHandle> {
  let directory = root;
  for (const segment of segments) directory = await directory.getDirectoryHandle(segment, { create });
  return directory;
}

// listEntries: liệt kê mục trong một thư mục
async function listEntries(directory: FileSystemDirectoryHandle): Promise<FileSystemHandle[]> {
  const entries: FileSystemHandle[] = [];
  for await (const entry of (directory as unknown as { values(): AsyncIterable<FileSystemHandle> }).values()) entries.push(entry);
  return entries;
}

// removeLocal: tìm thư mục cha, xoá mục; không có → false
async function removeLocal(root: FileSystemDirectoryHandle, path: string, recursive: boolean): Promise<boolean> {
  const segments = path.split("/");
  const name = segments.pop() as string;
  try {
    const parent = await directoryAt(root, segments, false);
    await parent.removeEntry(name, { recursive });
    return true;
  } catch (error) {
    if (isNotFound(error)) return false;
    throw error;
  }
}

// scanLocal: đi đệ quy thư mục máy, ghi khoá file và thư mục
// Every file and folder inside the linked folder on this computer, keyed like SyncState.
async function scanLocal(directory: FileSystemDirectoryHandle, prefix: string, found: { files: Set<string>; folders: Set<string> }): Promise<void> {
  for (const entry of await listEntries(directory)) {
    if (shouldIgnore(entry.name, entry.kind)) continue;
    const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.kind === "directory") {
      found.folders.add(canonical(relativePath));
      await scanLocal(entry as FileSystemDirectoryHandle, relativePath, found);
    } else {
      found.files.add(canonical(relativePath));
    }
  }
}

// isInside: khoá này nằm trong thư mục kia không
const isInside = (key: string, folderKey: string) => key.startsWith(`${folderKey}/`);

// findFolderById: tìm đệ quy một thư mục trong cây server
function findFolderById(folders: TreeFolder[] | undefined, id: string): TreeFolder | undefined {
  for (const folder of folders ?? []) {
    if (folder.id === id) return folder;
    const inside = findFolderById(folder.children, id);
    if (inside) return inside;
  }
  return undefined;
}

// PushContext: workspace, header, tên thư mục server, bảng file/thư mục đã có, bộ đếm
type PushContext = {
  workspaceId: string;
  headers: Record<string, string>;
  /** Server-side name of the linked folder, prepended to every path sent to the server. */
  serverPrefix: string;
  files: Record<string, string>;
  folders: Record<string, string>;
  skipped: string[];
  uploadedFiles: number;
  onProgress?: (progress: SyncProgress) => void;
};

// pushDirectory: liệt kê, bỏ mục rác, thư mục trước
// Thư mục chưa có trên server → ensure-path, ghi nhận, đệ quy vào trong
// File đã có, rỗng → bỏ; > 100 MB → ghi vào skipped; còn lại → chờ gửi
async function pushDirectory(directory: FileSystemDirectoryHandle, prefix: string, context: PushContext): Promise<number> {
  let uploaded = 0;
  const pending: Array<{ file: File; relativePath: string; key: string; serverPath: string }> = [];
  const entries = (await listEntries(directory))
    .filter((entry) => !shouldIgnore(entry.name, entry.kind))
    .sort((left, right) => Number(right.kind === "directory") - Number(left.kind === "directory") || left.name.localeCompare(right.name));

  for (const entry of entries) {
    const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
    const key = canonical(relativePath);
    const serverPath = `${context.serverPrefix}/${relativePath}`;

    if (entry.kind === "directory") {
      if (!context.folders[key]) {
        const response = await apiFetch(`/api/workspaces/${context.workspaceId}/folders/ensure-path`, {
          method: "POST",
          headers: { ...context.headers, "Content-Type": "application/json" },
          body: JSON.stringify({ relativePath: serverPath }),
        });
        if (!response.ok) throw new Error(await readError(response, "Folder sync failed"));
        context.folders[key] = relativePath;
        uploaded += 1;
      }
      uploaded += await pushDirectory(entry as FileSystemDirectoryHandle, relativePath, context);
      continue;
    }

    if (context.files[key]) continue;
    const file = await (entry as FileSystemFileHandle).getFile();
    if (file.size === 0) continue;
    if (file.size > maxUploadBytes) { context.skipped.push(relativePath); continue; }
    pending.push({ file, relativePath, key, serverPath });
  }

  // flush: một FormData với nhiều file và relativePaths, POST uploads
  // Ghi nhận các file đã lên, cộng đếm, báo tiến trình
  // Gom lô: đầy 8 file hoặc quá 40 MB thì gửi
  // Files are sent in small batches, folder by folder, so a large folder does not mean thousands of requests.
  let batch: typeof pending = [];
  let batchBytes = 0;
  const flush = async () => {
    if (!batch.length) return;
    const formData = new FormData();
    for (const item of batch) {
      formData.append("files", item.file, item.file.name);
      formData.append("relativePaths", item.serverPath);
    }
    const response = await apiFetch(`/api/workspaces/${context.workspaceId}/uploads`, { method: "POST", headers: context.headers, body: formData });
    if (!response.ok) throw new Error(await readError(response, "Upload failed"));
    for (const item of batch) context.files[item.key] = item.relativePath;
    uploaded += batch.length;
    context.uploadedFiles += batch.length;
    context.onProgress?.({ phase: "uploading", done: context.uploadedFiles });
    batch = [];
    batchBytes = 0;
  };
  for (const item of pending) {
    if (batch.length >= batchFileLimit || (batch.length > 0 && batchBytes + item.file.size > batchByteLimit)) await flush();
    batch.push(item);
    batchBytes += item.file.size;
  }
  await flush();
  return uploaded;
}

// runSync: tham số (handle, tên, folderId, workspace, token, previous, callback)
/**
 * Keeps one local folder and one workspace folder identical. The workspace folder is
 * found by `folderId` when the link already exists, otherwise it is created from `linkName`.
 */
export async function runSync(options: {
  root: FileSystemDirectoryHandle;
  linkName: string;
  folderId?: string;
  workspaceId: string;
  token: string;
  previous: SyncState;
  /** Called as soon as the workspace folder exists, before any file is moved. */
  onLinked?: (folderId: string) => void;
  onProgress?: (progress: SyncProgress) => void;
}): Promise<SyncResult> {
  const { root, linkName, folderId, workspaceId, token, previous, onLinked, onProgress } = options;
  const headers = { Authorization: `Bearer ${token}` };

  // Đọc thư mục máy trước; không có → LocalFolderGoneError
  // Checked before anything else, so a deleted folder is never mistaken for an empty one.
  try {
    await listEntries(root);
  } catch (error) {
    if (isNotFound(error)) throw new LocalFolderGoneError(linkName);
    throw error;
  }

  // loadTree: GET /tree; findByName: thư mục gốc cùng tên (không phân biệt hoa thường)
  const loadTree = async (): Promise<Tree> => {
    const response = await apiFetch(`/api/workspaces/${workspaceId}/tree`, { headers });
    if (!response.ok) throw new Error(await readError(response, "Unable to load workspace tree"));
    return (await response.json()) as Tree;
  };
  const findByName = (tree: Tree, name: string) => tree.folders?.find((folder) => canonical(folder.name) === canonical(name));

  // Đã liên kết → tìm theo id; mất → lỗi
  // Lần đầu → chọn tên chưa dùng (thêm số), ensure-path, tải lại cây, tìm
  // Báo onLinked(id)
  let tree = await loadTree();
  let linked: TreeFolder | undefined;
  let created = false;
  if (folderId) {
    linked = findFolderById(tree.folders, folderId);
    if (!linked) throw new Error(`The folder "${linkName}" was removed from Stargate. Stop syncing it, then link the folder again.`);
  } else {
    // A new link is a new folder, even when a folder with this name already exists (for example one that
    // used to be synced): the new one gets a number after its name.
    let serverName = linkName;
    for (let number = 2; findByName(tree, serverName); number += 1) serverName = `${linkName} (${number})`;
    const response = await apiFetch(`/api/workspaces/${workspaceId}/folders/ensure-path`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ relativePath: serverName }),
    });
    if (!response.ok) throw new Error(await readError(response, "Unable to create the folder in Stargate"));
    created = true;
    tree = await loadTree();
    linked = findByName(tree, serverName);
  }
  if (!linked?.id) throw new Error("Unable to find the linked folder in Stargate.");
  onLinked?.(linked.id);

  // visit: đi cây server của thư mục liên kết
  // Ghi khoá → đường dẫn và khoá → id cho file và thư mục
  const serverFiles: Record<string, string> = {};
  const serverFolders: Record<string, string> = {};
  const fileIds: Record<string, string> = {};
  const folderIds: Record<string, string> = {};
  const syncedFolderIds: string[] = [linked.id];
  const visit = (folder: TreeFolder, parent: string) => {
    for (const file of folder.files ?? []) {
      const filePath = parent ? `${parent}/${safeSegment(file.name)}` : safeSegment(file.name);
      serverFiles[canonical(filePath)] = filePath;
      fileIds[canonical(filePath)] = file.id;
    }
    for (const child of folder.children ?? []) {
      const childPath = parent ? `${parent}/${safeSegment(child.name)}` : safeSegment(child.name);
      serverFolders[canonical(childPath)] = childPath;
      if (child.id) { syncedFolderIds.push(child.id); folderIds[canonical(childPath)] = child.id; }
      visit(child, childPath);
    }
  };
  visit(linked, "");

  // previous có mà server không còn → xoá ở máy
  // Thư mục: sâu nhất trước
  // Items that were on the server last time but are gone now (deleted or moved to Trash).
  let removed = 0;
  for (const [key, path] of Object.entries(previous.files)) {
    if (!serverFiles[key] && (await removeLocal(root, path, false))) removed += 1;
  }
  const goneFolders = Object.entries(previous.folders)
    .filter(([key]) => !serverFolders[key])
    .sort((left, right) => right[1].split("/").length - left[1].split("/").length);
  for (const [, path] of goneFolders) {
    if (await removeLocal(root, path, true)) removed += 1;
  }

  // Quét máy
  // Thư mục: previous có, server có, máy không → DELETE trên server (chỉ cái trên cùng)
  // Bỏ con của thư mục đã xoá khỏi danh sách server
  // File: previous có, máy không → DELETE trên server
  // Items that were here last time but were deleted on this computer go to Trash in Stargate,
  // instead of being downloaded again. Trash keeps them for 30 days.
  const local = { files: new Set<string>(), folders: new Set<string>() };
  await scanLocal(root, "", local);
  let trashed = 0;
  {
    const trashOnServer = async (kind: "files" | "folders", id: string) => {
      const response = await apiFetch(`/api/workspaces/${kind}/${id}`, { method: "DELETE", headers });
      if (!response.ok && response.status !== 404) throw new Error(await readError(response, "Unable to move a deleted item to Trash"));
    };
    // Deleting a folder takes everything inside it, so only the top-most missing folders are sent.
    const goneHere = Object.keys(previous.folders)
      .filter((key) => serverFolders[key] && !local.folders.has(key))
      .sort((left, right) => left.split("/").length - right.split("/").length);
    const trashedFolders: string[] = [];
    for (const key of goneHere) {
      if (trashedFolders.some((parent) => isInside(key, parent))) continue;
      await trashOnServer("folders", folderIds[key]);
      trashedFolders.push(key);
      trashed += 1;
    }
    for (const key of Object.keys(serverFolders)) {
      if (trashedFolders.some((parent) => key === parent || isInside(key, parent))) delete serverFolders[key];
    }
    for (const key of Object.keys(serverFiles)) {
      if (trashedFolders.some((parent) => isInside(key, parent))) { delete serverFiles[key]; continue; }
      if (previous.files[key] && !local.files.has(key)) {
        await trashOnServer("files", fileIds[key]);
        delete serverFiles[key];
        trashed += 1;
      }
    }
  }

  // Tạo đủ thư mục server ở máy
  // File lần trước đã có → bỏ qua
  // Máy đã có và không rỗng → bỏ qua
  // Còn lại → tải về, ghi bằng createWritable, báo tiến trình
  // Server -> local.
  let downloaded = 0;
  for (const folderPath of Object.values(serverFolders)) await directoryAt(root, folderPath.split("/"), true);
  for (const [key, filePath] of Object.entries(serverFiles)) {
    // A file this computer already had is never fetched again: if it is missing now, it was deleted here
    // while this run was going, and the next run moves it to Trash.
    if (previous.files[key]) continue;
    const segments = filePath.split("/");
    const name = segments.pop() as string;
    const directory = await directoryAt(root, segments, true);
    try {
      const existing = await (await directory.getFileHandle(name)).getFile();
      if (existing.size > 0) continue;
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
    const response = await apiFetch(`/api/workspaces/files/${fileIds[key]}/download`, { headers });
    if (!response.ok) throw new Error(await readError(response, "Download failed"));
    const writable = await (await directory.getFileHandle(name, { create: true })).createWritable();
    await writable.write(await response.blob());
    await writable.close();
    downloaded += 1;
    onProgress?.({ phase: "downloading", done: downloaded });
  }

  // Đẩy từ máy lên (pushDirectory)
  // Trả state mới và các con số
  // Local -> server.
  const context: PushContext = { workspaceId, headers, serverPrefix: linked.name, files: { ...serverFiles }, folders: { ...serverFolders }, skipped: [], uploadedFiles: 0, onProgress };
  const uploaded = await pushDirectory(root, "", context);

  return { state: { files: context.files, folders: context.folders }, downloaded, uploaded, removed, trashed, created, skipped: context.skipped.length, folderId: linked.id, syncedFolderIds };
}
