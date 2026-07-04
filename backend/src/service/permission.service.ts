import { getWorkspaceAccess } from "../respository/workspace.repository";

export class PermissionError extends Error { constructor(public readonly statusCode: number, message: string) { super(message); } }
export function requireWorkspaceView(userId: string, workspaceId: string): "owner" | "view_only" | "view_download" {
  const access = getWorkspaceAccess(userId, workspaceId);
  if (!access) throw new PermissionError(404, "Workspace not found.");
  if (access.owner_id === userId) return "owner";
  if (access.status === "active" && (access.permission === "view_only" || access.permission === "view_download")) return access.permission;
  throw new PermissionError(403, "You do not have access to this workspace.");
}
export function requireWorkspaceOwner(userId: string, workspaceId: string): void { if (requireWorkspaceView(userId, workspaceId) !== "owner") throw new PermissionError(403, "Only the workspace owner can make changes."); }
export function requireDownloadPermission(userId: string, workspaceId: string): void { const permission = requireWorkspaceView(userId, workspaceId); if (permission === "view_only") throw new PermissionError(403, "Download permission is required."); }
export function requireFileView(userId: string, workspaceId: string, visibility: "public" | "private"): "owner" | "view_only" | "view_download" { const permission = requireWorkspaceView(userId, workspaceId); if (permission !== "owner" && visibility !== "public") throw new PermissionError(403, "This private file is not shared with you."); return permission; }
