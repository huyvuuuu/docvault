import type { AuthUser } from "./auth.service";
import type { AiApprovalDecision, AiApprovalDecisionResponse, AiChatMessageSummary, AiChatRequest, AiChatResponse, AiChatSessionSummary, AiToolAction } from "../types/ai";
import { searchAccessibleWorkspaceItems } from "./ai-search.service";
import { executeAgentTool } from "./ai-tool.service";
import { appendAiChatMessage, createAiChatSession, getAiChatSession, listAiChatMessages, listAiChatSessions, listRecentAiChatMessages } from "../respository/ai-chat.repository";
import { createAiApproval, getPendingAiApproval, markAiApprovalDenied, markAiApprovalExecuted, markAiApprovalFailed } from "../respository/ai-approval.repository";
import { getAiAttachmentContexts } from "./ai-attachment.service";
import { findFileById, findFilesByWorkspace } from "../respository/file.repository";
import { listDocumentChunksByFile } from "../respository/document.repository";
import { ensureFileContentIndexed } from "./document-index.service";
import { requireFileView, requireWorkspaceView } from "./permission.service";
import type { FileRecord } from "../types/file";

const agentUrl = (process.env.AGENT_URL ?? "http://localhost:4000").replace(/\/$/, "");
const agentSecret = process.env.AGENT_INTERNAL_SECRET ?? "dev-agent-secret";

export class AiServiceError extends Error {
  constructor(public readonly statusCode: number, message: string) {
    super(message);
  }
}

function makeSessionTitle(message: string): string {
  const title = message.replace(/\s+/g, " ").trim();
  return title.length > 48 ? `${title.slice(0, 45)}...` : title || "Untitled";
}

function parseJson<T>(value: string | null): T | undefined {
  if (!value) return undefined;
  try {
    return JSON.parse(value) as T;
  } catch {
    return undefined;
  }
}

function parseAction(value: string): AiToolAction {
  return JSON.parse(value) as AiToolAction;
}

function normalizeIntentText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\u0111/g, "d")
    .replace(/\u0110/g, "D")
    .toLowerCase();
}

const countableTypes = [
  { label: "Word", fileType: "docx", patterns: ["word", "docx", "doc"] },
  { label: "PDF", fileType: "pdf", patterns: ["pdf"] },
  { label: "Excel", fileType: "xlsx", patterns: ["excel", "xlsx", "xls"] },
  { label: "Slides", fileType: "pptx", patterns: ["slides", "slide", "powerpoint", "pptx", "ppt"] },
  { label: "Images", fileType: "image", patterns: ["image", "images", "anh", "hinh", "png", "jpg", "jpeg"] },
] as const;

function requestedCountType(message: string): (typeof countableTypes)[number] | null {
  const normalized = normalizeIntentText(message);
  const asksForCount = /(bao nhieu|may|so luong|dem|count|how many)/i.test(normalized);
  if (!asksForCount) return null;
  return countableTypes.find((type) => type.patterns.some((pattern) => normalized.includes(pattern))) ?? null;
}

function fileMatchesCountType(file: FileRecord, fileType: (typeof countableTypes)[number]["fileType"]): boolean {
  if (fileType === "image") return ["png", "jpg", "jpeg", "gif", "webp"].includes(file.file_type);
  if (fileType === "docx") return ["docx", "doc", "odt", "rtf"].includes(file.file_type);
  if (fileType === "xlsx") return ["xlsx", "xls", "csv", "ods"].includes(file.file_type);
  if (fileType === "pptx") return ["pptx", "ppt", "pps", "ppsx", "odp"].includes(file.file_type);
  return file.file_type === fileType;
}

async function answerWorkspaceCount(user: AuthUser, workspaceId: string, message: string): Promise<AiChatResponse | null> {
  const type = requestedCountType(message);
  if (!type) return null;

  const access = await requireWorkspaceView(user.id, workspaceId);
  const includePrivate = access === "owner";
  const files = (await findFilesByWorkspace(workspaceId))
    .filter((file) => includePrivate || file.visibility === "public")
    .filter((file) => fileMatchesCountType(file, type.fileType));

  const names = files.map((file, index) => `${index + 1}. ${file.name}`).join("\n");
  return {
    answer: files.length === 0
      ? `Workspace này hiện không có file ${type.label}.`
      : `Workspace này hiện có ${files.length} file ${type.label}:\n${names}`,
    sources: files.map((file) => ({ fileId: file.id, fileName: file.name })),
  };
}

function asksToSearchWorkspace(message: string): boolean {
  const normalized = normalizeIntentText(message);
  return /(tim|kiem|search|find|file|folder|thu muc|tai lieu|document|workspace|noi dung)/i.test(normalized);
}

async function getAttachedWorkspaceContexts(user: AuthUser, attachedFileIds: string[]): Promise<Array<{
  id: string;
  name: string;
  text: string;
}>> {
  const contexts: Array<{ id: string; name: string; text: string }> = [];

  for (const fileId of [...new Set(attachedFileIds)].filter(Boolean)) {
    const file = await findFileById(fileId);
    if (!file) continue;
    await requireFileView(user.id, file.workspace_id, file.visibility);
    await ensureFileContentIndexed(file);
    const chunks = await listDocumentChunksByFile(file.id, 8);
    contexts.push({
      id: file.id,
      name: file.name,
      text: chunks.length
        ? chunks.map((chunk) => chunk.content).join("\n\n")
        : "No readable text could be extracted from this file.",
    });
  }

  return contexts;
}

