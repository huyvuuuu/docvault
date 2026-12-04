// Lấy controller, tạo router
import { Router } from "express";
import { getSettings, getShared, getSharedContent, getSharedPreview, patchSettings, postReset } from "../controller/file-link.controller";

const fileLinkRouter = Router();

// Người mở link: thông tin, bytes gốc, bản xem trước
// Anyone opening the link.
fileLinkRouter.get("/s/:token", getShared);
fileLinkRouter.get("/s/:token/content", getSharedContent);
fileLinkRouter.get("/s/:token/preview", getSharedPreview);

// Chủ: đọc (tạo nếu chưa có), sửa cài đặt, tạo link mới
// Owner side: the one link of a file (/files/:itemId) or folder (/folders/:itemId).
fileLinkRouter.get("/:kind/:itemId", getSettings);
fileLinkRouter.patch("/:kind/:itemId", patchSettings);
fileLinkRouter.post("/:kind/:itemId/reset", postReset);

// Xuất router
export default fileLinkRouter;
