import { randomUUID } from "node:crypto";
import { db } from "../db/database";

export type AiChatRole = "user" | "assistant";

export type AiChatSessionRecord = {
  id: string;
  user_id: string;
  workspace_id: string;
  title: string;
  created_at: string;
  updated_at: string;
};

export type AiChatMessageRecord = {
  id: string;
  session_id: string;
  role: AiChatRole;
  content: string;
  sources_json: string | null;
  approval_json: string | null;
  created_at: string;
};

const createSessionStatement = db.prepare(`
  INSERT INTO ai_chat_sessions (id, user_id, workspace_id, title)
  VALUES (?, ?, ?, ?)
`);
const touchSessionStatement = db.prepare(`
  UPDATE ai_chat_sessions
  SET updated_at = now()
  WHERE id = ?
`);
const getSessionStatement = db.prepare(`
  SELECT *
  FROM ai_chat_sessions
  WHERE id = ? AND user_id = ?
`);
const listSessionsStatement = db.prepare(`
  SELECT *
  FROM ai_chat_sessions
  WHERE user_id = ?
  ORDER BY updated_at DESC, seq DESC
  LIMIT 30
`);
const listMessagesStatement = db.prepare(`
  SELECT *
  FROM ai_chat_messages
  WHERE session_id = ?
  ORDER BY created_at, seq
`);
const getMessageStatement = db.prepare(`
  SELECT *
  FROM ai_chat_messages
  WHERE id = ?
`);
const listRecentMessagesStatement = db.prepare(`
  SELECT *
  FROM ai_chat_messages
  WHERE session_id = ?
  ORDER BY created_at DESC, seq DESC
  LIMIT ?
`);
const insertMessageStatement = db.prepare(`
  INSERT INTO ai_chat_messages (id, session_id, role, content, sources_json, approval_json)
  VALUES (?, ?, ?, ?, ?, ?)
`);

export async function createAiChatSession(userId: string, workspaceId: string, title: string): Promise<AiChatSessionRecord> {
  const id = randomUUID();
  await createSessionStatement.run(id, userId, workspaceId, title);
  return (await getSessionStatement.get<AiChatSessionRecord>(id, userId))!;
}

export const getAiChatSession = (userId: string, sessionId: string) => getSessionStatement.get<AiChatSessionRecord>(sessionId, userId);

export const listAiChatSessions = (userId: string) => listSessionsStatement.all<AiChatSessionRecord>(userId);

export const listAiChatMessages = (sessionId: string) => listMessagesStatement.all<AiChatMessageRecord>(sessionId);

export async function listRecentAiChatMessages(sessionId: string, limit: number): Promise<AiChatMessageRecord[]> {
  return (await listRecentMessagesStatement.all<AiChatMessageRecord>(sessionId, limit)).reverse();
}

export async function appendAiChatMessage(input: {
  sessionId: string;
  role: AiChatRole;
  content: string;
  sources?: unknown;
  approval?: unknown;
}): Promise<AiChatMessageRecord> {
  const id = randomUUID();
  await insertMessageStatement.run(
    id,
    input.sessionId,
    input.role,
    input.content,
    input.sources ? JSON.stringify(input.sources) : null,
    input.approval ? JSON.stringify(input.approval) : null,
  );
  await touchSessionStatement.run(input.sessionId);
  return (await getMessageStatement.get<AiChatMessageRecord>(id))!;
}
