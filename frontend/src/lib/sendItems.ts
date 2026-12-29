import type { SendItem } from "../components/panels/SendPanel";
import type { FileTreeData, Folder } from "../types/file";

export function flattenFolders(folders: Folder[]): Folder[] {
  return folders.flatMap((folder) => [folder, ...flattenFolders(folder.children)]);
}

function collectFolderItems(folder: Folder, ids: Set<string>) {
  ids.add(folder.id);
  folder.files.forEach((file) => ids.add(file.id));
  folder.children.forEach((child) => collectFolderItems(child, ids));
}

export function cleanSendItemIds(itemIds: string[], data: FileTreeData): string[] {
  const folders = flattenFolders(data.folders);
  const folderById = new Map(folders.map((folder) => [folder.id, folder]));
  const selectedFolderIds = new Set(itemIds.filter((id) => folderById.has(id)));
  const roots = [...selectedFolderIds].filter((id) => ![...selectedFolderIds].some((candidate) => candidate !== id && containsFolder(folderById.get(candidate)!, id)));
  const covered = new Set<string>();
  roots.forEach((id) => collectFolderItems(folderById.get(id)!, covered));
  const unique = [...new Set(itemIds)];
  return unique.filter((id) => roots.includes(id) || !covered.has(id));
}

// Chọn thư mục rồi bỏ chọn vài file bên trong: bỏ chính thư mục đó ra, chỉ giữ các file còn được chọn
// Nếu không, link sẽ chia sẻ cả những file người dùng đã bỏ chọn
export function dropPartlyChosenFolders(itemIds: string[], data: FileTreeData): string[] {
  const chosen = new Set(itemIds);
  const partly = new Set(flattenFolders(data.folders)
    .filter((folder) => flattenFolders([folder]).some((inside) => inside.files.some((file) => !chosen.has(file.id))))
    .map((folder) => folder.id));
  return itemIds.filter((id) => !partly.has(id));
}

function containsFolder(folder: Folder, folderId: string): boolean {
  return folder.children.some((child) => child.id === folderId || containsFolder(child, folderId));
}

export function getSendItems(itemIds: string[], data: FileTreeData): SendItem[] {
  const folders = flattenFolders(data.folders);
  const files = [...data.rootFiles, ...folders.flatMap((folder) => folder.files)];
  const folderById = new Map(folders.map((folder) => [folder.id, folder]));
  const fileById = new Map(files.map((file) => [file.id, file]));
  return itemIds.flatMap<SendItem>((id) => {
    const folder = folderById.get(id);
    if (folder) return [{ id, name: folder.name, kind: "folder" }];
    const file = fileById.get(id);
    return file ? [{ id, name: file.name, kind: "file", fileType: file.type }] : [];
  });
}
