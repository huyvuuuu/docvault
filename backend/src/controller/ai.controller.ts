import type { Request, Response } from "express";
import { getAuthenticatedUser } from "../middlewares/auth.middleware";
import { AuthError } from "../service/auth.service";
import { AiServiceError, chatWithAgent, decideAgentApproval, listAgentMessages, listAgentSessions } from "../service/ai.service";
import { AiAttachmentError, createAiAttachments } from "../service/ai-attachment.service";
import { AiToolError } from "../service/ai-tool.service";

export async function chat(request: Request, response: Response): Promise<void> {
  try {
    const user = getAuthenticatedUser(request);
    const message = typeof request.body.message === "string" ? request.body.message.trim() : "";
    if (!message) {
      response.status(400).json({ message: "Message is required." });
      return;
    }

    const attachedFileIdsInput: unknown = request.body.attachedFileIds;
    const attachedFileIds = Array.isArray(attachedFileIdsInput)
      ? attachedFileIdsInput.filter((item): item is string => typeof item === "string")
      : [];
    const attachmentIdsInput: unknown = request.body.attachmentIds;
    const attachmentIds = Array.isArray(attachmentIdsInput)
      ? attachmentIdsInput.filter((item): item is string => typeof item === "string")
      : [];

    const result = await chatWithAgent(user, {
      message,
      conversationId: typeof request.body.conversationId === "string" ? request.body.conversationId : undefined,
      activeWorkspaceId: typeof request.body.activeWorkspaceId === "string" ? request.body.activeWorkspaceId : undefined,
      attachedFileIds,
      attachmentIds,
    });

    response.json(result);
  } catch (error) {
    if (error instanceof AuthError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    if (error instanceof AiServiceError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    response.status(500).json({ message: "Unable to process AI chat." });
  }
}

export async function uploadAttachments(request: Request, response: Response): Promise<void> {
  try {
    const user = getAuthenticatedUser(request);
    const uploads = Array.isArray(request.files) ? request.files : [];
    response.status(201).json(await createAiAttachments(user.id, uploads));
  } catch (error) {
    if (error instanceof AuthError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    if (error instanceof AiAttachmentError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    response.status(500).json({ message: "Unable to attach files to AI chat." });
  }
}

export async function sessions(request: Request, response: Response): Promise<void> {
  try {
    response.json(await listAgentSessions(getAuthenticatedUser(request)));
  } catch (error) {
    if (error instanceof AuthError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    if (error instanceof AiServiceError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    response.status(500).json({ message: "Unable to load AI sessions." });
  }
}

export async function messages(request: Request, response: Response): Promise<void> {
  try {
    response.json(await listAgentMessages(getAuthenticatedUser(request), String(request.params.sessionId)));
  } catch (error) {
    if (error instanceof AuthError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    if (error instanceof AiServiceError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    response.status(500).json({ message: "Unable to load AI messages." });
  }
}

export async function decideApproval(request: Request, response: Response): Promise<void> {
  try {
    const user = getAuthenticatedUser(request);
    const approvalId = typeof request.params.approvalId === "string" ? request.params.approvalId : "";
    const decision = request.body.decision;

    if (!approvalId || (decision !== "allow" && decision !== "deny")) {
      response.status(400).json({ message: "Approval id and decision are required." });
      return;
    }

    response.json(await decideAgentApproval(user, approvalId, decision));
  } catch (error) {
    if (error instanceof AuthError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    if (error instanceof AiServiceError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    if (error instanceof AiToolError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    response.status(500).json({ message: "Unable to process AI approval." });
  }
}
