import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Router } from "express";
import type { NextFunction, Request, Response } from "express";
import multer from "multer";
import { chat, conversations, messages } from "../controller/ai.controller";

// File đính kèm nằm tạm ở đây cho tới khi đọc chữ xong
const uploadDirectory = path.join(os.tmpdir(), "docvault-uploads");
fs.mkdirSync(uploadDirectory, { recursive: true });
const upload = multer({ dest: uploadDirectory, limits: { fileSize: 12 * 1024 * 1024 } }).array("files", 5);

// Nhận file trước khi vào controller; quá nhiều hoặc quá lớn thì trả 400
function receiveFiles(req: Request, res: Response, next: NextFunction) {
  upload(req, res, (error: unknown) => {
    if (error) res.status(400).json({ message: "Attach up to 5 files, 12 MB each." });
    else next();
  });
}

const aiRouter = Router();

aiRouter.post("/chat", receiveFiles, chat);
aiRouter.get("/conversations", conversations);
aiRouter.get("/conversations/:conversationId/messages", messages);

export default aiRouter;
