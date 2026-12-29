import { apiFetch } from "./api";

// files là tên các file đính kèm
export type ChatMessage = { role: "user" | "assistant"; content: string; files?: string[] };
export type Conversation = { id: string; name: string; createdAt: string };

// Gọi /api/ai kèm token; server báo lỗi thì ném lỗi với thông báo của server
async function aiRequest<T>(path: string, token: string | null, body?: FormData): Promise<T> {
  const response = await apiFetch(`/api/ai${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${token}` },
    body,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message ?? "Unable to reach the assistant.");
  return data as T;
}

// Gửi câu hỏi và file; conversationId là null thì server tạo cuộc trò chuyện mới
// Dùng FormData vì JSON không chở được file; trình duyệt tự đặt Content-Type
export function sendChat(content: string, files: File[], conversationId: string | null, token: string | null) {
  const form = new FormData();
  form.append("content", content);
  if (conversationId) form.append("conversationId", conversationId);
  files.forEach((file) => {
    form.append("files", file);
    form.append("names", file.name);
  });
  return aiRequest<{ conversationId: string; name: string; answer: string }>("/chat", token, form);
}

// Danh sách cuộc trò chuyện cũ, mới nhất trước
export const fetchConversations = (token: string | null) => aiRequest<Conversation[]>("/conversations", token);

// Tin nhắn của một cuộc trò chuyện
export const fetchMessages = (conversationId: string, token: string | null) =>
  aiRequest<ChatMessage[]>(`/conversations/${conversationId}/messages`, token);
