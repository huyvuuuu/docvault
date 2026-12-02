import type {
  AgentApprovalDecisionRequest,
  AgentApprovalDecisionResponse,
  AgentChatRequest,
  AgentChatResponse,
  AgentToolAction,
} from "../types/agent.js";
import { generateAnswer } from "./llm.service.js";

type Intent = "search_documents" | "action_requires_approval" | "general_chat";

type ToolName =
  | "answer_directly"
  | "get_current_date"
  | "search_workspace"
  | "read_chat_attachments"
  | "prepare_action";

type ToolDecision = {
  tool: ToolName;
  reason?: string;
};

type PendingApproval = {
  id: string;
  userId: string;
  actionName: string;
  message: string;
  action: AgentToolAction;
  createdAt: number;
};

const pendingApprovals = new Map<string, PendingApproval>();

const toolMenu = [
  {
    name: "answer_directly",
    description: "Use for normal questions that do not require current external facts, workspace data, file content, or data changes.",
    changesData: false,
  },
  {
    name: "get_current_date",
    description: "Use when the user asks about today, yesterday, tomorrow, current date, or relative dates.",
    changesData: false,
  },
  {
    name: "search_workspace",
    description: "Use when the user asks to find, count, inspect, summarize, or answer from files/folders in accessible Stargate workspaces.",
    changesData: false,
  },
  {
    name: "read_chat_attachments",
    description: "Use when the user asks about temporary files uploaded or dragged into this chat.",
    changesData: false,
  },
  {
    name: "prepare_action",
    description: "Use for actions that may change data: move, rename, delete, restore, send, download, set public/private, or request workspace access. Direct execution from chat is disabled.",
    changesData: true,
  },
] as const;

function normalizeIntentText(message: string): string {
  return message
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\u0111/g, "d")
    .replace(/\u0110/g, "D")
    .toLowerCase();
}

function bangkokDateParts(): { weekday: string; day: string; month: string; year: string } {
  const parts = new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Bangkok",
    weekday: "long",
    day: "numeric",
    month: "numeric",
    year: "numeric",
  }).formatToParts(new Date());

  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";

  return {
    weekday: get("weekday"),
    day: get("day"),
    month: get("month"),
    year: get("year"),
  };
}

function currentDateContext(): string {
  const { weekday, day, month, year } = bangkokDateParts();
  return [
    `Current date in the user's timezone Asia/Bangkok is ${weekday}, ${day}/${month}/${year}.`,
    "Use this date for any question about today, yesterday, tomorrow, current date, or relative dates.",
  ].join(" ");
}

function answerCurrentDateQuestion(message: string): string | null {
  const normalized = normalizeIntentText(message);
  const mentionsToday = /(hom nay|today|ngay hien tai|ngay hom nay)/i.test(normalized);
  const asksDate = /(ngay bao nhieu|ngay may|ngay nao|date|hom nay la ngay|bao nhieu)/i.test(normalized);

  if (!mentionsToday || !asksDate) return null;

  const { weekday, day, month, year } = bangkokDateParts();
  return `Hôm nay là ${weekday}, ngày ${day} tháng ${month} năm ${year}.`;
}

function answerCurrentDateQuestionClean(message: string): string | null {
  const normalized = normalizeIntentText(message);
  const mentionsToday = /(hom nay|today|ngay hien tai|ngay hom nay)/i.test(normalized);
  const asksDate = /(ngay bao nhieu|ngay may|ngay nao|date|hom nay la ngay|bao nhieu)/i.test(normalized);

  if (!mentionsToday || !asksDate) return null;

  const { weekday, day, month, year } = bangkokDateParts();
  return `Hom nay la ${weekday}, ngay ${day} thang ${month} nam ${year}.`;
}

function fallbackToolDecision(message: string): ToolDecision {
  const intent = classifyIntent(message);
  const dateAnswer = answerCurrentDateQuestionClean(message);

  if (dateAnswer) return { tool: "get_current_date", reason: "The user asked for the current date." };
  if (intent === "action_requires_approval") return { tool: "prepare_action", reason: "The user requested a data-changing action." };
  if (intent === "search_documents") return { tool: "search_workspace", reason: "The user asked about workspace documents." };
  return { tool: "answer_directly", reason: "The user asked a normal chat question." };
}

