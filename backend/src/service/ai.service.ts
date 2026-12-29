import { randomUUID } from "node:crypto";
import { env } from "../config/env";
import { db } from "../db/database";
import {
  createChatFile, createConversation, createMessage, findConversation, listChatFiles, listConversations, listMessages,
} from "../respository/ai.repository";
import { extractDocumentText } from "./document-index.service";

type ChatMessage = { role: "user" | "assistant"; content: string };
type ChatFile = { name: string; content: string };
type MessageWithFiles = ChatMessage & { files: ChatFile[] };

// Lỗi có kèm mã trạng thái để controller trả về cho client
export class AiError extends Error {
  constructor(public readonly statusCode: number, message: string) { super(message); }
}

// Số tin cũ gửi kèm để AI nhớ cuộc trò chuyện; gửi càng nhiều càng tốn tiền
const historyLimit = 20;
// Số ký tự tối đa giữ lại của một file, và của mọi file trong một lần hỏi
const maxFileLength = 40_000;
const maxTotalLength = 100_000;

// Gửi các tin nhắn cho OpenAI, trả về câu trả lời
async function askAI(messages: ChatMessage[]): Promise<string> {
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.openaiApiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ model: "gpt-4o-mini", messages }),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: { code?: string } };
    throw new Error(`OpenAI request failed: HTTP ${response.status} ${body.error?.code ?? ""}`);
  }
  const data = (await response.json()) as { choices: { message: { content: string } }[] };
  return data.choices[0].message.content;
}

// Tìm cuộc trò chuyện, không có hoặc của người khác thì báo lỗi 404
async function requireConversation(userId: string, conversationId: string) {
  const conversation = await findConversation(conversationId, userId);
  if (!conversation) throw new AiError(404, "Conversation not found.");
  return conversation;
}

// Đọc chữ trong các file vừa tải lên; file không đọc được chữ thì báo lỗi kèm tên file
async function readFiles(uploads: { name: string; path: string }[]): Promise<ChatFile[]> {
  const files: ChatFile[] = [];
  for (const { name, path } of uploads) {
    const raw = await extractDocumentText(name, path).catch(() => "");
    // Postgres không lưu được ký tự rỗng, thỉnh thoảng có trong PDF
    const text = raw.replaceAll("\0", "").trim();
    if (!text) throw new AiError(400, `No readable text was found in ${name}.`);
    files.push({ name, content: text.length > maxFileLength ? `${text.slice(0, maxFileLength)}\n[The rest of this file was cut off.]` : text });
  }
  return files;
}

// Lấy các tin nhắn của một cuộc trò chuyện, mỗi tin kèm file của nó
async function loadMessages(conversationId: string): Promise<MessageWithFiles[]> {
  const [messages, files] = await Promise.all([listMessages(conversationId), listChatFiles(conversationId)]);
  return messages.map(({ id, role, content }) => ({ role, content, files: files.filter((file) => file.message_id === id) }));
}

// Đổi sang dạng OpenAI cần: chữ của file đặt trước câu hỏi
// Đi từ tin mới nhất về cũ, hết chỗ thì bỏ chữ của file cũ trước
function toOpenAIMessages(messages: MessageWithFiles[]): ChatMessage[] {
  let room = maxTotalLength;
  return [...messages].reverse().map(({ role, content, files }) => {
    const parts = files.map((file) => {
      const text = file.content.slice(0, room);
      room -= text.length;
      return `File: ${file.name}\n${text || "[Left out because the conversation is too long.]"}`;
    });
    return { role, content: [...parts, content].join("\n\n") };
  }).reverse();
}

// Trả lời một câu hỏi; không có conversationId thì tạo cuộc trò chuyện mới
export async function sendChat(userId: string, content: string, conversationId?: string, uploads: { name: string; path: string }[] = []) {
  const conversation = conversationId
    ? await requireConversation(userId, conversationId)
    : { id: randomUUID(), name: content.replace(/\s+/g, " ").slice(0, 60) };
  const files = await readFiles(uploads);

  // Gửi kèm các tin cũ để AI nhớ những câu trước
  const oldMessages = conversationId ? await loadMessages(conversationId) : [];
  const askedAt = new Date();
  const answer = await askAI(toOpenAIMessages([...oldMessages.slice(-historyLimit), { role: "user", content, files }]));

  // Có câu trả lời rồi mới lưu, và lưu tất cả cùng lúc, nên không bao giờ có câu hỏi thiếu câu trả lời
  await db.transaction(async () => {
    if (!conversationId) await createConversation({ id: conversation.id, name: conversation.name, userId });
    const messageId = randomUUID();
    await createMessage({ id: messageId, conversationId: conversation.id, role: "user", content, createdAt: askedAt });
    for (const file of files) await createChatFile({ id: randomUUID(), messageId, name: file.name, content: file.content });
    await createMessage({ id: randomUUID(), conversationId: conversation.id, role: "assistant", content: answer, createdAt: new Date() });
  });
  return { conversationId: conversation.id, name: conversation.name, answer };
}

// Danh sách cuộc trò chuyện cho nút lịch sử
export async function getConversations(userId: string) {
  return (await listConversations(userId)).map((row) => ({ id: row.id, name: row.name, createdAt: row.created_at }));
}

// Tin nhắn của một cuộc trò chuyện; file chỉ cần tên để hiện lên màn hình
export async function getMessages(userId: string, conversationId: string) {
  await requireConversation(userId, conversationId);
  return (await loadMessages(conversationId)).map(({ role, content, files }) => ({ role, content, files: files.map((file) => file.name) }));
}
