import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { createFile, findFileById, findFilesByWorkspace, moveFile, renameFile, softDeleteFile, updateFileVisibility } from "../respository/file.repository";
import { createFolder, findChildFolder, findFolderById, findFoldersByWorkspace, publishFolderAncestors, workspaceExists } from "../respository/folder.repository";
import type { FileRecord } from "../types/file";
import type { FolderRecord } from "../types/folder";
import { createTrashItem } from "../respository/trash.repository";
import { indexFileContent } from "./document-index.service";
import { newStorageKey, storage } from "./storage.service";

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

export async function getDownloadableFile(fileId: string): Promise<FileRecord> {
  const file = await findFileById(fileId);
  if (!file) throw new FileError(404, "File not found.");
  return file;
}

export async function updateWorkspaceFile(fileId: string, input: { name?: unknown; visibility?: unknown; folderId?: unknown; placement?: unknown }): Promise<FileRecord> {
  if (typeof input.name === "string") {
    const name = input.name.trim();
    if (!name) throw new FileError(400, "File name is required.");
    const file = await renameFile(fileId, name);
    if (!file) throw new FileError(404, "File not found.");
    return file;
  }
  if (input.visibility === "public" || input.visibility === "private") {
    const file = await updateFileVisibility(fileId, input.visibility);
    if (!file) throw new FileError(404, "File not found.");
    if (input.visibility === "public" && file.folder_id) {
      await publishFolderAncestors(file.folder_id);
    }
    return file;
  }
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
  throw new FileError(400, "Provide a file name or visibility.");
}

export async function deleteWorkspaceFile(fileId: string, userId: string): Promise<void> {
  const file = await findFileById(fileId);
  if (!file || !(await softDeleteFile(fileId))) throw new FileError(404, "File not found.");
  await createTrashItem(file.workspace_id, "file", file.id, userId);
}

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
  const allFolders = await findFoldersByWorkspace(workspaceId);
  const files = allFiles.filter((file) => includePrivate || file.visibility === "public");
  const folders = includePrivate ? allFolders : visibleFoldersForSharedWorkspace(allFolders, files);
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

export async function uploadWorkspaceFiles({
  workspaceId,
  parentFolderId,
  userId,
  uploads,
  relativePaths,
}: {
  workspaceId: string;
  parentFolderId: string | null;
  userId: string;
  uploads: Express.Multer.File[];
  relativePaths: string[];
}): Promise<void> {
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

  for (const [index, upload] of uploads.entries()) {
    const relativePath = relativePaths[index] || upload.originalname;
    const pathParts = relativePath.replaceAll("\\", "/").split("/").filter(Boolean);
    const name = pathParts.pop() || upload.originalname;
    const folderId = await ensureFolderPath(workspaceId, parentFolderId, pathParts, userId);

    const storageKey = newStorageKey();
    try {
      await storage.putFile(storageKey, upload.path, upload.mimetype || undefined);
    } finally {
      await fs.promises.rm(upload.path, { force: true });
    }

    const file = await createFile({
      id: randomUUID(),
      workspaceId,
      folderId,
      name,
      fileType: getFileType(name),
      mimeType: upload.mimetype || null,
      sizeBytes: upload.size,
      sortOrder: Date.now() + index,
      storagePath: storageKey,
      createdBy: userId,
    });
    await indexFileContent(file);
  }
}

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
