// Lấy readSession, AuthError và các hàm repository
import type { Request, Response } from "express";
import { readSession, AuthError } from "../service/auth.service";
import { changeMemberPermission, getAccessibleWorkspaces, getIncomingRequests, getSharedMembers, grantWorkspaceAccess, leaveWorkspaceAccess, requestWorkspaceAccess, reviewWorkspaceRequest, revokeSharedMember } from "../respository/workspace.repository";
// currentUser: đọc header Bearer, thiếu → 401, có → readSession
const currentUser = (request: Request) => { const header = request.header("authorization"); if (!header?.startsWith("Bearer ")) throw new AuthError(401, "Sign in is required."); return readSession(header.slice(7)); };
// handle: AuthError → mã của nó, lỗi khác → 400 kèm message
const handle = (error: unknown, response: Response) => { const message = error instanceof Error ? error.message : "Workspace request failed."; const status = error instanceof AuthError ? error.statusCode : 400; response.status(status).json({ message }); };
// createRequest: requestWorkspaceAccess(người gọi, ownerCode), trả 204
export async function createRequest(request: Request, response: Response): Promise<void> { try { await requestWorkspaceAccess(currentUser(request).id, request.body.ownerCode); response.status(204).end(); } catch (error) { handle(error, response); } }
// incomingRequests: yêu cầu gửi tới workspace của người gọi
export async function incomingRequests(request: Request, response: Response): Promise<void> { try { response.json(await getIncomingRequests(currentUser(request).id)); } catch (error) { handle(error, response); } }
// reviewRequest: ép action (reject/approve) và permission (view_download/view_only)
// reviewWorkspaceRequest, trả 204
export async function reviewRequest(request: Request, response: Response): Promise<void> { try { const action = request.body.action === "reject" ? "reject" : "approve"; const permission = request.body.permission === "view_download" ? "view_download" : "view_only"; await reviewWorkspaceRequest(currentUser(request).id, String(request.params.requestId), action, permission); response.status(204).end(); } catch (error) { handle(error, response); } }
// accessible: workspace người gọi được xem
export async function accessible(request: Request, response: Response): Promise<void> { try { response.json(await getAccessibleWorkspaces(currentUser(request).id)); } catch (error) { handle(error, response); } }
// leaveAccessible: rời workspace; không thấy → lỗi
export async function leaveAccessible(request: Request, response: Response): Promise<void> { try { if (!await leaveWorkspaceAccess(currentUser(request).id, String(request.params.workspaceId))) throw new Error("Workspace access not found."); response.status(204).end(); } catch (error) { handle(error, response); } }
// sharedMembers: ai đang xem workspace của người gọi
export async function sharedMembers(request: Request, response: Response): Promise<void> { try { response.json(await getSharedMembers(currentUser(request).id)); } catch (error) { handle(error, response); } }
// addMember: cho một người đang chia sẻ với mình xem workspace của mình
export async function addMember(request: Request, response: Response): Promise<void> { try { const permission = request.body.permission === "view_download" ? "view_download" : "view_only"; if (!await grantWorkspaceAccess(currentUser(request).id, String(request.body.userId), permission)) throw new Error("You can only do this with people who share their workspace with you."); response.status(204).end(); } catch (error) { handle(error, response); } }
// updateMember: ép permission, đổi; không thấy → lỗi
export async function updateMember(request: Request, response: Response): Promise<void> { try { const permission = request.body.permission === "view_download" ? "view_download" : "view_only"; if (!await changeMemberPermission(currentUser(request).id, String(request.params.memberId), permission)) throw new Error("Member not found."); response.status(204).end(); } catch (error) { handle(error, response); } }
// revokeMember: thu hồi; không thấy → lỗi
export async function revokeMember(request: Request, response: Response): Promise<void> { try { if (!await revokeSharedMember(currentUser(request).id, String(request.params.memberId))) throw new Error("Member not found."); response.status(204).end(); } catch (error) { handle(error, response); } }
