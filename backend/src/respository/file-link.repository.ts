import { db } from "../db/database";
import type { FileRecord } from "../types/file";

export type FileLinkRecord = {
  file_id: string; token: string; access: "anyone" | "restricted"; allow_download: boolean;
  expires_at: string | null; open_count: number; last_opened_at: string | null; created_at: string;
};

const selectByFile = db.prepare("SELECT * FROM file_links WHERE file_id = ?");
const selectByToken = db.prepare(`
  SELECT l.*, f.id AS f_id, u.name AS owner_name
  FROM file_links l JOIN files f ON f.id = l.file_id JOIN workspaces w ON w.id = f.workspace_id JOIN users u ON u.id = w.owner_id
  WHERE l.token = ? AND f.deleted_at IS NULL
`);
const insertLink = db.prepare("INSERT INTO file_links (file_id, token) VALUES (?, ?) ON CONFLICT (file_id) DO NOTHING");
const updateSettings = db.prepare("UPDATE file_links SET access = @access, allow_download = @allowDownload, expires_at = @expiresAt WHERE file_id = @fileId");
const updateToken = db.prepare("UPDATE file_links SET token = ?, open_count = 0, last_opened_at = NULL, created_at = now() WHERE file_id = ?");
const countOpen = db.prepare("UPDATE file_links SET open_count = open_count + 1, last_opened_at = now() WHERE file_id = ?");
const selectFile = db.prepare("SELECT * FROM files WHERE id = ? AND deleted_at IS NULL");

export const findLinkByFile = (fileId: string) => selectByFile.get<FileLinkRecord>(fileId);
export async function findLinkByToken(token: string) {
  const row = await selectByToken.get<FileLinkRecord & { owner_name: string }>(token);
  if (!row) return null;
  const file = await selectFile.get<FileRecord>(row.file_id);
  return file ? { link: row, file, ownerName: row.owner_name } : null;
}
export async function ensureLink(fileId: string, token: string): Promise<FileLinkRecord> {
  await insertLink.run(fileId, token);
  return (await findLinkByFile(fileId))!;
}
export async function saveLinkSettings(fileId: string, access: string, allowDownload: boolean, expiresAt: string | null): Promise<void> {
  await updateSettings.run({ fileId, access, allowDownload, expiresAt });
}
export async function replaceLinkToken(fileId: string, token: string): Promise<void> { await updateToken.run(token, fileId); }
export async function recordLinkOpen(fileId: string): Promise<void> { await countOpen.run(fileId); }
