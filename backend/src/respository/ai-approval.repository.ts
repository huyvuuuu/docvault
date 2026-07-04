import { db } from "../db/database";
import type { AiToolAction } from "../types/ai";

export type AiApprovalRecord = {
  id: string;
  user_id: string;
  session_id: string | null;
  workspace_id: string;
  action_name: string;
  message: string;
  action_json: string;
  status: "pending" | "approved" | "denied" | "executed" | "failed" | "expired";
  result_message: string | null;
  created_at: string;
  decided_at: string | null;
  executed_at: string | null;
};

const insertApprovalStatement = db.prepare(`
  INSERT INTO ai_agent_approvals (
    id, user_id, session_id, workspace_id, action_name, message, action_json
  )
  VALUES (?, ?, ?, ?, ?, ?, ?)
`);
const getApprovalStatement = db.prepare(`
  SELECT *
  FROM ai_agent_approvals
  WHERE id = ? AND user_id = ?
`);
const markDeniedStatement = db.prepare(`
  UPDATE ai_agent_approvals
  SET status = 'denied', result_message = ?, decided_at = CURRENT_TIMESTAMP
  WHERE id = ? AND user_id = ? AND status = 'pending'
`);
const markExecutedStatement = db.prepare(`
  UPDATE ai_agent_approvals
  SET status = 'executed', result_message = ?, decided_at = CURRENT_TIMESTAMP, executed_at = CURRENT_TIMESTAMP
  WHERE id = ? AND user_id = ? AND status = 'pending'
`);
const markFailedStatement = db.prepare(`
  UPDATE ai_agent_approvals
  SET status = 'failed', result_message = ?, decided_at = CURRENT_TIMESTAMP
  WHERE id = ? AND user_id = ? AND status = 'pending'
`);

export function createAiApproval(input: {
  id: string;
  userId: string;
  sessionId: string;
  workspaceId: string;
  actionName: string;
  message: string;
  action: AiToolAction;
}): void {
  insertApprovalStatement.run(
    input.id,
    input.userId,
    input.sessionId,
    input.workspaceId,
    input.actionName,
    input.message,
    JSON.stringify(input.action),
  );
}

export function getPendingAiApproval(userId: string, approvalId: string): AiApprovalRecord | undefined {
  const approval = getApprovalStatement.get(approvalId, userId) as AiApprovalRecord | undefined;
  return approval?.status === "pending" ? approval : undefined;
}

export function markAiApprovalDenied(userId: string, approvalId: string, message: string): boolean {
  return markDeniedStatement.run(message, approvalId, userId).changes > 0;
}

export function markAiApprovalExecuted(userId: string, approvalId: string, message: string): boolean {
  return markExecutedStatement.run(message, approvalId, userId).changes > 0;
}

export function markAiApprovalFailed(userId: string, approvalId: string, message: string): boolean {
  return markFailedStatement.run(message, approvalId, userId).changes > 0;
}
