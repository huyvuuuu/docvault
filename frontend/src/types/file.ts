export type FileType = "pdf" | "docx" | "xlsx" | "pptx" | "png" | "jpg" | "md" | "zip" | "other";

export type Visibility = "public" | "private";

export type DocFile = {
  id: string;
  name: string;
  type: FileType;
  size: string;
  date: string;
  visibility: Visibility;
  sortOrder: number;
  /** The file has a share link anyone can open right now. */
  linkOn?: boolean;
};

export type Folder = {
  id: string;
  name: string;
  defaultOpen: boolean;
  date: string;
  visibility: Visibility;
  /** The folder has a share link anyone can open right now. */
  linkOn?: boolean;
  files: DocFile[];
  children: Folder[];
};

export type FileTreeData = {
  folders: Folder[];
  rootFiles: DocFile[];
};
