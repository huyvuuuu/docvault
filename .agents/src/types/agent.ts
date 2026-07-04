export type AgentUser = {
  id: string;
  userCode: string;
  name: string;
  email: string;
  workspaceId: string;
};

export type AgentChatRequest = {
  user: AgentUser;
  message: string;
  conversationId?: string;
  activeWorkspaceId: string;
  attachedFileIds: string[];
  attachmentContexts?: Array<{
    id: string;
    name: string;
    text: string;
  }>;
  history?: Array<{
    role: "assistant" | "user";
    text: string;
  }>;
  searchResults?: Array<{
    id: string;
    itemType: "file" | "folder";
    name: string;
    fileType?: string;
    visibility: "public" | "private";
    date: string;
    folderId?: string | null;
    snippet?: string;
    matchType?: "name" | "content";
  }>;
};

export type AgentToolAction =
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

export type AgentChatResponse = {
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
    action?: AgentToolAction;
  };
};

export type AgentApprovalDecisionRequest = {
  user: AgentUser;
  approvalId: string;
  decision: "allow" | "deny";
};

export type AgentApprovalDecisionResponse = {
  answer: string;
  approvalId: string;
  status: "approved" | "denied" | "missing";
  action?: AgentToolAction;
};
