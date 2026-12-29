import { randomUUID } from "node:crypto";
import { db } from "../db/database";

type RequestRow = { id: string; workspace_id: string; requester_id: string; status: string; name: string; user_code: string; created_at: string };
type Permission = "view_only" | "view_download";

// SQL: tìm người theo mã, workspace đầu tiên của chủ, yêu cầu đang chờ, thành viên active; chèn yêu cầu
const findUserByCode = db.prepare("SELECT id FROM users WHERE user_code = ?");
const findOwnedWorkspace = db.prepare("SELECT id FROM workspaces WHERE owner_id = ? ORDER BY created_at LIMIT 1");
const findRequest = db.prepare("SELECT id FROM workspace_requests WHERE workspace_id = ? AND requester_id = ? AND status = 'pending'");
const findMembership = db.prepare("SELECT id FROM workspace_members WHERE workspace_id = ? AND user_id = ? AND status = 'active'");
const createRequest = db.prepare("INSERT INTO workspace_requests (id, workspace_id, requester_id) VALUES (?, ?, ?)");
// SQL: yêu cầu pending gửi tới workspace của người gọi, kèm tên và mã người xin
const incomingRequests = db.prepare(`SELECT r.id, r.workspace_id, r.requester_id, r.status, u.name, u.user_code, r.created_at FROM workspace_requests r JOIN workspaces w ON w.id = r.workspace_id JOIN users u ON u.id = r.requester_id WHERE w.owner_id = ? AND r.status = 'pending' ORDER BY r.created_at DESC`);
// SQL: đọc yêu cầu kèm owner_id; đánh dấu accepted (kèm quyền) hoặc rejected
const getRequest = db.prepare("SELECT r.*, w.owner_id FROM workspace_requests r JOIN workspaces w ON w.id = r.workspace_id WHERE r.id = ?");
const approveRequest = db.prepare("UPDATE workspace_requests SET status = 'accepted', approved_permission = ?, reviewed_by = ?, reviewed_at = now() WHERE id = ?");
const rejectRequest = db.prepare("UPDATE workspace_requests SET status = 'rejected', reviewed_by = ?, reviewed_at = now() WHERE id = ?");
// SQL upsert thành viên: chưa có thì chèn active
// Đã có (kể cả revoked) → bật lại active với quyền mới
const upsertMember = db.prepare(`
  INSERT INTO workspace_members (id, workspace_id, user_id, role, permission, status, joined_at)
  VALUES (?, ?, ?, 'member', ?, 'active', now())
  ON CONFLICT(workspace_id, user_id) DO UPDATE SET
    role = 'member',
    permission = excluded.permission,
    status = 'active',
    joined_at = now()
`);
// SQL: workspace mà người gọi là thành viên active, kèm tên, mã chủ, quyền
// Kèm file mới nhất mà người gọi được xem: chỉ file public, chưa xoá, không nằm trong thư mục đã xoá
const accessibleWorkspaces = db.prepare(`
  SELECT w.id, w.name, w.owner_id, u.name AS owner_name, u.user_code AS owner_code, m.permission, m.joined_at,
    lf.name AS last_file_name, lf.created_at AS last_file_at
  FROM workspace_members m JOIN workspaces w ON w.id = m.workspace_id JOIN users u ON u.id = w.owner_id
  LEFT JOIN LATERAL (
    SELECT f.name, f.created_at FROM files f LEFT JOIN folders d ON d.id = f.folder_id
    WHERE f.workspace_id = w.id AND f.visibility = 'public' AND f.deleted_at IS NULL AND d.deleted_at IS NULL
    ORDER BY f.created_at DESC LIMIT 1
  ) lf ON TRUE
  WHERE m.user_id = ? AND m.status = 'active' AND w.owner_id != ? ORDER BY w.name
`);
// Câu SQL: owner_id của workspace, LEFT JOIN thêm quyền và trạng thái của đúng người gọi (không là thành viên thì ra NULL)
const getAccess = db.prepare(`SELECT w.owner_id, m.permission, m.status FROM workspaces w LEFT JOIN workspace_members m ON m.workspace_id = w.id AND m.user_id = ? WHERE w.id = ?`);
// SQL: thành viên đang xem workspace của người gọi; tra id thành viên ra owner_id
const sharedMembers = db.prepare(`SELECT m.id, m.user_id, u.name, u.user_code, m.permission, m.joined_at FROM workspace_members m JOIN users u ON u.id = m.user_id JOIN workspaces w ON w.id = m.workspace_id WHERE w.owner_id = ? AND m.user_id != ? AND m.status = 'active' ORDER BY u.name`);
const memberOwner = db.prepare("SELECT w.owner_id FROM workspace_members m JOIN workspaces w ON w.id = m.workspace_id WHERE m.id = ?");
// SQL: đổi quyền, thu hồi (theo id thành viên), rời đi (theo workspace + người)
const updateMemberPermission = db.prepare("UPDATE workspace_members SET permission = ? WHERE id = ? AND status = 'active'");
const revokeMember = db.prepare("UPDATE workspace_members SET status = 'revoked' WHERE id = ? AND status = 'active'");
const leaveMemberWorkspace = db.prepare("UPDATE workspace_members SET status = 'revoked' WHERE workspace_id = ? AND user_id = ? AND status = 'active'");

