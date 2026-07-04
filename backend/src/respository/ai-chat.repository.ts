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
  SET updated_at = CURRENT_TIMESTAMP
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
  ORDER BY datetime(updated_at) DESC, rowid DESC
  LIMIT 30
`);
const listMessagesStatement = db.prepare(`
  SELECT *
  FROM ai_chat_messages
  WHERE session_id = ?
  ORDER BY datetime(created_at), rowid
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
  ORDER BY datetime(created_at) DESC, rowid DESC
  LIMIT ?
`);
const insertMessageStatement = db.prepare(`
  INSERT INTO ai_chat_messages (id, session_id, role, content, sources_json, approval_json)
  VALUES (?, ?, ?, ?, ?, ?)
`);

export function createAiChatSession(userId: string, workspaceId: string, title: string): AiChatSessionRecord {
  const id = randomUUID();
  createSessionStatement.run(id, userId, workspaceId, title);
  return getSessionStatement.get(id, userId) as AiChatSessionRecord;
}

export function getAiChatSession(userId: string, sessionId: string): AiChatSessionRecord | undefined {
  return getSessionStatement.get(sessionId, userId) as AiChatSessionRecord | undefined;
}

export function listAiChatSessions(userId: string): AiChatSessionRecord[] {
  return listSessionsStatement.all(userId) as AiChatSessionRecord[];
}

export function listAiChatMessages(sessionId: string): AiChatMessageRecord[] {
  return listMessagesStatement.all(sessionId) as AiChatMessageRecord[];
}

export function listRecentAiChatMessages(sessionId: string, limit: number): AiChatMessageRecord[] {
  return (listRecentMessagesStatement.all(sessionId, limit) as AiChatMessageRecord[]).reverse();
}

export function appendAiChatMessage(input: {
  sessionId: string;
  role: AiChatRole;
  content: string;
  sources?: unknown;
  approval?: unknown;
}): AiChatMessageRecord {
  const id = randomUUID();
  insertMessageStatement.run(
    id,
    input.sessionId,
    input.role,
    input.content,
    input.sources ? JSON.stringify(input.sources) : null,
    input.approval ? JSON.stringify(input.approval) : null,
  );
  touchSessionStatement.run(input.sessionId);
  return getMessageStatement.get(id) as AiChatMessageRecord;
}
