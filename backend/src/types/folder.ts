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
};

export type CreateFolderInput = {
  workspaceId: string;
  parentFolderId: string | null;
  name: string;
  createdBy: string;
};