// requestWorkspaceAccess: mã đúng dạng DVT-1234
// Có người đó, không phải mình, họ có workspace
// Chưa là thành viên, chưa có yêu cầu chờ
// Chèn yêu cầu pending
export async function requestWorkspaceAccess(requesterId: string, ownerCode: string): Promise<void> {
  if (!/^DVT-\d{4}$/.test(ownerCode)) throw new Error("Owner ID must use the format DVT-1234.");
  const owner = await findUserByCode.get<{ id: string }>(ownerCode.toUpperCase());
  if (!owner) throw new Error("Owner ID was not found.");
  if (owner.id === requesterId) throw new Error("You already own this workspace.");
  const workspace = await findOwnedWorkspace.get<{ id: string }>(owner.id);
  if (!workspace) throw new Error("This owner does not have a workspace.");
  if (await findMembership.get(workspace.id, requesterId)) throw new Error("You already have access to this workspace.");
  if (await findRequest.get(workspace.id, requesterId)) throw new Error("A request is already pending.");
  await createRequest.run(randomUUID(), workspace.id, requesterId);
}

// getIncomingRequests: yêu cầu chờ của chủ
export const getIncomingRequests = (ownerId: string) => incomingRequests.all<RequestRow>(ownerId);

// reviewWorkspaceRequest: có yêu cầu, người duyệt phải là chủ
// Transaction: duyệt → accepted + upsert thành viên; từ chối → rejected
export async function reviewWorkspaceRequest(ownerId: string, requestId: string, action: "approve" | "reject", permission: Permission): Promise<void> {
  const request = await getRequest.get<{ workspace_id: string; requester_id: string; owner_id: string }>(requestId);
  if (!request) throw new Error("Request not found.");
  if (request.owner_id !== ownerId) throw new Error("You cannot review this request.");
  await db.transaction(async () => {
    if (action === "approve") {
      await approveRequest.run(permission, ownerId, requestId);
      await upsertMember.run(randomUUID(), request.workspace_id, request.requester_id, permission);
    } else {
      await rejectRequest.run(ownerId, requestId);
    }
  });
}

// SQL: chủ của một workspace mà người gọi đang được xem; đóng yêu cầu đang chờ của một người
const sharesWithMe = db.prepare("SELECT 1 FROM workspace_members m JOIN workspaces w ON w.id = m.workspace_id WHERE m.user_id = ? AND w.owner_id = ? AND m.status = 'active'");
const acceptPending = db.prepare("UPDATE workspace_requests SET status = 'accepted', approved_permission = ?, reviewed_by = ?, reviewed_at = now() WHERE workspace_id = ? AND requester_id = ? AND status = 'pending'");

// grantWorkspaceAccess: cho người khác xem workspace của mình mà không cần họ xin
// Chỉ với người đang chia sẻ workspace của họ cho mình
export async function grantWorkspaceAccess(ownerId: string, userId: string, permission: Permission): Promise<boolean> {
  if (ownerId === userId || !(await sharesWithMe.get(ownerId, userId))) return false;
  const workspace = await findOwnedWorkspace.get<{ id: string }>(ownerId);
  if (!workspace) return false;
  await db.transaction(async () => {
    await acceptPending.run(permission, ownerId, workspace.id, userId);
    await upsertMember.run(randomUUID(), workspace.id, userId, permission);
  });
  return true;
}

// getAccessibleWorkspaces
export const getAccessibleWorkspaces = (userId: string) => accessibleWorkspaces.all<{ id: string; name: string; owner_id: string; owner_name: string; owner_code: string; permission: string; joined_at: string; last_file_name: string | null; last_file_at: string | null }>(userId, userId);
// getWorkspaceAccess: chạy câu trên với (userId, workspaceId)
export const getWorkspaceAccess = (userId: string, workspaceId: string) => getAccess.get<{ owner_id: string; permission: string | null; status: string | null }>(userId, workspaceId);
// getSharedMembers
export const getSharedMembers = (ownerId: string) => sharedMembers.all<{ id: string; user_id: string; name: string; user_code: string; permission: string; joined_at: string }>(ownerId, ownerId);

// changeMemberPermission: id thành viên phải thuộc workspace của người gọi, rồi UPDATE
export async function changeMemberPermission(ownerId: string, memberId: string, permission: Permission): Promise<boolean> {
  const member = await memberOwner.get<{ owner_id: string }>(memberId);
  if (!member || member.owner_id !== ownerId) return false;
  return (await updateMemberPermission.run(permission, memberId)).changes > 0;
}

// revokeSharedMember: cùng kiểm tra, rồi đặt revoked
export async function revokeSharedMember(ownerId: string, memberId: string): Promise<boolean> {
  const member = await memberOwner.get<{ owner_id: string }>(memberId);
  if (!member || member.owner_id !== ownerId) return false;
  return (await revokeMember.run(memberId)).changes > 0;
}

// leaveWorkspaceAccess: đang active và không phải chủ thì đặt revoked
export async function leaveWorkspaceAccess(userId: string, workspaceId: string): Promise<boolean> {
  const access = await getWorkspaceAccess(userId, workspaceId);
  if (!access || access.owner_id === userId || access.status !== "active") return false;
  return (await leaveMemberWorkspace.run(workspaceId, userId)).changes > 0;
}
