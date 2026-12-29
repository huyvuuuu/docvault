import { db } from "../db/database";

export type ConversationRecord = { id: string; name: string; user_id: string; created_at: string };
export type ChatMessageRecord = { id: string; conversation_id: string; role: "user" | "assistant"; content: string; created_at: string };
export type ChatFileRecord = { id: string; message_id: string; name: string; content: string };

// Các câu SQL cho bảng session_chat (cuộc trò chuyện), chat_messages (tin nhắn) và chat_files (file đính kèm)
// Tìm cuộc trò chuyện luôn kèm user_id để không ai đọc được chat của người khác
const createConversationStatement = db.prepare("INSERT INTO session_chat (id, name, user_id) VALUES (@id, @name, @userId)");
const findConversationStatement = db.prepare("SELECT * FROM session_chat WHERE id = ? AND user_id = ?");
const listConversationsStatement = db.prepare("SELECT * FROM session_chat WHERE user_id = ? ORDER BY created_at DESC LIMIT 100");
const createMessageStatement = db.prepare("INSERT INTO chat_messages (id, conversation_id, role, content, created_at) VALUES (@id, @conversationId, @role, @content, @createdAt)");
const listMessagesStatement = db.prepare("SELECT * FROM chat_messages WHERE conversation_id = ? ORDER BY created_at");
const createChatFileStatement = db.prepare("INSERT INTO chat_files (id, message_id, name, content) VALUES (@id, @messageId, @name, @content)");
const listChatFilesStatement = db.prepare("SELECT f.* FROM chat_files f JOIN chat_messages m ON m.id = f.message_id WHERE m.conversation_id = ? ORDER BY f.name");

// Tạo một cuộc trò chuyện mới
export const createConversation = (input: { id: string; name: string; userId: string }) => createConversationStatement.run(input);

// Tìm một cuộc trò chuyện của người này, không có thì trả undefined
export const findConversation = (conversationId: string, userId: string) =>
  findConversationStatement.get<ConversationRecord>(conversationId, userId);

// Lấy các cuộc trò chuyện của người này, mới nhất trước
export const listConversations = (userId: string) => listConversationsStatement.all<ConversationRecord>(userId);

// Lưu một tin nhắn
export const createMessage = (input: { id: string; conversationId: string; role: "user" | "assistant"; content: string; createdAt: Date }) =>
  createMessageStatement.run(input);

// Lấy các tin nhắn của một cuộc trò chuyện, cũ nhất trước
export const listMessages = (conversationId: string) => listMessagesStatement.all<ChatMessageRecord>(conversationId);

// Lưu chữ của một file đính kèm vào tin nhắn
export const createChatFile = (input: { id: string; messageId: string; name: string; content: string }) => createChatFileStatement.run(input);

// Lấy mọi file đính kèm trong một cuộc trò chuyện
export const listChatFiles = (conversationId: string) => listChatFilesStatement.all<ChatFileRecord>(conversationId);
