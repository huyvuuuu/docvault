import { createContext, useContext } from "react";
import type { useFileTree } from "../hooks/useFileTree";
import type { useLocalSync } from "../hooks/useLocalSync";
import type { useMultiSelect } from "../hooks/useMultiSelect";
import type { useTrash } from "../hooks/useTrash";
import type { AccessibleWorkspace, Permission, useWorkspaceAccess } from "../hooks/useWorkspaceAccess";
import type { User } from "../types/user";
import type { ShareTarget } from "../lib/shareLink";
import type { TeamSummary } from "../lib/teamApi";
import type { PersonEntry } from "../lib/people";

export type WorkspaceContextValue = {
  token: string | null;
  user: User;
  /** The workspace being looked at: the user's own, or one that was shared with them. */
  activeWorkspaceId: string;
  /** Set when the active workspace belongs to somebody else. */
  sharedAccess: AccessibleWorkspace | undefined;
  fileTree: ReturnType<typeof useFileTree>;
  multiSelect: ReturnType<typeof useMultiSelect>;
  trash: ReturnType<typeof useTrash>;
  workspaceAccess: ReturnType<typeof useWorkspaceAccess>;
  localSync: ReturnType<typeof useLocalSync>;
  inboxCount: number;
  incomingRequestCount: number;
  refreshInboxCount: () => Promise<void>;
  refreshIncomingRequestCount: () => Promise<void>;
  notify: (message: string, danger?: boolean) => void;
  openSend: (itemIds: string[]) => void;
  openShare: (item: ShareTarget) => void;
  /** One share link for everything selected. */
  openShareItems: (itemIds: string[]) => Promise<void>;
  /** Teams the user is in. */
  teams: TeamSummary[];
  openSyncDetails: (folderId: string) => void;
  /** Opens the sync choices: for one Stargate folder, or for a folder on this computer. */
  openSyncFolder: (folder?: { id: string; name: string }) => void;
  leaveWorkspace: (workspaceId: string) => Promise<void>;
  /** What this person may do in the user's own workspace; gives them access when they have none yet. */
  setPersonPermission: (person: PersonEntry, permission: Permission) => Promise<void>;
  revokeMemberAccess: (memberId: string) => Promise<void>;
};

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export const WorkspaceProvider = WorkspaceContext.Provider;

export function useWorkspace(): WorkspaceContextValue {
  const context = useContext(WorkspaceContext);
  if (!context) throw new Error("useWorkspace must be used inside the workspace page");
  return context;
}
