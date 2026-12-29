// Lấy thư viện file, đường dẫn, randomUUID, các hàm repository, kho file và hàm đánh chỉ mục
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { createFile, findFileById, findFilesByWorkspace, moveFile, renameFile, softDeleteFile, updateFileVisibility } from "../respository/file.repository";
import { createFolder, findChildFolder, findFolderById, findFoldersByWorkspace, publishFolderAncestors, workspaceExists } from "../respository/folder.repository";
import type { FileRecord } from "../types/file";
import type { FolderRecord } from "../types/folder";
import { createTrashItem } from "../respository/trash.repository";
import { indexInBackground } from "./document-index.service";
import { newStorageKey, storage } from "./storage.service";

// Khai báo kiểu dữ liệu gửi cho frontend (camelCase):
// TreeFile: một file; TreeFolder: một thư mục chứa files và children (thư mục con)
// WorkspaceTree: { folders: thư mục ở gốc, rootFiles: file ở gốc }
type TreeFile = {
  id: string;
  name: string;
  type: "pdf" | "docx" | "xlsx" | "pptx" | "png" | "jpg" | "md" | "zip" | "other";
  size: string;
  date: string;
  visibility: "public" | "private";
  sortOrder: number;
  linkOn?: boolean;
};

type TreeFolder = {
  id: string;
  name: string;
  defaultOpen: boolean;
  date: string;
  visibility: "public" | "private";
  linkOn?: boolean;
  files: TreeFile[];
  children: TreeFolder[];
};

export type WorkspaceTree = {
  folders: TreeFolder[];
  rootFiles: TreeFile[];
};

export class FileError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

// getDownloadableFile: tìm file theo id; không có → 404
export async function getDownloadableFile(fileId: string): Promise<FileRecord> {
  const file = await findFileById(fileId);
  if (!file) throw new FileError(404, "File not found.");
  return file;
}

// updateWorkspaceFile, nhánh đổi tên: trim, rỗng → 400
// renameFile; không thấy → 404
export async function updateWorkspaceFile(fileId: string, input: { name?: unknown; visibility?: unknown; folderId?: unknown; placement?: unknown }): Promise<FileRecord> {
  if (typeof input.name === "string") {
    const name = input.name.trim();
    if (!name) throw new FileError(400, "File name is required.");
    const file = await renameFile(fileId, name);
    if (!file) throw new FileError(404, "File not found.");
    return file;
  }
  // Nhánh quyền: chỉ nhận "public"/"private"
  // updateFileVisibility; không thấy → 404
  // Public và nằm trong thư mục → publishFolderAncestors
  if (input.visibility === "public" || input.visibility === "private") {
    const file = await updateFileVisibility(fileId, input.visibility);
    if (!file) throw new FileError(404, "File not found.");
    if (input.visibility === "public" && file.folder_id) {
      await publishFolderAncestors(file.folder_id);
    }
    return file;
  }
  // Nhánh di chuyển: folderId là null hoặc chuỗi
  // Đọc file nguồn; có thư mục đích thì phải cùng workspace, không thì 400
  // moveFile với placement top (mặc định) hoặc bottom
  if (input.folderId === null || typeof input.folderId === "string") {
    const source = await findFileById(fileId);
    if (!source) throw new FileError(404, "File not found.");
    if (input.folderId) {
      const folder = await findFolderById(input.folderId);
      if (!folder || folder.workspace_id !== source.workspace_id) throw new FileError(400, "Destination folder does not belong to this workspace.");
    }
    const file = await moveFile(source, input.folderId, input.placement === "bottom" ? "bottom" : "top");
    if (!file) throw new FileError(404, "File not found.");
    return file;
  }
  // Không có trường nào hợp lệ → 400
  throw new FileError(400, "Provide a file name or visibility.");
}

// deleteWorkspaceFile: đọc file, softDeleteFile; không được → 404
// createTrashItem ghi vào thùng rác
export async function deleteWorkspaceFile(fileId: string, userId: string): Promise<void> {
  const file = await findFileById(fileId);
  if (!file || !(await softDeleteFile(fileId))) throw new FileError(404, "File not found.");
  await createTrashItem(file.workspace_id, "file", file.id, userId);
}