function parseToolDecision(raw: string): ToolDecision | null {
  const jsonText = raw.match(/\{[\s\S]*\}/)?.[0] ?? raw;

  try {
    const parsed = JSON.parse(jsonText) as Partial<ToolDecision>;
    const toolNames = toolMenu.map((tool) => tool.name);
    if (parsed.tool && toolNames.includes(parsed.tool)) {
      return {
        tool: parsed.tool,
        reason: typeof parsed.reason === "string" ? parsed.reason : undefined,
      };
    }
  } catch {
    return null;
  }

  return null;
}

async function chooseTool(request: AgentChatRequest): Promise<ToolDecision> {
  const quickDecision = fallbackToolDecision(request.message);

  if (quickDecision.tool === "get_current_date" || quickDecision.tool === "prepare_action") {
    return quickDecision;
  }

  const menuText = toolMenu
    .map((tool) => `- ${tool.name}: ${tool.description} changesData=${tool.changesData}`)
    .join("\n");

  try {
    const rawDecision = await generateAnswer([
      {
        role: "system",
        content: [
          "You are Stargate Agent's tool router.",
          currentDateContext(),
          "Choose exactly one tool from the menu for the user's next message.",
          "Return only compact JSON with this shape: {\"tool\":\"tool_name\",\"reason\":\"short reason\"}.",
          "Do not answer the user here.",
          `Tool menu:\n${menuText}`,
        ].join("\n"),
      },
      {
        role: "user",
        content: [
          `User message: ${request.message}`,
          `Active workspace id: ${request.activeWorkspaceId}`,
          `Selected/attached workspace item ids: ${request.attachedFileIds.join(", ") || "none"}`,
          `Temporary chat attachments: ${request.attachmentContexts?.map((item) => item.name).join(", ") || "none"}`,
          `Search result count already available: ${request.searchResults?.length ?? 0}`,
        ].join("\n"),
      },
    ]);

    return parseToolDecision(rawDecision) ?? quickDecision;
  } catch {
    return quickDecision;
  }
}

