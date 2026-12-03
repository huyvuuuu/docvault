export type FolderRecord = {
  id: string;
  workspace_id: string;
  parent_folder_id: string | null;
  name: string;
  visibility: "public" | "private";
  created_by: string;
  created_at: string;
  updated_at: string | null;
  deleted_at: string | null;
  /** Set by the tree query: the folder has a share link anyone can open right now. */
  link_on?: boolean;
};

export type CreateFolderInput = {
  workspaceId: string;
  parentFolderId: string | null;
  name: string;
  createdBy: string;
};