// Không có workspace → 404
// Lấy mọi file chưa xoá
// File công khai nằm trong thư mục → đánh dấu công khai cả thư mục cha (ghi vào database)
export async function getWorkspaceTree(workspaceId: string, includePrivate = true): Promise<WorkspaceTree> {
  if (!(await workspaceExists(workspaceId))) {
    throw new FileError(404, "Workspace not found.");
  }

  const allFiles = await findFilesByWorkspace(workspaceId);
  for (const file of allFiles) {
    if (file.visibility === "public" && file.folder_id) {
      await publishFolderAncestors(file.folder_id);
    }
  }
  // Lấy mọi thư mục chưa xoá
  // Là chủ → giữ hết; không phải chủ → chỉ file public và những thư mục cần hiện
  const allFolders = await findFoldersByWorkspace(workspaceId);
  const files = allFiles.filter((file) => includePrivate || file.visibility === "public");
  const folders = includePrivate ? allFolders : visibleFoldersForSharedWorkspace(allFolders, files);
  // Tạo Map nodes: id → thư mục (kèm files và children rỗng)
  // Đẩy từng file vào files của thư mục chứa nó
  const nodes = new Map<string, TreeFolder>();

  folders.forEach((folder) => {
    nodes.set(folder.id, { ...toTreeFolder(folder), files: [], children: [] });
  });

  files.forEach((file) => {
    const treeFile = toTreeFile(file);
    if (file.folder_id && nodes.has(file.folder_id)) {
      nodes.get(file.folder_id)?.files.push(treeFile);
    }
  });

  // Với mỗi thư mục: có cha → đẩy vào children của cha; không có → vào rootFolders
  // Trả { folders: rootFolders, rootFiles: file không có thư mục }
  const rootFolders: TreeFolder[] = [];
  folders.forEach((folder) => {
    const node = nodes.get(folder.id);
    if (!node) {
      return;
    }
    if (folder.parent_folder_id && nodes.has(folder.parent_folder_id)) {
      nodes.get(folder.parent_folder_id)?.children.push(node);
    } else {
      rootFolders.push(node);
    }
  });

  return {
    folders: rootFolders,
    rootFiles: files.filter((file) => !file.folder_id).map(toTreeFile),
  };
}

// Bắt đầu với các thư mục public
// Với mỗi file được thấy: đi ngược từ thư mục chứa nó lên gốc, thêm từng thư mục vào tập
// Trả các thư mục nằm trong tập
function visibleFoldersForSharedWorkspace(folders: FolderRecord[], visibleFiles: FileRecord[]): FolderRecord[] {
  const folderById = new Map(folders.map((folder) => [folder.id, folder]));
  const visibleIds = new Set(
    folders
      .filter((folder) => folder.visibility === "public")
      .map((folder) => folder.id),
  );

  visibleFiles.forEach((file) => {
    let folderId = file.folder_id;
    while (folderId) {
      const folder = folderById.get(folderId);
      if (!folder) break;
      visibleIds.add(folder.id);
      folderId = folder.parent_folder_id;
    }
  });

  return folders.filter((folder) => visibleIds.has(folder.id));
}

// Số file được đẩy lên kho cùng lúc; nhiều quá thì server ít bộ nhớ không chịu nổi
const uploadsAtOnce = 4;

type UploadInput = {
  workspaceId: string;
  parentFolderId: string | null;
  userId: string;
  uploads: Express.Multer.File[];
  relativePaths: string[];
};

// uploadWorkspaceFiles nhận một object, tách ra workspaceId, parentFolderId, userId, uploads (file multer: path, originalname, mimetype, size), relativePaths
// finally: thành công hay lỗi cũng xoá hết file tạm
export async function uploadWorkspaceFiles(input: UploadInput): Promise<void> {
  try {
    await saveUploads(input);
  } finally {
    await Promise.all(input.uploads.map((upload) => fs.promises.rm(upload.path, { force: true })));
  }
}

