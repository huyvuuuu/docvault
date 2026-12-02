import type {
  AgentApprovalDecisionRequest,
  AgentApprovalDecisionResponse,
  AgentChatRequest,
  AgentChatResponse,
  AgentToolAction,
} from "../types/agent.js";
import { generateAnswer } from "./llm.service.js";

type Intent = "search_documents" | "action_requires_approval" | "general_chat";

type PendingApproval = {
  id: string;
  userId: string;
  actionName: string;
  message: string;
  action: AgentToolAction;
  createdAt: number;
};

const pendingApprovals = new Map<string, PendingApproval>();

function normalizeIntentText(message: string): string {
  return message
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();
}

function classifyIntent(message: string): Intent {
  const normalized = normalizeIntentText(message);

  if (/(di chuyen|chuyen|move|xoa|delete|gui|send|doi ten|rename|restore|khoi phuc)/i.test(normalized)) {
    return "action_requires_approval";
  }

  if (/(tim|kiem|search|file|tai lieu|workspace|noi dung|document)/i.test(normalized)) {
    return "search_documents";
  }

  return "general_chat";
}

function selectedItemIds(request: AgentChatRequest): string[] {
  const attachedIds = [...new Set(request.attachedFileIds)].filter(Boolean);
  if (attachedIds.length) return attachedIds;

  const searchResults = request.searchResults ?? [];
  return searchResults.length === 1 ? [searchResults[0].id] : [];
}

function parseRecipientCode(message: string): string | null {
  return message.match(/DVT-\d{4}/i)?.[0].toUpperCase() ?? null;
}

function parseRenameTarget(message: string): string | null {
  const patterns = [
    /(?:doi ten|rename).*(?:thanh|la|to)\s+["']?(.+?)["']?$/i,
    /(?:thanh|la|to)\s+["']?(.+?)["']?$/i,
  ];
  const normalized = normalizeIntentText(message);
  for (const pattern of patterns) {
    const match = normalized.match(pattern);
    if (match?.[1]) return match[1].trim();
  }
  return null;
}

function buildAction(request: AgentChatRequest): { action: AgentToolAction; actionName: string; message: string } | null {
  const normalized = normalizeIntentText(request.message);
  const itemIds = selectedItemIds(request);

  if (/(xoa|delete)/i.test(normalized)) {
    if (!itemIds.length) return null;
    return {
      action: { type: "delete_items", itemIds },
      actionName: "delete_items",
      message: `Cho phép Stargate Agent chuyển ${itemIds.length} item vào Trash?`,
    };
  }

  if (/(gui|send)/i.test(normalized)) {
    const recipientCode = parseRecipientCode(request.message);
    if (!itemIds.length || !recipientCode) return null;
    return {
      action: { type: "send_items", itemIds, recipientCode },
      actionName: "send_items",
      message: `Cho phép Stargate Agent gửi ${itemIds.length} item tới ${recipientCode}?`,
    };
  }

  if (/(doi ten|rename)/i.test(normalized)) {
    const name = parseRenameTarget(request.message);
    if (itemIds.length !== 1 || !name) return null;
    return {
      action: { type: "rename_item", itemId: itemIds[0], name },
      actionName: "rename_item",
      message: `Cho phép Stargate Agent đổi tên item đã chọn thành "${name}"?`,
    };
  }

  return null;
}

export async function chat(request: AgentChatRequest): Promise<AgentChatResponse> {
  const intent = classifyIntent(request.message);

  if (intent === "action_requires_approval") {
    const built = buildAction(request);
    if (!built) {
      return {
        answer: [
          "Mình hiểu đây là một thao tác cần quyền.",
          "Bạn hãy chọn đúng file/folder, ghi rõ thông tin cần thiết như DVT người nhận hoặc tên mới, rồi gửi lại yêu cầu.",
        ].join(" "),
      };
    }

    const approvalId = `approval-${Date.now()}`;
    pendingApprovals.set(approvalId, {
      id: approvalId,
      userId: request.user.id,
      actionName: built.actionName,
      message: request.message,
      action: built.action,
      createdAt: Date.now(),
    });

    return {
      answer: "Mình đã chuẩn bị thao tác. Bạn cần cho phép trước khi mình thay đổi dữ liệu.",
      approval: {
        id: approvalId,
        actionName: built.actionName,
        message: built.message,
      },
    };
  }

  const systemPrompt = [
    "You are Stargate Agent.",
    "Answer normal questions directly.",
    "If search results are provided, use them to answer document search questions.",
    "Do not claim that you searched files unless tool results are provided.",
  ].join(" ");

  const searchContext = request.searchResults?.length
    ? request.searchResults
      .map((item, index) => [
        `${index + 1}. ${item.itemType}: ${item.name} (${item.fileType ?? "folder"}, ${item.visibility}, match: ${item.matchType ?? "name"}, id: ${item.id})`,
        item.snippet ? `Snippet: ${item.snippet}` : "",
      ].filter(Boolean).join("\n"))
      .join("\n")
    : "No matching items were found.";

  const workspaceNote = intent === "search_documents"
    ? [
      `The user is asking about documents. Active workspace id: ${request.activeWorkspaceId}.`,
      `Attached item ids: ${request.attachedFileIds.join(", ") || "none"}.`,
      `Search results:\n${searchContext}`,
    ].join("\n")
    : `Active workspace id: ${request.activeWorkspaceId}.`;

  const answer = await generateAnswer([
    { role: "system", content: systemPrompt },
    { role: "user", content: `${workspaceNote}\n\nUser question: ${request.message}` },
  ]);

  return {
    answer,
    conversationId: request.conversationId,
    sources: request.searchResults?.filter((item) => item.itemType === "file").map((item) => ({
      fileId: item.id,
      fileName: item.name,
    })),
  };
}

export async function decideApproval(
  request: AgentApprovalDecisionRequest,
): Promise<AgentApprovalDecisionResponse> {
  const approval = pendingApprovals.get(request.approvalId);
  if (!approval || approval.userId !== request.user.id) {
    return {
      answer: "Mình không tìm thấy yêu cầu cần duyệt này. Có thể nó đã hết hạn hoặc đã được xử lý.",
      approvalId: request.approvalId,
      status: "missing",
    };
  }

  pendingApprovals.delete(request.approvalId);

  if (request.decision === "deny") {
    return {
      answer: "Đã hủy thao tác. Mình sẽ không thay đổi dữ liệu.",
      approvalId: request.approvalId,
      status: "denied",
    };
  }

  return {
    answer: "Đã được cho phép. Mình sẽ thực hiện thao tác ngay.",
    approvalId: request.approvalId,
    status: "approved",
    action: approval.action,
  };
}
