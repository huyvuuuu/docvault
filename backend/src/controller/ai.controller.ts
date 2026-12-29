import fs from "node:fs";
import type { Request, Response } from "express";
import { getAuthenticatedUser } from "../middlewares/auth.middleware";
import { AiError, getConversations, getMessages, sendChat } from "../service/ai.service";
import { AuthError } from "../service/auth.service";

// Trả lỗi về cho client; lỗi lạ thì ghi ra console để tìm nguyên nhân
function fail(error: unknown, res: Response) {
  if (error instanceof AuthError || error instanceof AiError) {
    res.status(error.statusCode).json({ message: error.message });
    return;
  }
  console.error(error);
  res.status(500).json({ message: "Chat failed." });
}

// POST /chat: nhận câu hỏi và các file đính kèm, trả câu trả lời và id cuộc trò chuyện
export async function chat(req: Request, res: Response) {
  // multer đã cất file vào thư mục tạm và để danh sách ở req.files
  const uploads = (req.files ?? []) as Express.Multer.File[];
  try {
    const user = getAuthenticatedUser(req);
    const content = typeof req.body?.content === "string" ? req.body.content.trim() : "";
    const conversationId = typeof req.body?.conversationId === "string" ? req.body.conversationId : undefined;
    if (!content) {
      res.status(400).json({ message: "Message is required" });
      return;
    }
    // Tên file gửi riêng ở "names" vì multer đọc sai tên có dấu tiếng Việt; một file thì names là chuỗi, nhiều file là mảng
    const names = [req.body.names ?? []].flat();
    const files = uploads.map((upload, index) => ({ name: String(names[index] ?? upload.originalname), path: upload.path }));
    res.json(await sendChat(user.id, content, conversationId, files));
  } catch (error) {
    fail(error, res);
  } finally {
    // Đọc chữ xong thì xóa file tạm
    await Promise.all(uploads.map((upload) => fs.promises.rm(upload.path, { force: true })));
  }
}

// GET /conversations: các cuộc trò chuyện của người đang đăng nhập
export async function conversations(req: Request, res: Response) {
  try {
    const user = getAuthenticatedUser(req);
    res.json(await getConversations(user.id));
  } catch (error) {
    fail(error, res);
  }
}

// GET /conversations/:conversationId/messages: tin nhắn của một cuộc trò chuyện
export async function messages(req: Request, res: Response) {
  try {
    const user = getAuthenticatedUser(req);
    res.json(await getMessages(user.id, String(req.params.conversationId)));
  } catch (error) {
    fail(error, res);
  }
}