async function saveUploads({ workspaceId, parentFolderId, userId, uploads, relativePaths }: UploadInput): Promise<void> {
  // Không có workspace → 404
  // Có thư mục cha mà không tìm thấy hoặc thuộc workspace khác → 400
  // Không có file nào → 400
  if (!(await workspaceExists(workspaceId))) {
    throw new FileError(404, "Workspace not found.");
  }
  if (parentFolderId) {
    const parentFolder = await findFolderById(parentFolderId);
    if (!parentFolder || parentFolder.workspace_id !== workspaceId) {
      throw new FileError(400, "Parent folder does not belong to this workspace.");
    }
  }
  if (!uploads.length) {
    throw new FileError(400, "Choose at least one file.");
  }

  // Tạo thư mục trước, lần lượt từng cái: làm cùng lúc thì hai file chung thư mục sẽ tạo ra hai thư mục trùng tên
  // Lấy đường dẫn tương đối, cắt theo / → ["bao-cao", "q1", "a.pdf"]
  // Phần cuối là tên file, phần còn lại là các thư mục
  // folderIds nhớ thư mục đã tìm rồi để khỏi hỏi lại database
  const folderIds = new Map<string, string | null>();
  const startedAt = Date.now();
  const waiting: { upload: Express.Multer.File; name: string; folderId: string | null; sortOrder: number }[] = [];
  for (const [index, upload] of uploads.entries()) {
    const relativePath = relativePaths[index] || upload.originalname;
    const pathParts = relativePath.replaceAll("\\", "/").split("/").filter(Boolean);
    const name = pathParts.pop() || upload.originalname;
    const folderPath = pathParts.join("/");
    if (!folderIds.has(folderPath)) folderIds.set(folderPath, await ensureFolderPath(workspaceId, parentFolderId, pathParts, userId));
    waiting.push({ upload, name, folderId: folderIds.get(folderPath) ?? null, sortOrder: startedAt + index });
  }

  // Lưu một file: chép file tạm vào kho dưới khoá files/<uuid>, rồi thêm một dòng vào bảng files
  // Đọc chữ trong file để tìm kiếm thì làm sau, người dùng không phải chờ
  const saveOne = async ({ upload, name, folderId, sortOrder }: (typeof waiting)[number]) => {
    const storageKey = newStorageKey();
    await storage.putFile(storageKey, upload.path, upload.mimetype || undefined);
    const file = await createFile({
      id: randomUUID(),
      workspaceId,
      folderId,
      name,
      fileType: getFileType(name),
      mimeType: upload.mimetype || null,
      sizeBytes: upload.size,
      sortOrder,
      storagePath: storageKey,
      createdBy: userId,
    });
    indexInBackground(file);
  };

  // Vài người thợ cùng lấy việc trong waiting, ai xong file này thì lấy file tiếp theo
  // Có file lỗi thì bỏ các file chưa làm, chờ file đang làm dở xong rồi mới báo lỗi
  const worker = async () => {
    for (let item = waiting.shift(); item; item = waiting.shift()) {
      try {
        await saveOne(item);
      } catch (error) {
        waiting.length = 0;
        throw error;
      }
    }
  };
  const results = await Promise.allSettled(Array.from({ length: uploadsAtOnce }, worker));
  const failed = results.find((result) => result.status === "rejected");
  if (failed) throw failed.reason;
}

// Bắt đầu từ thư mục cha được chọn
// Với mỗi tên thư mục: tìm thư mục con cùng tên; có → dùng id đó, chưa có → tạo mới
// Trả id thư mục cuối (null nếu không có thư mục nào)
async function ensureFolderPath(workspaceId: string, parentFolderId: string | null, segments: string[], userId: string): Promise<string | null> {
  let currentParentId = parentFolderId;
  for (const segment of segments) {
    const existing = await findChildFolder(workspaceId, currentParentId, segment);
    currentParentId = existing
      ? existing.id
      : (await createFolder({ id: randomUUID(), workspaceId, parentFolderId: currentParentId, name: segment, createdBy: userId })).id;
  }
  return currentParentId;
}

// toTreeFolder / toTreeFile: đổi một dòng database (snake_case) sang dạng frontend cần (camelCase)
// created_at → date đã định dạng; size_bytes → chuỗi "1.2 MB"; loại file tính từ tên
// Có link công khai thì thêm linkOn: true
function toTreeFolder(folder: FolderRecord): Omit<TreeFolder, "files" | "children"> {
  return {
    id: folder.id,
    name: folder.name,
    defaultOpen: false,
    date: formatDate(folder.created_at),
    visibility: folder.visibility,
    ...(folder.link_on ? { linkOn: true } : {}),
  };
}

function toTreeFile(file: FileRecord): TreeFile {
  return {
    id: file.id,
    name: file.name,
    type: getFileType(file.name),
    size: formatBytes(file.size_bytes),
    date: formatDate(file.created_at),
    visibility: file.visibility,
    sortOrder: file.sort_order,
    ...(file.link_on ? { linkOn: true } : {}),
  };
}

export function getFileType(name: string): TreeFile["type"] {
  const extension = path.extname(name).slice(1).toLowerCase();
  const typeByExtension: Record<string, TreeFile["type"]> = {
    pdf: "pdf",

    // Microsoft Word and common text-document formats.
    doc: "docx",
    docx: "docx",
    odt: "docx",
    rtf: "docx",

    // Spreadsheet formats.
    xls: "xlsx",
    xlsx: "xlsx",
    csv: "xlsx",
    ods: "xlsx",

    // Presentation formats.
    ppt: "pptx",
    pptx: "pptx",
    pps: "pptx",
    ppsx: "pptx",
    odp: "pptx",

    // Image formats share the existing image icons.
    png: "png",
    gif: "png",
    webp: "png",
    bmp: "png",
    svg: "png",
    tif: "png",
    tiff: "png",
    jpg: "jpg",
    jpeg: "jpg",

    md: "md",
    txt: "md",
    log: "md",
    json: "md",
    xml: "md",
    html: "md",
    css: "md",
    js: "md",
    ts: "md",

    zip: "zip",
    rar: "zip",
    "7z": "zip",
    tar: "zip",
    gz: "zip",
  };

  return typeByExtension[extension] ?? "other";
}

function formatDate(value: string): string {
  const [year, month, day] = value.slice(0, 10).split("-");
  return `${Number(day)}/${Number(month)}/${year}`;
}

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}
