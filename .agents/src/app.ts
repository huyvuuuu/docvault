import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { chat, decideApproval } from "./services/agent-tool-runtime.service.js";
import type { AgentApprovalDecisionRequest, AgentChatRequest } from "./types/agent.js";

const internalSecret = process.env.AGENT_INTERNAL_SECRET ?? "dev-agent-secret";

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? JSON.parse(text) : {};
}

function sendJson(response: ServerResponse, statusCode: number, payload: unknown): void {
  response.writeHead(statusCode, { "Content-Type": "application/json" });
  response.end(JSON.stringify(payload));
}

function isValidChatRequest(value: unknown): value is AgentChatRequest {
  const input = value as Partial<AgentChatRequest>;
  return Boolean(
    input
      && typeof input.message === "string"
      && typeof input.activeWorkspaceId === "string"
      && Array.isArray(input.attachedFileIds)
      && (!input.attachmentContexts || Array.isArray(input.attachmentContexts))
      && (!input.searchResults || Array.isArray(input.searchResults))
      && input.user
      && typeof input.user.id === "string"
      && typeof input.user.userCode === "string",
  );
}

function isValidApprovalDecisionRequest(value: unknown): value is AgentApprovalDecisionRequest {
  const input = value as Partial<AgentApprovalDecisionRequest>;
  return Boolean(
    input
      && typeof input.approvalId === "string"
      && (input.decision === "allow" || input.decision === "deny")
      && input.user
      && typeof input.user.id === "string"
      && typeof input.user.userCode === "string",
  );
}

export function createAgentApp() {
  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? "/", "http://localhost");

      if (request.method === "GET" && url.pathname === "/health") {
        sendJson(response, 200, { message: "DocVault Agent is running." });
        return;
      }

      if (request.method === "POST" && url.pathname === "/agent/chat") {
        if (request.headers["x-agent-secret"] !== internalSecret) {
          sendJson(response, 401, { message: "Agent request is not authorized." });
          return;
        }

        const body = await readJson(request);
        if (!isValidChatRequest(body)) {
          sendJson(response, 400, { message: "Invalid agent chat request." });
          return;
        }

        sendJson(response, 200, await chat(body));
        return;
      }

      if (request.method === "POST" && url.pathname === "/agent/approvals/decide") {
        if (request.headers["x-agent-secret"] !== internalSecret) {
          sendJson(response, 401, { message: "Agent request is not authorized." });
          return;
        }

        const body = await readJson(request);
        if (!isValidApprovalDecisionRequest(body)) {
          sendJson(response, 400, { message: "Invalid agent approval request." });
          return;
        }

        sendJson(response, 200, await decideApproval(body));
        return;
      }

      sendJson(response, 404, { message: "Agent route not found." });
    } catch (error) {
      sendJson(response, 500, { message: error instanceof Error ? error.message : "Agent failed." });
    }
  });
}
