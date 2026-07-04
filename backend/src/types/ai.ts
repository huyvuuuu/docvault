export type AiChatRequest = {
  message: string;
  conversationId?: string;
  activeWorkspaceId?: string;
  attachedFileIds: string[];
  attachmentIds?: string[];
};

export type AiSearchResult = {
  id: string;
  itemType: "file" | "folder";
  name: string;
  fileType?: string;
  visibility: "public" | "private";
  date: string;
  folderId?: string | null;
  snippet?: string;
  matchType?: "name" | "content";
};

export type AiChatResponse = {
  answer: string;
  conversationId?: string;
  sources?: Array<{
    fileId: string;
    fileName: string;
  }>;
  approval?: {
    id: string;
    actionName: string;
    message: string;
    action?: AiToolAction;
  };
};

export type AiChatSessionSummary = {
  id: string;
  title: string;
  workspaceId: string;
  updatedAt: string;
};

export type AiChatMessageSummary = {
  id: string;
  role: "assistant" | "user";
  text: string;
  createdAt: string;
  sources?: Array<{
    fileId: string;
    fileName: string;
  }>;
  approval?: {
    id: string;
    actionName: string;
    message: string;
  };
};

export type AiToolAction =
  | {
      type: "delete_items";
      itemIds: string[];
    }
  | {
      type: "send_items";
      itemIds: string[];
      recipientCode: string;
    }
  | {
      type: "rename_item";
      itemId: string;
      name: string;
    }
  | {
      type: "set_visibility";
      itemIds: string[];
      visibility: "public" | "private";
    }
  | {
      type: "move_files";
      fileIds: string[];
      targetFolderId: string | null;
    }
  | {
      type: "move_items";
      itemIds: string[];
      targetFolderId: string | null;
    }
  | {
      type: "download_files";
      fileIds: string[];
    }
  | {
      type: "request_workspace_access";
      ownerCode: string;
    }
  | {
      type: "restore_trash_all";
      workspaceId: string;
    }
  | {
      type: "purge_trash_all";
      workspaceId: string;
    };

export type AiApprovalDecision = "allow" | "deny";

export type AiApprovalDecisionResponse = {
  answer: string;
  approvalId: string;
  status: "approved" | "denied" | "missing";
  action?: AiToolAction;
  clientAction?: {
    type: "download_files";
    fileIds: string[];
  };
};