function toSessionSummary(session: Awaited<ReturnType<typeof createAiChatSession>>): AiChatSessionSummary {
  return {
    id: session.id,
    title: session.title,
    workspaceId: session.workspace_id,
    updatedAt: session.updated_at,
  };
}

export async function listAgentSessions(user: AuthUser): Promise<AiChatSessionSummary[]> {
  return (await listAiChatSessions(user.id)).map(toSessionSummary);
}

export async function listAgentMessages(user: AuthUser, sessionId: string): Promise<AiChatMessageSummary[]> {
  const session = await getAiChatSession(user.id, sessionId);
  if (!session) throw new AiServiceError(404, "Chat session not found.");

  return (await listAiChatMessages(session.id)).map((message) => ({
    id: message.id,
    role: message.role,
    text: message.content,
    createdAt: message.created_at,
    sources: parseJson<AiChatMessageSummary["sources"]>(message.sources_json),
    approval: parseJson<AiChatMessageSummary["approval"]>(message.approval_json),
  }));
}

export async function chatWithAgent(user: AuthUser, input: AiChatRequest): Promise<AiChatResponse> {
  const activeWorkspaceId = input.activeWorkspaceId || user.workspaceId;
  const session = input.conversationId
    ? await getAiChatSession(user.id, input.conversationId)
    : await createAiChatSession(user.id, activeWorkspaceId, makeSessionTitle(input.message));

  if (!session) throw new AiServiceError(404, "Chat session not found.");

  const history = (await listRecentAiChatMessages(session.id, 12)).map((message) => ({
    role: message.role,
    text: message.content,
  }));

  await appendAiChatMessage({
    sessionId: session.id,
    role: "user",
    content: input.message,
  });

  const directAnswer = await answerWorkspaceCount(user, activeWorkspaceId, input.message);
  if (directAnswer) {
    const result = {
      ...directAnswer,
      conversationId: session.id,
    };
    await appendAiChatMessage({
      sessionId: session.id,
      role: "assistant",
      content: result.answer,
      sources: result.sources,
    });
    return result;
  }

  const temporaryAttachmentContexts = getAiAttachmentContexts(user.id, input.attachmentIds ?? []);
  const workspaceAttachmentContexts = await getAttachedWorkspaceContexts(user, input.attachedFileIds);
  const shouldSearchWorkspace = asksToSearchWorkspace(input.message) && temporaryAttachmentContexts.length === 0;
  const attachmentContexts = [
    ...(shouldSearchWorkspace ? [] : workspaceAttachmentContexts),
    ...temporaryAttachmentContexts,
  ];
  const searchResults = shouldSearchWorkspace || attachmentContexts.length === 0
    ? await searchAccessibleWorkspaceItems(user.id, activeWorkspaceId, input.message)
    : [];

  const response = await fetch(`${agentUrl}/agent/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-agent-secret": agentSecret,
    },
    body: JSON.stringify({
      user,
      message: input.message,
      conversationId: session.id,
      activeWorkspaceId,
      attachedFileIds: shouldSearchWorkspace ? [] : input.attachedFileIds,
      attachmentContexts,
      history,
      searchResults,
    }),
  }).catch(() => {
    throw new AiServiceError(502, "Agent service is not running.");
  });

  const payload = (await response.json().catch(() => ({}))) as Partial<AiChatResponse> & { message?: string };
  if (!response.ok) {
    throw new AiServiceError(response.status, payload.message ?? "Agent service failed.");
  }

  if (payload.approval?.action) {
    await createAiApproval({
      id: payload.approval.id,
      userId: user.id,
      sessionId: session.id,
      workspaceId: activeWorkspaceId,
      actionName: payload.approval.actionName,
      message: payload.approval.message,
      action: payload.approval.action,
    });
  }

  const approval = payload.approval
    ? {
      id: payload.approval.id,
      actionName: payload.approval.actionName,
      message: payload.approval.message,
    }
    : undefined;

  const result = {
    answer: payload.answer ?? "Stargate Agent did not return an answer.",
    conversationId: session.id,
    sources: payload.sources,
    approval,
  };

  await appendAiChatMessage({
    sessionId: session.id,
    role: "assistant",
    content: result.answer,
    sources: result.sources,
    approval: result.approval,
  });

  return result;
}

export async function decideAgentApproval(
  user: AuthUser,
  approvalId: string,
  decision: AiApprovalDecision,
): Promise<AiApprovalDecisionResponse> {
  const approval = await getPendingAiApproval(user.id, approvalId);
  if (!approval) {
    return {
      answer: "I cannot find this approval request. It may have expired or already been handled.",
      approvalId,
      status: "missing",
    };
  }

  if (decision === "deny") {
    const answer = "Action cancelled. I did not change your data.";
    await markAiApprovalDenied(user.id, approvalId, answer);
    return {
      answer,
      approvalId,
      status: "denied",
    };
  }

  const action = parseAction(approval.action_json);

  try {
    if (action.type === "download_files") {
      const answer = `Starting download for ${action.fileIds.length} file${action.fileIds.length === 1 ? "" : "s"}.`;
      await markAiApprovalExecuted(user.id, approvalId, answer);
      return {
        answer,
        approvalId,
        status: "approved",
        action,
        clientAction: {
          type: "download_files" as const,
          fileIds: action.fileIds,
        },
      };
    }

    const answer = await executeAgentTool(user, action);
    await markAiApprovalExecuted(user.id, approvalId, answer);
    return {
      answer,
      approvalId,
      status: "approved",
      action,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Agent action failed.";
    await markAiApprovalFailed(user.id, approvalId, message);
    throw error;
  }
}
