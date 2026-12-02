import type { AgentChatRequest, AgentChatResponse } from "../types/agent.js";
import { generateAnswer } from "./llm.service.js";

function classifyIntent(message: string): "search_documents" | "action_requires_approval" | "general_chat" {
  const normalized = message.toLowerCase();
  if (/(di chuyển|chuyển|move|xóa|delete|gửi|send)/i.test(normalized)) {
    return "action_requires_approval";
  }
  if (/(tìm|kiếm|search|file|tài liệu|workspace|nội dung)/i.test(normalized)) {
    return "search_documents";
  }
  return "general_chat";
}

export async function chat(request: AgentChatRequest): Promise<AgentChatResponse> {
  const intent = classifyIntent(request.message);

  if (intent === "action_requires_approval") {
    return {
      answer: "Mình hiểu đây là một hành động có thể thay đổi dữ liệu. Bước approval/tool runner sẽ được nối ở phase tiếp theo, nên hiện tại mình chưa thực hiện thao tác này.",
      approval: {
        id: `approval-${Date.now()}`,
        actionName: "pending_tool_action",
        message: "This action will require Allow/Deny before execution.",
      },
    };
  }

  const systemPrompt = [
    "You are Stargate Agent.",
    "Answer normal questions directly.",
    "If the user asks about documents, explain that document search tools will be used when connected.",
    "Do not claim that you searched files unless tool results are provided.",
  ].join(" ");

  const workspaceNote = intent === "search_documents"
    ? `The user is asking about documents. Active workspace id: ${request.activeWorkspaceId}. Attached file ids: ${request.attachedFileIds.join(", ") || "none"}.`
    : `Active workspace id: ${request.activeWorkspaceId}.`;

  const answer = await generateAnswer([
    { role: "system", content: systemPrompt },
    { role: "user", content: `${workspaceNote}\n\nUser question: ${request.message}` },
  ]);

  return {
    answer,
    conversationId: request.conversationId,
  };
}
