// Năm đường thùng rác, không có middleware nào trước chúng
// Theo workspace: xem, khôi phục hết, dọn hết
// Theo id dòng thùng rác: khôi phục, xoá vĩnh viễn
import { Router } from "express";
import { getTrash, purgeAllTrash, purgeTrash, restoreAllTrash, restoreTrash } from "../controller/trash.controller";
const trashRouter = Router();
trashRouter.get("/:workspaceId/trash", getTrash);
trashRouter.post("/:workspaceId/trash/restore-all", restoreAllTrash);
trashRouter.delete("/:workspaceId/trash", purgeAllTrash);
trashRouter.post("/trash/:trashId/restore", restoreTrash);
trashRouter.delete("/trash/:trashId", purgeTrash);
export default trashRouter;
