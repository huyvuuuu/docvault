import { getWorkspaceAccess } from "../respository/workspace.repository";

export class PermissionError extends Error { constructor(public readonly statusCode: number, message: string) { super(message); } }
export async function requireWorkspaceView(userId: string, workspaceId: string): Promise<"owner" | "view_only" | "view_download"> {
  const access = await getWorkspaceAccess(userId, workspaceId);
  if (!access) throw new PermissionError(404, "Workspace not found.");
  if (access.owner_id === userId) return "owner";
  if (access.status === "active" && (access.permission === "view_only" || access.permission === "view_download")) return access.permission;
  throw new PermissionError(403, "You do not have access to this workspace.");
}
export async function requireWorkspaceOwner(userId: string, workspaceId: string): Promise<void> { if (await requireWorkspaceView(userId, workspaceId) !== "owner") throw new PermissionError(403, "Only the workspace owner can make changes."); }
export async function requireDownloadPermission(userId: string, workspaceId: string): Promise<void> { const permission = await requireWorkspaceView(userId, workspaceId); if (permission === "view_only") throw new PermissionError(403, "Download permission is required."); }
export async function requireFileView(userId: string, workspaceId: string, visibility: "public" | "private"): Promise<"owner" | "view_only" | "view_download"> { const permission = await requireWorkspaceView(userId, workspaceId); if (permission !== "owner" && visibility !== "public") throw new PermissionError(403, "This private file is not shared with you."); return permission; }
