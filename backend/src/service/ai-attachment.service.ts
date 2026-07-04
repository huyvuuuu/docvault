import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { extractDocumentText } from "./document-index.service";

export type AiAttachment = {
  id: string;
  userId: string;
  name: string;
  storagePath: string;
  text: string;
  createdAt: number;
};

export type AiAttachmentSummary = {
  id: string;
  name: string;
};

const attachments = new Map<string, AiAttachment>();
const maxContextLength = 8_000;

export class AiAttachmentError extends Error {
  constructor(public readonly statusCode: number, message: string) {
    super(message);
  }
}

function attachmentKey(userId: string, attachmentId: string): string {
  return `${userId}:${attachmentId}`;
}

export async function createAiAttachments(userId: string, uploads: Express.Multer.File[]): Promise<AiAttachmentSummary[]> {
  if (!uploads.length) throw new AiAttachmentError(400, "Choose at least one file.");

  const summaries: AiAttachmentSummary[] = [];

  for (const upload of uploads) {
    const id = randomUUID();
    let text = "";
    try {
      text = await extractDocumentText(upload.originalname, upload.path);
    } catch {
      text = "";
    }

    attachments.set(attachmentKey(userId, id), {
      id,
      userId,
      name: upload.originalname,
      storagePath: upload.path,
      text: text.trim().slice(0, maxContextLength),
      createdAt: Date.now(),
    });
    summaries.push({ id, name: upload.originalname });
  }

  return summaries;
}

export function getAiAttachmentContexts(
  userId: string,
  attachmentIds: string[],
): Array<{ id: string; name: string; text: string }> {
  return [...new Set(attachmentIds)]
    .map((id) => attachments.get(attachmentKey(userId, id)))
    .filter((attachment): attachment is AiAttachment => Boolean(attachment))
    .map((attachment) => ({
      id: attachment.id,
      name: attachment.name,
      text: attachment.text || "No readable text could be extracted from this file.",
    }));
}

export function cleanupOldAiAttachments(maxAgeMs = 24 * 60 * 60 * 1000): void {
  const cutoff = Date.now() - maxAgeMs;
  for (const [key, attachment] of attachments) {
    if (attachment.createdAt >= cutoff) continue;
    attachments.delete(key);
    if (path.resolve(attachment.storagePath).includes(`${path.sep}ai-attachments${path.sep}`)) {
      fs.rmSync(attachment.storagePath, { force: true });
    }
  }
}
