// Lấy hàm đọc quyền; lớp lỗi PermissionError có statusCode
import { getWorkspaceAccess } from "../respository/workspace.repository";

export class PermissionError extends Error { constructor(public readonly statusCode: number, message: string) { super(message); } }
// requireWorkspaceView: đọc owner_id và quyền thành viên của người gọi
// Không có workspace → 404
// Là chủ → "owner"
// Thành viên còn active → "view_only" hoặc "view_download"
// Còn lại → 403
export async function requireWorkspaceView(userId: string, workspaceId: string): Promise<"owner" | "view_only" | "view_download"> {
  const access = await getWorkspaceAccess(userId, workspaceId);
  if (!access) throw new PermissionError(404, "Workspace not found.");
  if (access.owner_id === userId) return "owner";
  if (access.status === "active" && (access.permission === "view_only" || access.permission === "view_download")) return access.permission;
  throw new PermissionError(403, "You do not have access to this workspace.");
}
// requireWorkspaceOwner: gọi hàm trên, kết quả không phải "owner" → 403
export async function requireWorkspaceOwner(userId: string, workspaceId: string): Promise<void> { if (await requireWorkspaceView(userId, workspaceId) !== "owner") throw new PermissionError(403, "Only the workspace owner can make changes."); }
export async function requireDownloadPermission(userId: string, workspaceId: string): Promise<void> { const permission = await requireWorkspaceView(userId, workspaceId); if (permission === "view_only") throw new PermissionError(403, "Download permission is required."); }
// requireFileView: phải xem được workspace
// Không phải chủ mà file không public → 403
// Trả mức quyền để nơi gọi xét thêm
export async function requireFileView(userId: string, workspaceId: string, visibility: "public" | "private"): Promise<"owner" | "view_only" | "view_download"> { const permission = await requireWorkspaceView(userId, workspaceId); if (permission !== "owner" && visibility !== "public") throw new PermissionError(403, "This private file is not shared with you."); return permission; }
