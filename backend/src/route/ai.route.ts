import { Router } from "express";
import fs from "node:fs";
import path from "node:path";
import multer from "multer";
import { chat, decideApproval, messages, sessions, uploadAttachments } from "../controller/ai.controller";

const aiRouter = Router();
const attachmentDirectory = path.resolve("data/ai-attachments");
fs.mkdirSync(attachmentDirectory, { recursive: true });

const upload = multer({
  dest: attachmentDirectory,
  limits: { fileSize: 50 * 1024 * 1024 },
});

aiRouter.get("/sessions", sessions);
aiRouter.get("/sessions/:sessionId/messages", messages);
aiRouter.post("/attachments", upload.array("files"), uploadAttachments);
aiRouter.post("/chat", chat);
aiRouter.post("/approvals/:approvalId/decide", decideApproval);

export default aiRouter;
