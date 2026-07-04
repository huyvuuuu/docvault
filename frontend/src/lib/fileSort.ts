import type { DocFile, FileTreeData, Folder } from "../types/file";

// Keep files in familiar document groups, then make each group predictable by name.
const typeOrder: Record<DocFile["type"], number> = {
  docx: 0,
  xlsx: 1,
  pptx: 2,
  pdf: 3,
  png: 4,
  jpg: 4,
  md: 5,
  zip: 6,
  other: 7,
};

export function compareFiles(left: DocFile, right: DocFile): number {
  const typeDifference = typeOrder[left.type] - typeOrder[right.type];
  return typeDifference || right.sortOrder - left.sortOrder || left.name.localeCompare(right.name, "vi", { sensitivity: "base", numeric: true });
}

export function sortFiles(files: DocFile[]): DocFile[] {
  return [...files].sort(compareFiles);
}

export function sortFolders(folders: FileTreeData["folders"]): Folder[] {
  return [...folders].sort((left, right) => left.name.localeCompare(right.name, "vi", { sensitivity: "base", numeric: true }));
}
