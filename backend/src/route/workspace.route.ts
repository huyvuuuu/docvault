// Yêu cầu: gửi, xem yêu cầu đến, duyệt
// Workspace được chia sẻ cho mình: xem, rời đi
// Thành viên của mình: xem, đổi quyền, thu hồi
import { Router } from "express";
import { accessible, addMember, createRequest, incomingRequests, leaveAccessible, reviewRequest, revokeMember, sharedMembers, updateMember } from "../controller/workspace.controller";
const workspaceRouter = Router();
workspaceRouter.post("/requests", createRequest);
workspaceRouter.get("/requests/incoming", incomingRequests);
workspaceRouter.patch("/requests/:requestId", reviewRequest);
workspaceRouter.get("/accessible", accessible);
workspaceRouter.delete("/accessible/:workspaceId", leaveAccessible);
workspaceRouter.get("/members", sharedMembers);
workspaceRouter.post("/members", addMember);
workspaceRouter.patch("/members/:memberId", updateMember);
workspaceRouter.delete("/members/:memberId", revokeMember);
export default workspaceRouter;
