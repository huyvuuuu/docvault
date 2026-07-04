export type FileRecord = {
  id: string;
  workspace_id: string;
  folder_id: string | null;
  name: string;
  file_type: string;
  mime_type: string | null;
  size_bytes: number;
  sort_order: number;
  storage_path: string;
  preview_path: string | null;
  visibility: "public" | "private";
  created_by: string;
  created_at: string;
  updated_at: string | null;
  deleted_at: string | null;
};

export type CreateFileInput = {
  id: string;
  workspaceId: string;
  folderId: string | null;
  name: string;
  fileType: string;
  mimeType: string | null;
  sizeBytes: number;
  sortOrder: number;
  storagePath: string;
  createdBy: string;
};
