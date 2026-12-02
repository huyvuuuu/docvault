import { randomUUID } from "node:crypto";
import { db } from "../db/database";

type RequestRow = { id: string; workspace_id: string; requester_id: string; status: string; name: string; user_code: string; created_at: string };
type Permission = "view_only" | "view_download";

const findUserByCode = db.prepare("SELECT id FROM users WHERE user_code = ?");
const findOwnedWorkspace = db.prepare("SELECT id FROM workspaces WHERE owner_id = ? ORDER BY created_at LIMIT 1");
const findRequest = db.prepare("SELECT id FROM workspace_requests WHERE workspace_id = ? AND requester_id = ? AND status = 'pending'");
const findMembership = db.prepare("SELECT id FROM workspace_members WHERE workspace_id = ? AND user_id = ? AND status = 'active'");
const createRequest = db.prepare("INSERT INTO workspace_requests (id, workspace_id, requester_id) VALUES (?, ?, ?)");
const incomingRequests = db.prepare(`SELECT r.id, r.workspace_id, r.requester_id, r.status, u.name, u.user_code, r.created_at FROM workspace_requests r JOIN workspaces w ON w.id = r.workspace_id JOIN users u ON u.id = r.requester_id WHERE w.owner_id = ? AND r.status = 'pending' ORDER BY r.created_at DESC`);
const getRequest = db.prepare("SELECT r.*, w.owner_id FROM workspace_requests r JOIN workspaces w ON w.id = r.workspace_id WHERE r.id = ?");
const approveRequest = db.prepare("UPDATE workspace_requests SET status = 'accepted', approved_permission = ?, reviewed_by = ?, reviewed_at = now() WHERE id = ?");
const rejectRequest = db.prepare("UPDATE workspace_requests SET status = 'rejected', reviewed_by = ?, reviewed_at = now() WHERE id = ?");
const upsertMember = db.prepare(`
  INSERT INTO workspace_members (id, workspace_id, user_id, role, permission, status, joined_at)
  VALUES (?, ?, ?, 'member', ?, 'active', now())
  ON CONFLICT(workspace_id, user_id) DO UPDATE SET
    role = 'member',
    permission = excluded.permission,
    status = 'active',
    joined_at = now()
`);
const accessibleWorkspaces = db.prepare(`SELECT w.id, w.name, u.name AS owner_name, u.user_code AS owner_code, m.permission FROM workspace_members m JOIN workspaces w ON w.id = m.workspace_id JOIN users u ON u.id = w.owner_id WHERE m.user_id = ? AND m.status = 'active' AND w.owner_id != ? ORDER BY w.name`);
const getAccess = db.prepare(`SELECT w.owner_id, m.permission, m.status FROM workspaces w LEFT JOIN workspace_members m ON m.workspace_id = w.id AND m.user_id = ? WHERE w.id = ?`);
const sharedMembers = db.prepare(`SELECT m.id, u.name, u.user_code, m.permission FROM workspace_members m JOIN users u ON u.id = m.user_id JOIN workspaces w ON w.id = m.workspace_id WHERE w.owner_id = ? AND m.user_id != ? AND m.status = 'active' ORDER BY u.name`);
const memberOwner = db.prepare("SELECT w.owner_id FROM workspace_members m JOIN workspaces w ON w.id = m.workspace_id WHERE m.id = ?");
const updateMemberPermission = db.prepare("UPDATE workspace_members SET permission = ? WHERE id = ? AND status = 'active'");
const revokeMember = db.prepare("UPDATE workspace_members SET status = 'revoked' WHERE id = ? AND status = 'active'");
const leaveMemberWorkspace = db.prepare("UPDATE workspace_members SET status = 'revoked' WHERE workspace_id = ? AND user_id = ? AND status = 'active'");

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

export const getIncomingRequests = (ownerId: string) => incomingRequests.all<RequestRow>(ownerId);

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

export const getAccessibleWorkspaces = (userId: string) => accessibleWorkspaces.all<{ id: string; name: string; owner_name: string; owner_code: string; permission: string }>(userId, userId);
export const getWorkspaceAccess = (userId: string, workspaceId: string) => getAccess.get<{ owner_id: string; permission: string | null; status: string | null }>(userId, workspaceId);
export const getSharedMembers = (ownerId: string) => sharedMembers.all<{ id: string; name: string; user_code: string; permission: string }>(ownerId, ownerId);

export async function changeMemberPermission(ownerId: string, memberId: string, permission: Permission): Promise<boolean> {
  const member = await memberOwner.get<{ owner_id: string }>(memberId);
  if (!member || member.owner_id !== ownerId) return false;
  return (await updateMemberPermission.run(permission, memberId)).changes > 0;
}

export async function revokeSharedMember(ownerId: string, memberId: string): Promise<boolean> {
  const member = await memberOwner.get<{ owner_id: string }>(memberId);
  if (!member || member.owner_id !== ownerId) return false;
  return (await revokeMember.run(memberId)).changes > 0;
}

export async function leaveWorkspaceAccess(userId: string, workspaceId: string): Promise<boolean> {
  const access = await getWorkspaceAccess(userId, workspaceId);
  if (!access || access.owner_id === userId || access.status !== "active") return false;
  return (await leaveMemberWorkspace.run(workspaceId, userId)).changes > 0;
}