function classifyIntent(message: string): Intent {
  const normalized = normalizeIntentText(message);

  if (/(di chuyen|chuyen|move|xoa|delete|gui|send|doi ten|rename|restore|khoi phuc|public|private|cong khai|rieng tu|xin quyen|request access|thung rac|download|tai ve|tai xuong)/i.test(normalized)) {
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

function targetFolderId(request: AgentChatRequest): string | null | undefined {
  const normalized = normalizeIntentText(request.message);
  if (/(ra ngoai|root|thu muc goc|workspace chinh)/i.test(normalized)) {
    return null;
  }

  const folderResults = (request.searchResults ?? []).filter((item) => item.itemType === "folder");
  if (folderResults.length === 1) return folderResults[0].id;

  const matched = folderResults.find((folder) => normalized.includes(normalizeIntentText(folder.name)));
  return matched?.id;
}

function parseRenameTarget(message: string): string | null {
  const normalized = normalizeIntentText(message);
  const patterns = [
    /(?:doi ten|rename).*(?:thanh|la|to)\s+["']?(.+?)["']?$/i,
    /(?:thanh|la|to)\s+["']?(.+?)["']?$/i,
  ];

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
    if (/(thung rac|trash)/i.test(normalized) && /(het|tat ca|empty|permanent|vinh vien|don)/i.test(normalized)) {
      return {
        action: { type: "purge_trash_all", workspaceId: request.activeWorkspaceId },
        actionName: "purge_trash_all",
        message: "Allow Stargate Agent to permanently delete every item in Trash?",
      };
    }

    if (!itemIds.length) return null;
    return {
      action: { type: "delete_items", itemIds },
      actionName: "delete_items",
      message: `Allow Stargate Agent to move ${itemIds.length} item${itemIds.length === 1 ? "" : "s"} to Trash?`,
    };
  }

  if (/(restore|khoi phuc)/i.test(normalized) && /(thung rac|trash)/i.test(normalized)) {
    return {
      action: { type: "restore_trash_all", workspaceId: request.activeWorkspaceId },
      actionName: "restore_trash_all",
      message: "Allow Stargate Agent to restore every item from Trash?",
    };
  }

  if (/(gui|send)/i.test(normalized)) {
    const recipientCode = parseRecipientCode(request.message);
    if (!itemIds.length || !recipientCode) return null;
    return {
      action: { type: "send_items", itemIds, recipientCode },
      actionName: "send_items",
      message: `Allow Stargate Agent to send ${itemIds.length} item${itemIds.length === 1 ? "" : "s"} to ${recipientCode}?`,
    };
  }

  if (/(download|tai ve|tai xuong)/i.test(normalized)) {
    if (!itemIds.length) return null;
    return {
      action: { type: "download_files", fileIds: itemIds },
      actionName: "download_files",
      message: `Allow Stargate Agent to download ${itemIds.length} file${itemIds.length === 1 ? "" : "s"} to this device?`,
    };
  }

  if (/(xin quyen|request access)/i.test(normalized)) {
    const ownerCode = parseRecipientCode(request.message);
    if (!ownerCode) return null;
    return {
      action: { type: "request_workspace_access", ownerCode },
      actionName: "request_workspace_access",
      message: `Allow Stargate Agent to request workspace access from ${ownerCode}?`,
    };
  }

  if (/(public|cong khai|private|rieng tu)/i.test(normalized)) {
    if (!itemIds.length) return null;
    const visibility = /(public|cong khai)/i.test(normalized) ? "public" : "private";
    return {
      action: { type: "set_visibility", itemIds, visibility },
      actionName: "set_visibility",
      message: `Allow Stargate Agent to set ${itemIds.length} item${itemIds.length === 1 ? "" : "s"} to ${visibility}?`,
    };
  }

  if (/(di chuyen|chuyen|move)/i.test(normalized)) {
    const targetId = targetFolderId(request);
    if (!itemIds.length || targetId === undefined) return null;
    return {
      action: { type: "move_items", itemIds, targetFolderId: targetId },
      actionName: "move_items",
      message: `Allow Stargate Agent to move ${itemIds.length} item${itemIds.length === 1 ? "" : "s"} ${targetId ? "to the matched folder" : "to the workspace root"}?`,
    };
  }

  if (/(doi ten|rename)/i.test(normalized)) {
    const name = parseRenameTarget(request.message);
    if (itemIds.length !== 1 || !name) return null;
    return {
      action: { type: "rename_item", itemId: itemIds[0], name },
      actionName: "rename_item",
      message: `Allow Stargate Agent to rename the selected item to "${name}"?`,
    };
  }

  return null;
}

export async function chat(request: AgentChatRequest): Promise<AgentChatResponse> {
  const toolDecision = await chooseTool(request);
  const currentDateAnswer = answerCurrentDateQuestionClean(request.message);

  if (toolDecision.tool === "get_current_date" && currentDateAnswer) {
    return {
      answer: currentDateAnswer,
      conversationId: request.conversationId,
    };
  }

  if (toolDecision.tool === "prepare_action") {
    const built = buildAction(request);
    return {
      answer: built
        ? `Minh hieu ban muon ${built.actionName.toLowerCase()}, nhung thao tac truc tiep trong chat dang duoc tat. Hay dung nut thao tac tuong ung tren giao dien de thuc hien.`
        : "Minh hieu day la thao tac co the thay doi du lieu, nhung thao tac truc tiep trong chat dang duoc tat. Hay chon file/thu muc roi dung nut tren giao dien.",
    };
  }

  if (false) {
    const built = buildAction(request)!;
    return {
      answer: built
        ? `Mình hiểu bạn muốn ${built.actionName.toLowerCase()}, nhưng mình đã tắt luồng approval/thao tác trực tiếp trong chat. Bạn hãy dùng nút thao tác tương ứng trên giao diện để thực hiện.`
        : "Mình hiểu đây là thao tác có thể thay đổi dữ liệu, nhưng luồng approval/thao tác trực tiếp trong chat đã được tắt. Bạn hãy chọn file/thư mục rồi dùng nút trên giao diện.",
    };
  }

  const intent: Intent = toolDecision.tool === "search_workspace" || toolDecision.tool === "read_chat_attachments"
    ? "search_documents"
    : "general_chat";

  const systemPrompt = [
    "You are Stargate Agent.",
    currentDateContext(),
    "You can use Stargate tools through the app runtime. The selected tool for this turn is:",
    `${toolDecision.tool}${toolDecision.reason ? ` (${toolDecision.reason})` : ""}.`,
    "Answer normal questions directly.",
    "If search results are provided, use them to answer document search questions.",
    "Do not claim that you searched files unless tool results are provided.",
  ].join(" ");

  const attachedIdSet = new Set(request.attachedFileIds.filter(Boolean));
  const hasExplicitAttachments = attachedIdSet.size > 0 || Boolean(request.attachmentContexts?.length);
  const effectiveSearchResults = hasExplicitAttachments && attachedIdSet.size > 0
    ? (request.searchResults ?? []).filter((item) => attachedIdSet.has(item.id))
    : request.searchResults ?? [];
  const answerSearchResults = prioritizeSearchResultsForAnswer(effectiveSearchResults);

  const searchContext = answerSearchResults.length
    ? answerSearchResults
      .map((item, index) => [
        `${index + 1}. ${item.itemType}: ${item.name} (${item.fileType ?? "folder"}, ${item.visibility}, match: ${item.matchType ?? "name"}, id: ${item.id})`,
        item.snippet ? `Snippet: ${item.snippet}` : "",
      ].filter(Boolean).join("\n"))
      .join("\n")
    : "No matching items were found.";
  const attachmentContext = request.attachmentContexts?.length
    ? request.attachmentContexts
      .map((attachment, index) => [
        `Attachment ${index + 1}: ${attachment.name} (explicitly attached file, id: ${attachment.id})`,
        attachment.text,
      ].join("\n"))
      .join("\n\n---\n\n")
    : "No explicit chat attachments.";

  const workspaceNote = intent === "search_documents"
    ? [
      `The user is asking about documents. Active workspace id: ${request.activeWorkspaceId}.`,
      `Attached item ids: ${request.attachedFileIds.join(", ") || "none"}.`,
      hasExplicitAttachments
        ? "The user attached explicit file context. Use only those attachments unless the user clearly asks to search the workspace."
        : "No explicit attachment was provided; use search results if they are relevant.",
      `Explicit attachments:\n${attachmentContext}`,
      hasExplicitAttachments ? "" : `Search results:\n${searchContext}`,
    ].join("\n")
    : [
      `Active workspace id: ${request.activeWorkspaceId}.`,
      `Explicit attachments:\n${attachmentContext}`,
    ].join("\n");

  const history = request.history?.length
    ? request.history
      .slice(-10)
      .map((message) => `${message.role === "user" ? "User" : "Assistant"}: ${message.text}`)
      .join("\n")
    : "No previous conversation.";

  const answer = await generateAnswer([
    { role: "system", content: systemPrompt },
    { role: "user", content: `${workspaceNote}\n\nConversation history:\n${history}\n\nCurrent user question: ${request.message}` },
  ]);

  return {
    answer,
    conversationId: request.conversationId,
    sources: uniqueSources([
      ...answerSearchResults
        .filter((item) => item.itemType === "file")
        .map((item) => ({ fileId: item.id, fileName: item.name })),
      ...(request.attachmentContexts ?? []).map((item) => ({ fileId: item.id, fileName: item.name })),
    ]),
  };
}

function prioritizeSearchResultsForAnswer(
  results: NonNullable<AgentChatRequest["searchResults"]>,
): NonNullable<AgentChatRequest["searchResults"]> {
  const contentMatches = results.filter((item) => item.matchType === "content");
  const source = contentMatches.length ? contentMatches : results;
  return source.slice(0, 5);
}

function uniqueSources(sources: Array<{ fileId: string; fileName: string }>): Array<{ fileId: string; fileName: string }> {
  const unique = new Map<string, { fileId: string; fileName: string }>();
  sources.forEach((source) => unique.set(source.fileId, source));
  return [...unique.values()];
}

export async function decideApproval(
  request: AgentApprovalDecisionRequest,
): Promise<AgentApprovalDecisionResponse> {
  const approval = pendingApprovals.get(request.approvalId);
  if (!approval || approval.userId !== request.user.id) {
    return {
      answer: "I cannot find this approval request. It may have expired or already been handled.",
      approvalId: request.approvalId,
      status: "missing",
    };
  }

  pendingApprovals.delete(request.approvalId);

  if (request.decision === "deny") {
    return {
      answer: "Action cancelled. I did not change your data.",
      approvalId: request.approvalId,
      status: "denied",
    };
  }

  return {
    answer: "Approved. I will execute the action now.",
    approvalId: request.approvalId,
    status: "approved",
    action: approval.action,
  };
}
