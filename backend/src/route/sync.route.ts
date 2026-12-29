// Liên kết đồng bộ: xem, đăng ký/cập nhật (PUT), xoá
// Đổi tên máy
import { Router } from "express";
import { getCode, postCode } from "../controller/device-sync.controller";
import { getSyncLinks, putSyncLink, removeSyncLink, renameDevice } from "../controller/sync.controller";

const syncRouter = Router();
syncRouter.get("/links", getSyncLinks);
syncRouter.put("/links", putSyncLink);
syncRouter.delete("/links/:linkId", removeSyncLink);
syncRouter.patch("/devices/:deviceId", renameDevice);

// Mã dùng một lần để nối CLI
syncRouter.post("/codes", postCode);
syncRouter.get("/codes/:code", getCode);

export default syncRouter;
